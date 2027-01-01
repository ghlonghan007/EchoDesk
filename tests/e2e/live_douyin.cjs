// Opt-in smoke test. Only a public spoken livestream, never the user's Chrome profile.
// No raw chat, audio or video files. The DOM is used as an independent test reference.
const {chromium}=require('playwright')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const {createInterface}=require('node:readline')
const assert=require('node:assert/strict')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const room=process.argv[2]
assert(/^\d{5,18}$/.test(room),'Pass a public spoken Douyin room ID')
const norm=s=>s.replace(/[^\p{L}\p{N}]/gu,'')
;(async()=>{
 const srv=spawn('./Echo 直播副驾.command',['--test'],{stdio:['ignore','pipe','inherit']})
 let browser
 const watchdog=setTimeout(()=>{srv.kill();console.error("Watchdog");process.exit(1)},95000)
 try{
  const [url]=await once(createInterface({input:srv.stdout}),'line')
  browser=await chromium.launch({channel:'chrome',headless:false,ignoreDefaultArgs:['--mute-audio'],args:['--auto-select-tab-capture-source-by-title=EchoPublicSpokenLive']})
  const ctx=await browser.newContext({viewport:{width:1440,height:900}})
  const source=await ctx.newPage()
  source.setDefaultTimeout(16000)
  await source.goto('https://live.douyin.com/',{waitUntil:'domcontentloaded'})
  await delay(2200)
  await source.goto('https://live.douyin.com/'+room,{waitUntil:'domcontentloaded'})
  const list=source.locator('.webcast-chatroom___list').first()
  await list.waitFor({state:'visible'})
  await source.waitForFunction(()=>Array.from(document.querySelectorAll('video')).some(v=>v.videoWidth>0&&!v.paused))
  await delay(3400)
  const unmute=source.getByText('点击打开声音',{exact:true}).first()
  if(await unmute.isVisible())await unmute.click()
  else if(await source.locator('.douyin-player-muted').count())await source.keyboard.press('p')
  await delay(1000)
  console.log('source',await source.title(),await source.locator('video').evaluateAll(vs=>vs.map(v=>[v.videoWidth,v.paused,v.muted,v.volume])))
  let box=await list.boundingBox(), reference=new Set()
  console.log('comments box',box)
  // Choose only this tab in the isolated test profile via a unique test window title.
  await source.evaluate(()=>document.title='EchoPublicSpokenLive')
  const page=await ctx.newPage()
  console.log('opening Echo')
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  let ocr=0,pcm=0
  page.on('response',res=>{if(!res.ok())errors.push(new URL(res.url()).pathname+' '+res.status());else if(res.url().endsWith('/ocr'))ocr++;else if(res.url().endsWith('/pcm'))pcm++})
  page.setDefaultTimeout(12500)
  await page.goto(url)
  console.log('connected')
  await page.setViewportSize({width:1440,height:900})
  await page.click('#pick')
  console.log('picker',await source.title())
  await page.waitForSelector('#stage.selecting')
  await delay(800)
  const {x,y,w,h}=await page.evaluate(()=>{const f=frame(),b=stage.getBoundingClientRect();return {...f,x:b.x+f.x,y:b.y+f.y}})
  box=await list.boundingBox()
  const [W,H]=await source.evaluate(()=>[innerWidth,innerHeight])
  console.log('preview',x,y,w,h,W,H,box,await page.evaluate(()=>[video.videoWidth,video.videoHeight]))
  console.log('room status',await source.evaluate(()=>[document.body.innerText.includes('登录后'),document.querySelector('.webcast-chatroom___list').innerText.length]))
  await page.mouse.move(x+w*box.x/W,y+h*box.y/H)
  await page.mouse.down();await page.mouse.move(x+w*(box.x+box.width-1)/W,y+h*(box.y+box.height-2)/H,{steps:12});await page.mouse.up()
  let pinned=false,peak=0,mid=0,inPin=0
  for(let i=0;i<22;i++){
    const lines=await list.innerText()
    for(const line of lines.split('\n'))if(line.trim())reference.add(line.trim())
    await delay(950)
    const stats=await page.evaluate(()=>({asr:$('speech').textContent.length,ocr:$('ocr').textContent,chat:total,topic:$('topic').textContent,sound:$('level').value,voice:$('voice').textContent}))
    peak=Math.max(peak,stats.sound)
    if(i%5===0)console.log('step',i,stats,ocr,pcm)
    if(i===9){
      mid=ocr
      if(await page.locator('#float').isVisible()){
       await page.click('#float')
       await page.waitForFunction(()=>!!pin&&pin.document.querySelector('video')?.videoWidth>0)
       pinned=true
      }
    }
    if(i===17&&pinned){inPin=ocr-mid;await page.evaluate(()=>pin.close());await page.waitForSelector('#desk')}
  }
  const before=await page.evaluate(()=>({topic:$('topic').textContent,rows:historyRows.filter(r=>r[1]==='弹幕').map(r=>r[2]),frame:video.videoWidth}))
  await page.evaluate(()=>window.captured=active.media.getTracks())
  await page.click('#stop');await page.waitForSelector('#pick')
  const result=await page.evaluate(()=>({chars:historyRows.filter(r=>r[1]==='转录').map(r=>r[2]).join('').length,ended:captured.every(t=>t.readyState==='ended'),released:video.srcObject===null}))
  const last=pcm+ocr
  await delay(1500)
  const stopped=last===pcm+ocr
  const target=[...reference].filter(s=>s.includes('：')).map(s=>norm(s.slice(s.indexOf('：')+1)))
  const hits=before.rows.filter(r=>norm(r).length>=3&&target.some(t=>t===norm(r)))
  console.log('result',JSON.stringify({...result,frame:before.frame,peak,ocr,pcm,pinned,mid,inPin,stopped,rows:before.rows.length,matched:hits.length,referenceLines:reference.size,topic:before.topic,errors}))
  if(process.env.CHECK_OCR)console.log('preview only',before.rows.slice(0,10).map(s=>s.replace(/[0-9]{4,}/g,'*').slice(0,18)))
  assert(result.chars>5&&peak>0&&pcm>30,'ASR insufficient')
  assert(pinned&&inPin>=2&&ocr>mid+inPin,'OCR paused in PiP')
  assert(hits.length>0,'No matching comments')
  assert(!before.rows.some(s=>/欢迎来到直播间|严禁未成年|诱导消费|网络诈骗/.test(s)),'Spurious platform message')
  assert(result.ended&&result.released&&stopped,'capture still running')
  assert.deepEqual(errors,[])
 }finally{srv.kill();if(browser)await browser.close();clearTimeout(watchdog)}
})().catch(e=>{console.error(e.message.split('\n')[0]);process.exitCode=1})
