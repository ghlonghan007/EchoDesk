// Use the pixels Echo actually displays, not a DOM rectangle from the remote page.
const assert=require('node:assert/strict')
const path=require('node:path')
const os=require('node:os')
const fs=require('node:fs')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const {pathToFileURL}=require('node:url')
const source=path.resolve(__dirname,'../../live/workspace')
if(process.argv[2]==='--fixture'){
 const {chromium}=require(path.join(source,'node_modules/playwright-core'))
 const launch=chromium.launchPersistentContext.bind(chromium)
 chromium.launchPersistentContext=async(...args)=>{
  const ctx=await launch(...args),page=ctx.pages()[0]
  if(process.env.ECHO_TEST_LEGACY_CHROME==='1'){
   const open=ctx.newCDPSession.bind(ctx)
   ctx.newCDPSession=async target=>{
    const c=await open(target),send=c.send.bind(c)
    c.send=(op,params)=>op==='Browser.setContentsSize'?Promise.reject(Error('unsupported')):send(op,params)
    return c
   }
  }
  await page.exposeFunction('reportFocus',(field,length)=>process.stdout.write(JSON.stringify(['testFocus',{field,length}])+'\n'))
  await page.exposeFunction('reportPointer',event=>process.stdout.write(JSON.stringify(['testPointer',event])+'\n'))
  await page.route('**/*',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:`
    <style>input{position:fixed;width:180px;height:26px;border:0;background:#00e900;left:60%;top:43%}
    #bottom{background:#e90000;left:13%;top:auto;bottom:9px}</style>
    <input id="phone" placeholder="输入手机号"><input id="bottom" placeholder="验证码">
    <div style="position:fixed;inset:0 0 80%;background:blue"></div>
    <script>
     const stripe=document.querySelector('div')
     document.addEventListener('pointermove',e=>{
      if(!e.buttons||e.clientY>150)return
      stripe.style.background='purple'
      reportPointer('held')
     })
     document.addEventListener('pointerup',e=>{
      if(e.clientY>150)return
      stripe.style.background='orange'
      reportPointer('released')
     })

     document.addEventListener('focusin',e=>reportFocus(e.target.id,0))
     document.addEventListener('input',e=>reportFocus(e.target.id,e.target.value.length))
    </script>`}))
  return ctx
 }
 process.argv.splice(2,1)
 require(path.join(source,'browser.cjs'))
}else main().catch(e=>{console.error(e);process.exitCode=1})

async function main(){
 const {chromium}=require('playwright')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'echo-click-'))
 const browser=await chromium.launch({channel:'chrome',headless:true})
 const worker=spawn(process.execPath,[__filename,'--fixture',dir],{stdio:['pipe','pipe','inherit']})
 const exit=new Promise(resolve=>worker.once('close',resolve))
 try{
  const page=await browser.newPage({deviceScaleFactor:2})
  page.setDefaultTimeout(6000)
  await page.exposeFunction('sendToRoom',(op,arg)=>worker.stdin.write(JSON.stringify({op,arg})+'\n'))
  await page.addInitScript(samples=>{
   const board={revision:1,online:true,logs:[],tasks:samples.map((s,k)=>({id:k+1,k,p:s[1],s:4,approved:true,time:Date.now()}))}
   window.echoAPI=async(n,a)=>{
    if(n==='bootstrap')return {samples,admin:false}
    if(n==='snapshot')return {board}
    if(n==='live_workspace'){
     if(a.events)window.feed=event=>a.events.onmessage(event)
     if(a.op!=='connect')await sendToRoom(a.op,a.arg)
    }
   }
  },require('../../src/examples.json'))
  await page.goto(pathToFileURL(path.join(source,'../../ui/index.html')).href)
  await page.locator('.side-nav [data-a=liveAgent]').first().click()
  await page.locator('.lvPreview').click()
  createInterface({input:worker.stdout}).on('line',line=>{
   page.evaluate(event=>{
    if(event[0]==='testFocus')window.focusedField=event[1]
    else if(event[0]==='testPointer')window.pointerState=event[1]
    else {if(event[0]==='frame')window.receivedFrames=(window.receivedFrames||0)+1;window.feed(event)}
   },JSON.parse(line)).catch(()=>{})
  })
  await page.waitForFunction(()=>{
   const img=document.querySelector('.lvViewport img')
   if(!img?.naturalWidth||!img.complete)return false
   const canvas=document.createElement('canvas')
   const ctx=canvas.getContext('2d')
   ctx.drawImage(img,0,0,300,150)
   const data=ctx.getImageData(0,0,300,150).data
   return data.some((v,i)=>i%4===1&&v-data[i-1]>130)
  })
  for(const [width,height] of [[1350,812],[820,610],[1580,590]]){
   await page.setViewportSize({width,height})
   for(const id of ['phone','bottom']){
    const bounds=await page.locator('.lvViewport img').boundingBox()
    const target=await page.evaluate(id=>{
     const img=document.querySelector('.lvViewport img')
     const canvas=document.createElement('canvas')
     const w=canvas.width=img.naturalWidth,h=canvas.height=img.naturalHeight
     const ctx=canvas.getContext('2d')
     ctx.drawImage(img,0,0)
     const pixels=ctx.getImageData(0,0,w,h).data
     let x=0,y=0,count=0
     for(let k=0;k<pixels.length;k+=4){
      if(id==='phone'?pixels[k+1]-pixels[k]>130:pixels[k]-pixels[k+1]>130){
       x+=(k/4)%w;y+=Math.floor(k/4/w);count++
      }
     }
     window.focusedField=null
     return {x:x/count/w,y:y/count/h,count,w,h}
    },id)
    assert(target.count>200,id+' field cropped out')
    await page.mouse.click(bounds.x+target.x*bounds.width,bounds.y+target.y*bounds.height)
    await page.waitForFunction(id=>window.focusedField?.field===id,id,{timeout:2200})
    await page.keyboard.press('7')
    await page.waitForFunction(id=>window.focusedField?.field===id&&window.focusedField.length>0,id)
    assert(Math.abs(target.w*9/16-target.h)<1,"screencast aspect ratio")
    console.log('PASS',width,height,id,'focus and typing',target.w,target.h)
   }
  }
  const box=await page.locator('.lvViewport').boundingBox()
  const expectStripe=async(selector,color)=>page.waitForFunction(([selector,color])=>{
   const img=document.querySelector(selector)
   if(!img?.complete||!img.naturalWidth)return false
   const ctx=document.createElement('canvas').getContext('2d')
   ctx.drawImage(img,0,0,30,15)
   const [r,g,b]=ctx.getImageData(10,1,1,1).data
   return color==='purple'?r>95&&r<165&&g<25&&b>95:r>220&&g>130&&b<40
  },[selector,color],{timeout:2500})
  await page.mouse.move(box.x+box.width*.2,box.y+box.height*.1)
  await page.mouse.down()
  await page.mouse.move(box.x+box.width*.4,box.y+box.height*.1)
  await page.waitForFunction(()=>window.pointerState==='held',null,{timeout:2200})
  await expectStripe('.lvViewport img','purple')
  await page.mouse.up()
  await page.waitForFunction(()=>window.pointerState==='released')
  await expectStripe('.lvViewport img','orange')
  console.log('PASS · live pointer movement before release, release repaints')
  for(const selector of ['[data-live=chat]','.lvPreview','[data-live=sync]']){
   const before=await page.evaluate(()=>window.receivedFrames)
   await page.locator(selector).click()
   await page.waitForFunction(n=>window.receivedFrames>n,before,{timeout:2500})
   await expectStripe(selector==='[data-live=chat]'?'.lvPreview img':'.lvViewport img','orange')
  }
  console.log('PASS · static page preserved across both tabs, forced frame without reload')
 }finally{
  worker.stdin.end()
  await exit
  await browser.close()
  fs.rmSync(dir,{recursive:true,force:true})
 }
}
