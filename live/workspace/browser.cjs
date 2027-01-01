// Echo's private, windowless Chrome renderer. Only the workspace controls the browser.
// No debugging port, no access to a user's normal browser profile.
const { chromium } = require('playwright-core')
const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')
const { readFileSync, existsSync } = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname,'../..')
const home = 'https://live.douyin.com/'
const profile = process.argv[2]
const viewport = {width:1440,height:810}
const ready = existsSync(path.join(root,'target/live/sensevoice/model.int8.onnx'))
const send = (kind,data) => {
 if(!exiting && (kind!=='frame'||process.stdout.writableLength<180000))
  process.stdout.write(JSON.stringify([kind,data])+'\n')
}
let context,page,cdp,run,closing,exiting=false,seq=0,lastFrame=0,rate=6
function parse(raw) {
 try {
  const u=new URL(raw)
  if(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&['live.douyin.com','www.douyin.com'].includes(u.hostname))return u
 }catch{}
}
function roomOf(raw){
 const u=parse(raw)
 return u?.hostname==='live.douyin.com'&&/^\/\d+\/?$/.test(u.pathname)?u.pathname.split('/')[1]:''
}
const snapshot=()=>{
 const u=parse(page.url())
 if(!u)return
 const url=u.origin+u.pathname
 if(run&&run.room!==roomOf(url))stop()
 send('location',{url,room:roomOf(url),canRefine:ready})
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let navigationId=0,pressed=false,requestFrame=()=>{},clearFrame=()=>{}
let pointerQueue=Promise.resolve()
function pointer(op,arg){
 const owner=page
 const next=pointerQueue.then(async()=>{
  if(owner!==page||exiting||!parse(owner.url()))return
  const {width,height}=viewport
  const valid=Number.isFinite(arg?.x)&&Number.isFinite(arg?.y)&&arg.x>=0&&arg.x<=1&&arg.y>=0&&arg.y<=1
  if(!valid&&op!=='pointerUp')return
  if(op==='pointerUp'&&!pressed)return
  const mouse=owner.mouse
  try{
   if(valid){
    const x=Math.min(width-1,arg.x*width),y=Math.min(height-1,arg.y*height)
    if(op==='click')return mouse.click(x,y)
    await mouse.move(x,y)
   }
   if(op==='pointerDown'&&!pressed){
    await mouse.down()
    pressed=true
   }
   if(op==='wheel'&&Number.isFinite(arg.dy))await mouse.wheel(0,Math.max(-800,Math.min(800,arg.dy)))
  }finally{
   if(op==='pointerUp'){
    pressed=false
    await mouse.up()
   }
  }
 })
 pointerQueue=next.catch(()=>{})
 return next
}
const backStack=[]
async function adoptPopup(popup){
 if(popup===page)return
 const id=++navigationId
 // Keep the actual new document. Reloading its URL would lose the
 // original DOM, in-page dialogs and other per-tab state.
 try{
  if(!parse(popup.url())){
   await popup.waitForURL(url=>!!parse(url.href),{waitUntil:'commit',timeout:10000})
  }
  if(exiting||id!==navigationId||!parse(popup.url()))return
  const previous=page,origin=parse(previous.url())
  const stream=await prepareStream(popup)
  if(exiting||id!==navigationId||!parse(popup.url()))return
  await stop()
  await pointerQueue
  if(exiting||id!==navigationId||!parse(popup.url())||popup.isClosed())return
  if(origin){
   backStack.push(origin.origin+origin.pathname)
   if(backStack.length>20)backStack.shift()
  }
  await activate(popup,stream)
  await previous.close().catch(()=>{})
 }finally{
  if(page!==popup)await popup.close().catch(()=>{})
 }
}
async function navigate(raw){
 const url=parse(raw)
 if(!url)return send('error','仅支持抖音首页或直播间链接')
 const id=++navigationId
 await stop()
 if(exiting||id!==navigationId)return
 page.goto(url.href,{waitUntil:'domcontentloaded',timeout:25000}).catch(e=>{
  if(!e.message.includes('ERR_ABORTED'))send('error','页面加载失败，请刷新')
 })
}
async function stop(){
 if(!run)return closing
 const s=run
 run=null
 send('closing')
 closing=(async()=>{
  if(s.world)await cdp.send('Runtime.evaluate',{contextId:s.world,expression:'globalThis.echoRoomBridge.close()'}).catch(()=>{})
  if(s.proc){
   s.proc.stdin.end()
   await Promise.race([s.finished,sleep(3200).then(()=>{if(s.proc.exitCode===null)s.proc.kill()})])
  }
  send('stopped')
 })().finally(()=>{closing=null})
 return closing
}
function audio(s,b64){
 if(run!==s||s.room!==roomOf(page.url())||typeof b64!=='string'||b64.length>11000)return
 const pcm=Buffer.from(b64,'base64')
 if(pcm.length!==8192||!s.proc?.stdin.writable||s.proc.stdin.writableLength>128000)return
 s.proc.stdin.write(pcm)
}
async function start(refine){
 const room=roomOf(page.url())
 if(run||closing||!room)return send('error','请先进入直播间，等待页面载入')
 const s=run={room,id:++seq}
 send('started',room)
 const args=['-B',path.join(root,'live/asr_stdio.py')]
 if(refine&&ready)args.push('--sensevoice')
 const proc=s.proc=spawn(path.join(root,'target/live/venv/bin/python'),args,{stdio:['pipe','pipe','ignore']})
 s.finished=new Promise(done=>proc.once('close',done))
 const failed=()=>{if(run===s){stop();send('error','本机语音服务未就绪')}}
 proc.on('error',failed);proc.stdin.on('error',failed);proc.once('close',failed)
 createInterface({input:proc.stdout}).on('line',line=>{
  try{
   const r=JSON.parse(line)
   if(r.ready&&run===s)send('ready',!!r.refiner)
   else if(typeof r.text==='string'&&(run===s||closing))send('speech',r)
  }catch{}
 })
 try{
  const {frameTree}=await cdp.send('Page.getFrameTree')
  s.loader=frameTree.frame.loaderId
  const worldName='EchoLive'
  const {executionContextId}=await cdp.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName})
  if(run!==s)return
  s.world=executionContextId
  await cdp.send('Runtime.addBinding',{name:'echoOut',executionContextId})
  const script=readFileSync(path.join(root,'live/embedded/room.cjs'),'utf8')
  const expression=`(()=>{
    const handlers={}
    globalThis.echoRoomBridge={ipcRenderer:{
     on:(event,fn)=>handlers[event]=fn,
     send:(event,id,type,data)=>{
      if(type==='pcm')data=btoa(String.fromCharCode(...new Uint8Array(data)))
      echoOut(JSON.stringify([event,id,type,data]))
     }
    },close:()=>handlers['live:capture']({},null)}
    ${script}
    handlers['live:capture']({},${s.id},false)
   })()`
  if(run!==s)return
  const response=await cdp.send('Runtime.evaluate',{contextId:s.world,expression})
  if(response.exceptionDetails)throw Error('room')
 }catch{if(run===s){stop();send('error','直播页发生变化，请在加载完成后再开始')}}
}
async function input({op,arg}){
 if(exiting)return
 if(op==='close')return shutdown()
 await loaded
 if(op==='rate'||op==='sync'){
  if(op==='rate')rate=arg===0?0:arg===1?1:7
  if(rate!==7&&pressed)await pointer('pointerUp')
  if(rate){snapshot();requestFrame()}
  return
 }
 if(op==='navigate')return navigate(String(arg))
 if(op==='back'||op==='refresh'){
  navigationId++
  await stop()
  if(op==='back'&&backStack.length){
   const {currentIndex,entries}=await cdp.send('Page.getNavigationHistory')
   if(currentIndex<1||!parse(entries[currentIndex-1]?.url))return navigate(backStack.pop())
  }
  return page[op==='back'?'goBack':'reload']({waitUntil:'domcontentloaded',timeout:20000})
 }
 if(op==='start')return start(arg===true)
 if(op==='stop')return stop()
 if(!parse(page.url()))return
 if(op==='login'){
  const button=page.getByText(/^(登录|登录抖音|登录后聊天|需先登录，才能开始聊天)$/).filter({visible:true}).first()
  if(await button.count())await button.click({timeout:2000})
  else send('error','请在直播页面内选择登录，或在直播大厅登录。')
  return
 }
 if(['click','pointerDown','pointerUp','move','wheel'].includes(op))return pointer(op,arg)
 await pointerQueue
 if(op==='key'&&typeof arg==='string'&&['Enter','Backspace','Escape','Tab','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(arg))await page.keyboard.press(arg)
 if(op==='text'&&typeof arg==='string'&&arg.length<=120)await page.keyboard.insertText(arg)
}
async function shutdown(){
 if(exiting)return
 exiting=true
 setTimeout(()=>process.exit(),4000).unref()
 await stop()
 await context?.close().catch(()=>{})
 process.exit()
}
// The emulated page and the native Chrome content area are different sizes
// on macOS. A screencast captures only the latter, even in headless mode.
async function fitContent(cdp){
 const {windowId}=await cdp.send('Browser.getWindowForTarget')
 // If unavailable, use the actual captured dimensions from the first frame.
 await cdp.send('Browser.setContentsSize',{windowId,...viewport}).catch(()=>{})
}
async function correctBounds(cdp,{deviceWidth,deviceHeight}){
 const {windowId,bounds}=await cdp.send('Browser.getWindowForTarget')
 await cdp.send('Browser.setWindowBounds',{windowId,bounds:{
  width:bounds.width+viewport.width-deviceWidth,
  height:bounds.height+viewport.height-deviceHeight
 }})
}
async function boot(){
 context=await chromium.launchPersistentContext(profile,{
  channel:'chrome',headless:true,chromiumSandbox:true,
  viewport,deviceScaleFactor:1,locale:'zh-CN',acceptDownloads:false,
  ignoreDefaultArgs:['--mute-audio'],args:['--autoplay-policy=no-user-gesture-required']
 })
 page=context.pages()[0]||await context.newPage()
 await context.route('**/*',r=>{
  const req=r.request()
  if(req.isNavigationRequest()&&req.resourceType()==='document'&&!parse(req.url())){
   try{if(!req.frame().parentFrame())return r.abort()}catch{return r.abort()}
  }
  return r.continue()
 })
 context.on('page',popup=>adoptPopup(popup).catch(()=>send('error','新页面打开失败，请重试')))
 await activate(page,await prepareStream(page))
 await navigate(home)
}
async function prepareStream(target){
 const stream=await context.newCDPSession(target)
 await stream.send('Page.enable')
 await fitContent(stream)
 await stream.send('Runtime.enable')
 return stream
}
async function activate(target,stream){
 clearFrame()
 page=target
 cdp=stream
 pressed=false
 lastFrame=0
 target.on('framenavigated',f=>{
  if(target!==page||f!==target.mainFrame())return
  navigationId++
  clearFrame()
  if(run&&roomOf(f.url())!==run.room)stop()
  snapshot()
  requestFrame()
 })
 target.on('domcontentloaded',()=>{if(target===page){snapshot();requestFrame()}})
 target.on('close',()=>{if(target===page)shutdown()})
 stream.on('Page.frameNavigated',({frame})=>{
  if(stream!==cdp)return
  if(!frame.parentId&&run?.loader&&frame.loaderId!==run.loader)stop()
 })
 stream.on('Runtime.bindingCalled',({name,executionContextId,payload})=>{
  if(stream!==cdp)return
  const s=run
  if(!s||name!=='echoOut'||executionContextId!==s.world||roomOf(page.url())!==s.room||payload.length>60000)return
  try{
   const [event,id,kind,data]=JSON.parse(payload)
   if(id!==s.id)return
   if(event==='live:moved')return stop()
   if(kind==='pcm')return audio(s,data)
   if(['state','messages'].includes(kind)&&Array.isArray(data)&&data.length<=100&&data.every(x=>typeof x==='string'&&x.length<=200))send(kind,data)
  }catch{}
 })
 // Keep the final update of a burst, including focus or text changes on a static page.
 let pending,timer,adjustedAt=0,attempts=0,frameVersion=0,refreshTimer
 const current=()=>stream===cdp&&!exiting&&rate&&parse(page.url())
 function flushFrame(){
  timer=null
  if(pending&&current()){
   lastFrame=Date.now()
   frameVersion++
   send('frame',pending)
  }
  pending=null
 }
 function cancelPending(){
  clearTimeout(timer);timer=null;pending=null
  clearTimeout(refreshTimer)
 }
 clearFrame=()=>{
  frameVersion++
  cancelPending()
  send('clearFrame')
 }
 // Static pages may not emit another screencast frame after a tab switch.
 // Never overwrite a more recent frame with a late still image.
 requestFrame=()=>{
  cancelPending()
  const version=++frameVersion
  if(!current())return
  refreshTimer=setTimeout(async()=>{
   if(!current()||version!==frameVersion)return
   try{
    // A scaled clip temporarily resizes Chrome's layout during input.
    const {data}=await stream.send('Page.captureScreenshot',{format:'jpeg',quality:73})
    if(current()&&version===frameVersion&&data.length<1500000){
     pending=data
     flushFrame()
    }
   }catch{
    if(current()&&version===frameVersion)send('error','画面未同步，请点击「同步画面」重试')
   }
  },40)
 }
 stream.on('Page.screencastFrame',({data,sessionId,metadata})=>{
  stream.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
  if(stream!==cdp)return
  if(metadata.deviceWidth!==viewport.width||metadata.deviceHeight!==viewport.height){
   pending=null
   if(Date.now()-adjustedAt<750||attempts>=2)return
   adjustedAt=Date.now()
   attempts++
   correctBounds(stream,metadata).catch(()=>send('error','直播页尺寸同步失败，请重新连接'))
   return
  }
  attempts=0
  if(!rate||!parse(page.url())||data.length>=1500000)return
  pending=data
  if(!timer)timer=setTimeout(flushFrame,Math.max(0,1000/(pressed?20:rate)-(Date.now()-lastFrame)))
 })
 snapshot()
 await target.bringToFront()
 await stream.send('Page.startScreencast',{format:'jpeg',quality:73,maxWidth:1360,maxHeight:765,everyNthFrame:1})
 requestFrame()
}
process.on('SIGTERM',shutdown)
process.stdout.on('error',shutdown)
const loaded=boot().catch(()=>{send('error','无法启动内嵌直播页，请检查本机 Chrome 和直播组件');shutdown()})
const lines=createInterface({input:process.stdin})
lines.on('close',shutdown)
lines.on('line',line=>{
 try{input(JSON.parse(line)).catch(()=>send('error','直播页暂时无法响应，请刷新'))}catch{}
})
