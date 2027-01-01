const {app,BrowserWindow,WebContentsView,session,ipcMain}=require('electron')
const path=require('node:path')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const ROOT=path.resolve(__dirname,'../..')
const canRefine=['model.int8.onnx','tokens.txt'].every(f=>require('node:fs').existsSync(path.join(ROOT,'target/live/sensevoice',f)))
const home='https://live.douyin.com/'
const sample=Number(process.argv.find(v=>/^--verify-random=[1-9]$/.test(v))?.split('=')[1]||0)
const pair=sample&&process.argv.includes('--compare-asr')?require('../../tests/live_pair.cjs'):null
const verify=sample||process.argv.find(v=>/^--verify-room=\d+$/.test(v))?.split('=')[1]
app.setName('EchoLive')
app.setPath('userData',path.join(app.getPath('appData'),verify?'dev.echo.live.test':'dev.echo.live'))
let win,wc,web,run,counter=0,finishing=false
if(!app.requestSingleInstanceLock()){app.quit();return}
app.on('second-instance',()=>{win?.restore();win?.show();win?.focus()})
function parse(value){
 try{
  const u=new URL(value)
  if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['www.douyin.com','live.douyin.com'].includes(u.hostname))return u
 }catch{}
}
const roomOf=value=>{const url=parse(value);return url?.hostname==='live.douyin.com'&&/^\/\d+\/?$/.test(url.pathname)?url.pathname.split('/')[1]:''}
const update=(type,data)=>{if(win&&!win.isDestroyed())win.webContents.send('agent:update',type,data)}
function navigate(value){
 const u=parse(value)
 if(!u){update('error','请输入 www.douyin.com 或 live.douyin.com 的 HTTPS 地址');return}
 stop()
 wc.loadURL(u.href).catch(e=>{if(e.code!=='ERR_ABORTED')update('error','页面加载失败，请点刷新重试。')})
}
function layout(){
 const [width,height]=win.getContentSize()
 const top=56,bottom=Math.max(285,Math.min(372,Math.round(height*.385)))
 web.setBounds({x:0,y:top,width,height:height-top-bottom})
 wc.setZoomFactor(Math.max(.55,Math.min(.96,width/1410,(height-top-bottom)/730)))
 update('layout',bottom)
}
function changed(){
 const u=parse(wc.getURL())
 if(run&&roomOf(u?.href)!==run.room)stop()
 update('location',{canRefine,url:u?u.origin+u.pathname:'',room:roomOf(u?.href)})
}
function endCapture(){
 if(!wc.isDestroyed())wc.send('live:capture',null)
 if(win&&!win.isDestroyed())win.webContents.send('agent:listen',null)
}
function stop(){
 const s=run
 if(!s)return
 run=null;finishing=true
 endCapture()
 update('closing')
 s.proc.stdin.end()
 const timer=setTimeout(()=>s.proc.kill(),3500)
 s.proc.once('close',()=>{clearTimeout(timer);finishing=false;if(!wc.isDestroyed())changed();update('stopped')})
}
function start(refine){
 const room=roomOf(wc.getURL())
 if(!room||run||finishing||wc.isLoadingMainFrame())return update('error','请先进入具体的抖音直播间，等待页面加载完成。')
 const args=['-B',path.join(ROOT,'live/asr_stdio.py')]
 if(refine===true&&canRefine)args.push('--sensevoice')
 const proc=spawn(path.join(ROOT,'target/live/venv/bin/python'),args,{stdio:['pipe','pipe','inherit']})
 const s=run={proc,id:++counter,room,tab:true,voice:'正在连接直播声音',chat:'等待评论区'}
 const failed=()=>{if(run===s){stop();update('error','识别服务未就绪，请重新启动直播副驾。')}}
 proc.once('error',failed);proc.stdin.on('error',failed)
 proc.once('close',()=>{if(run===s){run=null;endCapture();update('stopped');update('error','转录服务已退出。')}})
 createInterface({input:proc.stdout}).on('line',line=>{
  try{
   const r=JSON.parse(line)
   if(r.ready&&run===s)update('ready',!!r.refiner)
   else if(typeof r.text==='string'&&(run===s||finishing)){
    if(verify&&r.refined)console.log('Refined segment',r.text.length)
    update('speech',r)
   }
  }catch{}
 })
 update('started',room)
 wc.send('live:capture',s.id,true)
 win.webContents.send('agent:listen',s.id)
}
function writeAudio(s,data){
 if(s.proc.stdin.writable&&s.proc.stdin.writableLength<128000){
  s.proc.stdin.write(Buffer.from(data))
  pair?.push(s.room,data)
 }
}
ipcMain.on('agent:audio',(e,id,type,data)=>{
 const s=run
 if(!s?.tab||id!==s.id||!win||e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame||roomOf(wc.getURL())!==s.room)return
 if(type==='fallback'){
  if(verify)console.log('tab fallback',data)
  s.tab=false;wc.send('live:element',id)
  return
 }
 if(type!=='pcm'||!(data instanceof ArrayBuffer)||data.byteLength!==8192)return
 if(new Int16Array(data).some(n=>Math.abs(n)>70)){
  if(verify&&!s.sound)console.log('PASS · audible room tab PCM')
  s.sound=Date.now()
 }
 const voice=s.sound&&Date.now()-s.sound<4000?'本地转录中':s.player||'等待直播声音'
 if(voice!==s.voice){s.voice=voice;update('state',[voice,s.chat])}
 writeAudio(s,data)
})
ipcMain.on('live:moved',(e,id)=>{if(e.sender===wc&&run?.id===id)stop()})
ipcMain.on('live:event',(e,id,type,data)=>{
 const s=run
 if(!s||id!==s.id||e.sender!==wc||e.senderFrame!==wc.mainFrame||roomOf(wc.getURL())!==s.room)return
 if(type==='pcm'){
  if(!s.tab&&data instanceof ArrayBuffer&&data.byteLength===8192)writeAudio(s,data)
 }else if(['messages','state'].includes(type)&&Array.isArray(data)&&data.length<=120&&data.every(t=>typeof t==='string'&&t.length<=200)){
  if(type==='state'&&s.tab){s.player=data[0];s.chat=data[1];update(type,[s.voice,s.chat])}
  else update(type,data)
 }
})
ipcMain.handle('agent:action',(e,op,arg)=>{
 if(!win||e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame)return
 switch(op){
  case 'start':return start(arg)
  case 'stop':return stop()
  case 'navigate':return navigate(String(arg))
  case 'refresh':stop();wc.reload();break
  case 'back':if(wc.navigationHistory.canGoBack()){stop();wc.navigationHistory.goBack()}break
  case 'pin':win.setAlwaysOnTop(!win.isAlwaysOnTop());return win.isAlwaysOnTop()
 }
})
app.whenReady().then(async()=>{
 win=new BrowserWindow({title:'Echo · 直播副驾',width:1190,height:890,minWidth:760,minHeight:625,backgroundColor:'#101316',webPreferences:{partition:'shell',sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'bridge.cjs')}})
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',e=>e.preventDefault())
 const isolated=session.defaultSession
 isolated.setPermissionRequestHandler((_,permission,cb)=>{if(verify)console.log('permission',permission);cb(false)})
 if(verify){
  isolated.webRequest.onCompleted(d=>{if(d.resourceType==='webSocket')console.log('room channel status',d.statusCode)})
  isolated.webRequest.onErrorOccurred(d=>{if(d.resourceType==='webSocket')console.log('room channel error',d.error)})
 }
 isolated.on('will-download',e=>e.preventDefault())
 web=new WebContentsView({webPreferences:{preload:path.join(__dirname,'room.cjs'),sandbox:true,nodeIntegration:false,contextIsolation:true}})
 win.contentView.addChildView(web);wc=web.webContents
 win.webContents.session.setDisplayMediaRequestHandler((req,grant)=>{
  if(!run?.tab||!win||win.isDestroyed()||req.frame!==win.webContents.mainFrame||!req.audioRequested||!req.videoRequested||
     wc.isDestroyed()||roomOf(wc.getURL())!==run.room)return grant(null)
  grant({video:wc.mainFrame,audio:wc.mainFrame,enableLocalEcho:true})
 })
 win.webContents.on('render-process-gone',()=>stop())
 if(verify)console.log('embedded Chromium',process.versions.chrome)

 wc.setWindowOpenHandler(({url})=>{if(parse(url))setImmediate(()=>navigate(url));return {action:'deny'}})
 for(const event of ['will-navigate','will-redirect'])wc.on(event,(e,url)=>{if(!parse(url))e.preventDefault()})
 wc.on('did-start-navigation',(_,url,inPlace,main)=>{if(main&&(!inPlace||roomOf(url)!==run?.room))stop()})
 wc.on('did-navigate-in-page',changed);wc.on('did-finish-load',()=>{layout();wc.focus();changed()})
 wc.on('render-process-gone',()=>{stop();update('error','直播页已退出，请刷新。')})
 win.on('resize',layout)
 win.on('closed',()=>{if(run)run.proc.kill();if(!wc.isDestroyed())wc.close();win=null;app.quit()})
 await win.loadFile(path.join(__dirname,'index.html'))
 layout();navigate(home)
 if(sample)require('./sample.cjs')(win,wc,sample,app,pair)
 else if(verify)require('./verify.cjs')(win,wc,verify,app)
})
