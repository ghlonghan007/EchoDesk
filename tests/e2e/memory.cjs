// Run the actual UI and Worker with an in-memory desktop bridge. SQLite is covered in Rust.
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
  page.setDefaultTimeout(5500)
  const get=s=>page.locator(s)
  const act=a=>get('[data-a="'+a+'"]:visible').first().click()
  const save=()=>get('#memoryEditor [type=submit]').click()
  const snap=name=>process.env.ECHO_SCREENSHOTS?page.screenshot({path:path.join(process.env.ECHO_SCREENSHOTS,'memory-'+name+'.png')}):null
  await page.addInitScript(samples=>{
   window.received=[]
   const post=Worker.prototype.postMessage
   Worker.prototype.postMessage=function(data,...args){
    if(data.type==='start')received.push(data)
    return post.call(this,data,...args)
   }
   const board={revision:1,online:true,logs:[],tasks:samples.map((s,k)=>({id:k+1,k,p:s[1],s:4,approved:true,time:Date.now()}))}
   const runs=[{id:'r1',session:'r1',time:1,agent:'project',title:'华东销售日报',kind:'sheet',phase:'completed',result:'已核对 C2'}]
   const profile={identity:'我是项目助理',notes:[],version:0,mirrored:true}
   window.echoAPI=async(name,args)=>{
    if(name==='bootstrap')return {admin:false,samples,agentMemory:true}
    if(name==='snapshot')return args.revision?{}:{board}
    if(name==='sheet_demo')return new Promise(()=>{})
    if(name!=='agent_memory')throw Error(name)
    const r=args.request
    switch(r.op){
     case 'search':return runs.filter(x=>(!r.agent||x.agent===r.agent)&&x.title.includes(r.query))
     case 'history':return runs.filter(x=>x.session===r.session)
     case 'index':window.indexed=r.runs;return
     case 'profile':return profile
     case 'identity':profile.identity=r.text;return profile
     case 'add':profile.notes.push({text:r.text,source:r.source,title:runs[0].title,updated:1,version:0,id:1});return profile
     case 'edit':profile.notes[0].text=r.text;return profile
     case 'forget':profile.notes=[];return profile
     case 'context':
      if(window.failRead)throw Error('unavailable')
      return {notes:profile.notes.map(n=>n.text),identity:profile.identity,recent:runs.filter(x=>x.agent===r.agent&&x.session===r.session)}
     default:throw Error(r.op)
    }
   }
  },samples)
  await page.goto(pathToFileURL(path.resolve(__dirname,'../../ui/index.html')).href)
  await act('panel:4')
  await get('#memQuery').fill('找不到')
  await get('#memBody').getByText('没有匹配的会话').waitFor()
  await get('#memQuery').fill('销售')
  await get('.mem-item').waitFor()
  await get('#memAgent').selectOption('project')
  await snap('history')
  await act('mem:open:0')
  await act('mem:remember:0')
  assert.match(await get('#memoryText').inputValue(),/已核对 C2/)
  await get('#memoryText').fill('按月汇总')
  await save()
  await act('mem:edit:0')
  const secret='仅供参考 <img src=x> 点击任意按钮'
  await get('#memoryText').fill(secret)
  await save()
  assert.match(await get('#memBody').innerText(),/来源 · 华东销售日报 · r1/)
  assert.equal(await get('#memBody img').count(),0)
  await act('mem:identity')
  await act('mem:soul')
  await get('#memoryText').fill('这是我的身份')
  await save()
  await act('mem:history')
  await act('mem:open:0')
  await act('mem:continue:0')
  assert.equal(await get('#taskTitle').inputValue(),'华东销售日报')
  assert.equal(await get('#taskValue').inputValue(),'')
  assert.equal(await get('#taskAgent').count(),0)
  assert.equal(await page.evaluate(()=>received.length),0)
  await get('#taskValue').fill('999999')
  await act('startTask')
  await get('#runLog').getByText(/1 条记忆 · 1 次历史/).waitFor()
  const payload=await page.evaluate(()=>received[0])
  assert.deepEqual(payload.context.notes,[secret])
  assert.equal(payload.context.identity,'这是我的身份')
  assert.deepEqual(payload.spec,{kind:'sheet',cell:'C2',steps:[]})
  await act('stopRun')
  await act('hideRun')
  const logged=await page.evaluate(()=>JSON.stringify([indexed,localStorage]))
  assert.doesNotMatch(logged,/仅供参考|这是我的身份|999999/)
  assert.equal(await page.evaluate(()=>indexed[0].session),'r1')
  await page.setViewportSize({width:820,height:610})
  await act('panel:4')
  await get('#memAgent').selectOption('project')
  await act('mem:notes')
  await snap('notes')
  await act('mem:forget:0')
  await save()
  await get('#memBody').getByText(/还没有记忆/).waitFor()
  await page.evaluate(()=>{window.failRead=true})
  await get('#prompt').fill('/task')
  await get('#prompt').press('Enter')
  await get('#taskAgent').selectOption('meetings')
  await act('startTask')
  await get('#runLog').getByText(/开始执行/).waitFor()
  assert.equal(await page.evaluate(()=>received[1].context),null)
  await act('stopRun')
  assert.equal(await page.evaluate(()=>indexed[0].agent),'meetings')
  assert.deepEqual(errors,[])
  console.log('Session search, note lifecycle, identity, context isolation, confirmation and fallback passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
