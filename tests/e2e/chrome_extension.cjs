// Optional live test in a temporary Chrome for Testing profile. No real tabs or user data.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const {randomBytes}=require('node:crypto')
const fixture=fs.readFileSync(path.join(__dirname,'../fixtures/browser-automation.html'))
const extension=path.resolve(__dirname,'../../target/Echo Chrome')
const code=randomBytes(32).toString('base64url'), secret=randomBytes(32).toString('base64url')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
let paired=false,ended=false,frameCount=0,sequence=0,next=null,answer=null,origin,extensionId
const server=http.createServer(async(req,res)=>{
 if(req.url!=='/cast'){res.writeHead(200,{'content-type':'text/html'});res.end(fixture);return}
 let body=[]
 for await(const chunk of req)body.push(chunk)
 body=Buffer.concat(body)
 const kind=req.headers['x-echo-event']
 assert.equal(req.headers.origin,'chrome-extension://'+extensionId)
 assert.equal(req.headers['x-echo-cast'],kind==='pair'?code:secret)
 let result={}
 if(kind==='pair'){
  assert.equal(body.toString(),origin+'/orders')
  assert.equal(paired,false)
  paired=true
  result={secret}
 }else if(kind==='frame'){
  assert.ok(paired&&!ended)
  assert.equal(body[0],255)
  assert.equal(body[1],216)
  frameCount++
  if(next){result=next;next=null}
 }else if(kind==='reply'){
  answer=JSON.parse(body)
 }else if(kind==='end')ended=true
 else assert.fail('unknown event '+kind)
 res.writeHead(200,{'content-type':'application/json'})
 res.end(JSON.stringify(result))
})
async function until(fn,label){
 for(let i=0;i<140;i++){if(await fn())return;await delay(80)}
 throw Error('Timeout: '+label)
}
async function action(args){
 next={id:++sequence,args}
 await until(()=>answer?.id===sequence,'step '+sequence)
 return answer.result
}
async function run(){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 origin='http://127.0.0.1:'+server.address().port
 // Extension debugging is limited to this temporary, headless test profile.
 const ctx=await chromium.launchPersistentContext('',{
  executablePath:process.env.ECHO_TEST_BROWSER,headless:true,channel:'chromium',
  args:['--enable-unsafe-extension-debugging','--disable-extensions-except='+extension,'--load-extension='+extension]
 })
 try{
  const tab=ctx.pages()[0]
  await tab.goto(origin+'/orders?private=test#one')
  const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:10000})
  extensionId=new URL(worker.url()).hostname
  const cdp=await ctx.browser().newBrowserCDPSession()
  const {targetInfos}=await cdp.send('Target.getTargets',{filter:[{type:'tab'}]})
  const targetInfo=targetInfos.find(t=>t.url===tab.url())||targetInfos[0]
  await cdp.send('Extensions.triggerAction',{id:extensionId,targetId:targetInfo.targetId})
  let popup
  await until(async()=>{
   const {targetInfos}=await cdp.send('Target.getTargets')
   popup=targetInfos.find(t=>t.url.endsWith('/popup.html'))
   return !!popup
  },'extension popup')
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:popup.targetId,flatten:false})
  let messageId=0
  async function evaluate(expression){
   const id=++messageId
   const result=new Promise(resolve=>{
    function receive(e){
     if(e.sessionId===sessionId&&JSON.parse(e.message).id===id){
      cdp.off('Target.receivedMessageFromTarget',receive)
      resolve(JSON.parse(e.message).result?.result?.value)
     }
    }
    cdp.on('Target.receivedMessageFromTarget',receive)
   })
   await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true}})})
   return result
  }
  await until(()=>evaluate('document.querySelector("form")?.hidden===false'),'activeTab permission')
  await evaluate('document.querySelector("input").value='+JSON.stringify(server.address().port+'.'+code)+';document.querySelector("form").requestSubmit();true')
  await until(async()=>{
   if(frameCount)return true
   if((await cdp.send('Target.getTargets')).targetInfos.some(t=>t.targetId===popup.targetId)){
    const error=await Promise.race([evaluate('document.querySelector("#error").textContent'),delay(200)])
    if(error)throw Error(error)
   }
   return false
  },'first JPEG frame')
  assert.deepEqual(JSON.parse(await action({action:'record',mode:'start'})).steps,[])
  await tab.fill('#message','private test input')
  await tab.click('#apply')
  const recorded=JSON.parse(await action({action:'record',mode:'stop'}))
  assert.deepEqual(recorded.steps,['fill #message | {{input1}}','click #apply'])
  const other=await ctx.newPage()
  await other.goto(origin+'/other')
  await other.bringToFront()
  assert.equal(await action({action:'fill',selector:'#message',value:'Echo replay'}),'ok')
  assert.equal(await action({action:'click',selector:'#apply'}),'ok')
  assert.equal(await tab.textContent('#result'),'Echo replay')
  assert.equal(await other.inputValue('#message'),'')
  assert.equal(await worker.evaluate(async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0]?.id),await worker.evaluate(async()=> (await chrome.tabs.query({url:'http://127.0.0.1/*'})).find(t=>t.url.endsWith('/other'))?.id))
  assert.equal(await other.evaluate(()=>document.visibilityState),'visible')
  await tab.reload()
  await until(()=>ended,'same URL reload disconnect')
  console.log('Chrome tab stream, recorded placeholders, background replay, second tab and reload passed')
 }finally{await ctx.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close())
