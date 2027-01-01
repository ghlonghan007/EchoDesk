// Exercise the real workspace with a deterministic IPC adapter. Rust tests cover HTTP.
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
  const get=s=>page.locator(s)
  const act=a=>get('[data-a="'+a+'"]:visible').first().click()
  const send=async text=>{await get('#prompt').fill(text);await get('#prompt').press('Enter')}
  const calls=()=>page.evaluate(()=>operations)
  const snap=name=>process.env.ECHO_SCREENSHOTS?page.screenshot({path:path.join(process.env.ECHO_SCREENSHOTS,'model-'+name+'.png')}):null
  const button=name=>page.getByRole('button',{name,exact:true}).last().click()
  await page.addInitScript(samples=>{
   window.operations=[]
   const board={revision:1,online:true,logs:[],tasks:samples.map((s,k)=>({id:k+1,k,p:s[1],s:4,approved:true,time:Date.now()}))}
   const profile={identity:'Echo',notes:[],version:0,mirrored:true}
   window.echoAPI=async(name,args)=>{
    if(name==='bootstrap')return {admin:false,samples,agentMemory:true,modelService:{model:'',base:'',hasKey:false}}
    if(name==='snapshot')return args.revision?{}:{board}
    const r=args.request
    operations.push(r.op||r.action)
    if(name==='change')return board
    if(name==='agent_memory'){
     if(r.op==='saveCandidate'){
      if(Object.hasOwn(r,'agent'))throw Error('unexpected target')
      profile.notes.push({text:r.text,id:1,updated:Date.now(),version:0,extracted:true})
     }
     return profile
    }
    if(name!=='model_service')throw Error(name)
    if(r.op==='configure')return {model:r.model,base:r.base,hasKey:true}
    if(r.op==='disable')return {model:'',base:'',hasKey:false}
    if(r.op==='chat'){
     window.chat=r
     if(r.text==='失败')throw Error('模型请求失败')
     return {text:'已理解 <img src=x>，回复将更精简。'}
    }
    if(r.op==='extract'){
     window.extract=r
     if(r.text==='错误')throw Error('没有可用记忆')
     return {text:'候选内容'}
    }
    throw Error(r.op)
   }
  },samples)
  await page.goto(pathToFileURL(path.resolve(__dirname,'../../ui/index.html')).href)
  await send('普通问题')
  await get('#modal').getByText('选择演示场景').waitFor()
  await act('dismiss')
  await act('more')
  await act('model:settings')
  await get('#modelBase').fill('http://127.0.0.1:9999/v1')
  await get('#modelName').fill('echo-local')
  await get('#modelKey').fill('sample-key-only')
  await button('应用配置')
  await send('/task 项目日报')
  await get('#taskForm').waitFor()
  await act('cancelForm')
  assert.deepEqual(await calls(),['configure'])
  await send('请生成周报')
  assert.deepEqual(await calls(),['configure','start'])
  await act('tab:new')
  await send('希望今后每条答复更短')
  await get('.model-reply .link').waitFor()
  assert.equal(await get('.model-reply img').count(),0)
  assert.equal((await calls()).at(-1),'chat')
  await send('谢谢')
  await get('.model-reply .link').nth(1).waitFor()
  assert.equal(await page.evaluate(()=>chat.history.length),1)
  await get('.model-reply .link').first().click()
  assert.match(await get('#extractText').inputValue(),/希望今后/)
  assert.deepEqual(await calls(),['configure','start','chat','chat'])
  await get('#extractText').fill('只发这段')
  await get('#extractNote [type=submit]').click()
  await get('[aria-label="记忆候选"]').waitFor()
  assert.deepEqual(await page.evaluate(()=>extract),{op:'extract',text:'只发这段'})
  await button('取消')
  assert.ok(!(await calls()).includes('saveCandidate'))
  await send('/memory 用中文回答')
  await get('#extractNote [type=submit]').click()
  await get('[aria-label="记忆候选"]').waitFor()
  await get('#extractText').fill('使用中文简短回复')
  await snap('preview')
  await button('确认保存到 Echo')
  await get('#memBody').getByText('使用中文简短回复').waitFor()
  assert.equal(await get('#memAgent').inputValue(),'echo')
  assert.match(await get('#memBody').innerText(),/记忆 Agent · 手动确认/)
  assert.equal((await calls()).filter(x=>x==='saveCandidate').length,1)
  await snap('saved')
  await act('mode');await act('model:route:keywords')
  const before=await calls()
  await send('普通问题')
  await get('#modal').getByText('选择演示场景').waitFor()
  await act('dismiss')
  assert.deepEqual(await calls(),before)
  await act('mode');await act('model:route:model')
  await send('请生成周报')
  await get('.model-reply .link').nth(2).waitFor()
  assert.equal((await calls()).at(-1),'chat')
  await send('失败')
  await get('.model-reply').last().getByText('模型请求失败').waitFor()
  await send('记住：错误')
  await get('#extractNote [type=submit]').click()
  await get('#extractNote [role=alert]').getByText('没有可用记忆').waitFor()
  await button('取消')
  assert.equal((await calls()).filter(x=>x==='saveCandidate').length,1)
  assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(localStorage)),/sample-key-only|只发这段|使用中文简短回复/)
  assert.deepEqual(errors,[])
  console.log('Shared settings, keyword/model routing, manual extraction, cancel, edit, explicit save and failures passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
