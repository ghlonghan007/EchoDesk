const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const samples=require('../../src/examples.json')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:1350,height:812}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(5000)
  await page.addInitScript(samples=>{
   window.ops=[]
   const board={revision:1,online:true,logs:[],tasks:samples.map((s,k)=>({id:k+1,k,p:s[1],s:4,approved:true,time:Date.now()}))}
   window.echoAPI=async(n,a)=>{
    if(n==='bootstrap')return {samples,admin:false,modelService:{model:'test-local'}}
    if(n==='model_service'){window.modelRequest=a.request;return {text:'本机模型回答'}}
    if(n==='snapshot')return {board}
    if(n==='live_workspace'){
     ops.push(a.op)
     if(a.events)window.feed=(...v)=>a.events.onmessage(v)
     return
    }
    throw Error(n)
   }
  },samples)
  await page.goto(pathToFileURL(path.resolve('ui/index.html')).href)
  const act=s=>page.locator(s+':visible').first().click()
  const feed=(type,value)=>page.evaluate(([k,v])=>window.feed(k,v),[type,value])
  await act('.side-nav [data-a=liveAgent]')
  await page.waitForSelector('.lvCompose')
  assert.equal(await page.locator('.lvRoom').count(),0)
  assert.equal(await page.locator('.lvStart:visible').count(),0)
  await page.locator('.lvCompose textarea').fill('客户说包装破损怎么办')
  await page.locator('.lvCompose textarea').press('Enter')
  assert.match(await page.locator('.lvReply').innerText(),/客服联系|联系店铺客服/)
  await act('.lvPreview')
  await feed('location',{url:'https://live.douyin.com/123456',room:'123456',canRefine:true})
  await act('.lvStart')
  await feed('started','123456')
  await feed('ready',false)
  await feed('speech',{text:'测试转录',speaker:1,final:true})
  await feed('messages',['几天发货？','<b>你好</b>'])
  await act('[data-a="tab:live"]')
  assert.equal(await page.locator('.lvLine').count(),3)
  assert.equal(await page.locator('.lvLine b').count(),0)
  assert.equal(await page.locator('.lvReply').count(),2)
  assert.match(await page.locator('.lvCue').innerText(),/确认配送/)
  await act('.lvModel input')
  await page.locator('.lvCompose textarea').fill('给我一个开场白')
  await page.locator('.lvCompose textarea').press('Enter')
  await page.getByText('本机模型回答').waitFor()
  const request=await page.evaluate(()=>window.modelRequest)
  assert.deepEqual(request,{op:'liveChat',text:'给我一个开场白',history:[]})
  assert(!JSON.stringify(request).includes('测试转录'))
  assert.deepEqual(request.history,[])
  await act('[data-live=messages]')
  assert.equal(await page.locator('.lvLine:visible').count(),2)
  await act('.lvPreview')
  assert.equal(await page.locator('[data-tab=liveRoom]').count(),1)
  await act('[data-live=chat]')
  await page.setViewportSize({width:820,height:610})
  assert(await page.evaluate(()=>document.querySelector('#liveHost').scrollWidth<=document.querySelector('#liveHost').clientWidth))
  await act('.lvStart')
  await feed('stopped')
  await page.evaluate(()=>act('closeTab:liveRoom'))
  await page.evaluate(()=>act('closeTab:live'))
  await act('[data-a="discardLive:live"]')
  const ops=await page.evaluate(()=>window.ops)
  assert.deepEqual(ops.filter(o=>o!=='rate'),['connect','start','stop','close'])
  assert.deepEqual(errors,[])
  console.log('PASS · agent chat, shared room tab, capture filters, safe rendering, resize, stop and close')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
