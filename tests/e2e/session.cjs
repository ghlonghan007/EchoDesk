const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const samples=require('../../src/examples.json')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:1150,height:730}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(5000)
  const get=s=>page.locator(s)
  const act=a=>get('[data-a="'+a+'"]:visible').first().click()
  const send=async text=>{await get('#prompt').fill(text);await get('#prompt').press('Enter')}
  const submit=async text=>{await send(text);await get('.model-reply').last().locator('.link').waitFor()}
  const snap=name=>process.env.ECHO_SCREENSHOTS?page.screenshot({path:path.join(process.env.ECHO_SCREENSHOTS,'session-'+name+'.png')}):null
  await page.addInitScript(samples=>{
   window.ops=[]
   const board={revision:1,online:true,logs:[],tasks:samples.map((s,k)=>({id:1+k,k,p:s[1],s:4,approved:true,time:Date.now()}))}
   window.echoAPI=async(name,args)=>{
    if(name==='bootstrap')return {admin:false,samples,agentMemory:true,modelService:{model:'test-model',base:'',hasKey:false}}
    if(name==='snapshot')return args.revision?{}:{board}
    const r=args.request
    ops.push(r)
    if(r.op==='chat')return {text:r.text==='长回复'?'长'.repeat(12000):'收到。'}
    if(r.op==='compact'){
     if(window.failCompact&&!--window.failCompact)throw Error('无法生成摘要')
     if(window.holdSummary)await new Promise(resolve=>{window.resumeSummary=resolve})
     return {text:r.summary?'第二次摘要':'本轮讨论了偏好。'}
    }
    throw Error(name)
   }
  },samples)
  await page.goto(pathToFileURL(path.resolve(__dirname,'../../ui/index.html')).href)
  for(let i=1;i<=4;i++)await submit('问题'+i)
  assert.equal(await get('.session-tip').count(),0)
  await submit('问题5')
  await get('.session-tip').waitFor()
  await snap('limit')
  assert.deepEqual(await page.evaluate(()=>ops.map(x=>x.op)),Array(5).fill('chat'))
  await act('model:later')
  await submit('问题6')
  assert.equal(await get('.session-tip').count(),0)
  await get('#prompt').fill('/')
  await act('model:compactCommand')
  await get('.session-summary').waitFor()
  assert.equal(await page.evaluate(()=>ops.at(-1).history.length),6)
  assert.equal(await get('.model-reply').count(),6)
  await get('.session-summary summary').click()
  await act('model:fromSummary')
  assert.equal(await get('#extractText').inputValue(),'本轮讨论了偏好。')
  await get('#extractNote [data-a=dismiss]').click()
  await submit('后续问题')
  const last=()=>page.evaluate(()=>ops.at(-1))
  assert.deepEqual(await last(),{op:'chat',history:[],text:'后续问题',summary:'本轮讨论了偏好。'})
  await act('new')
  await submit('另一会话')
  assert.deepEqual(await last(),{op:'chat',history:[],text:'另一会话',summary:null})
  assert.equal(await get('.session-summary').count(),0)
  await act('tab:new')
  await page.evaluate(()=>{window.failCompact=1})
  await send('/compact')
  await get('.session-tip').getByText(/压缩失败/).waitFor()
  assert.equal((await last()).history.length,1)
  assert.equal((await last()).summary,'本轮讨论了偏好。')
  await get('.session-summary summary').click()
  assert.match(await get('.session-summary').innerText(),/本轮讨论了偏好/)
  await act('model:compact')
  await get('.session-summary summary').getByText(/已压缩 7 轮/).waitFor()
  await submit('长回复')
  await get('.session-tip').getByText(/2000/).waitFor()
  assert.equal((await last()).summary,'第二次摘要')
  await act('model:compact')
  await get('.session-summary summary').getByText(/已压缩 8 轮/).waitFor()
  assert.equal((await last()).history[0].answer.length,12000)
  // A failed second batch must not replace the last successful checkpoint.
  await submit('长回复')
  await submit('长回复')
  await page.evaluate(()=>{window.failCompact=2})
  await send('/compact')
  await get('.session-tip').getByText(/压缩失败/).waitFor()
  await get('.session-summary summary').getByText(/已压缩 8 轮/).waitFor()
  await act('model:compact')
  await get('.session-summary summary').getByText(/已压缩 10 轮/).waitFor()
  // Closing an in-flight session cannot populate a new one with its late result.
  await submit('这条只属于原标签')
  await page.evaluate(()=>{window.holdSummary=true})
  await send('/compact')
  await page.waitForFunction(()=>!!window.resumeSummary)
  await act('closeTab:new')
  await page.evaluate(()=>window.resumeSummary())
  await act('new')
  await submit('重开的标签')
  assert.deepEqual(await last(),{op:'chat',history:[],text:'重开的标签',summary:null})
  assert.equal(await get('.session-summary').count(),0)
  assert.ok(await page.evaluate(()=>ops.every(x=>x.op==='chat'||x.op==='compact')))
  assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(localStorage)),/本轮讨论|问题6|第二次摘要/)
  assert.deepEqual(errors,[])
  console.log('Session limits, snooze, incremental summaries, tab isolation, retries and manual memory boundary passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
