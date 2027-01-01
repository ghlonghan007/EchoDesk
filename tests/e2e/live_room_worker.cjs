// Exercise the actual isolated browser bridge with a local, deterministic chat page.
// All page requests are intercepted. No account, audio device or live post is used.
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const os=require('node:os')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const source=path.resolve(__dirname,'../../live/workspace')
if(process.argv[2]==='--fixture'){
 const {chromium}=require(path.join(source,'node_modules/playwright-core'))
 const launch=chromium.launchPersistentContext.bind(chromium)
 chromium.launchPersistentContext=async(...args)=>{
  const ctx=await launch(...args)
  await ctx.pages()[0].route('**/*',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:`
   <style>body{background:#aaa}.webcast-chatroom___list{height:350px}</style>
   <div class="webcast-chatroom___list"><div data-index="1">甲：几天发货？</div></div>
   <button style="position:fixed;inset:40% 40%" onclick="document.querySelector('.webcast-chatroom___list').insertAdjacentHTML('beforeend','<div data-index=2>乙：包装破损了</div>')">追加</button>`}))
  return ctx
 }
 process.argv.splice(2,1)
 require(path.join(source,'browser.cjs'))
}else{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'echo-live-'))
 const p=spawn(process.execPath,[__filename,'--fixture',dir],{stdio:['pipe','pipe','inherit']})
 const cmd=(op,arg)=>p.stdin.write(JSON.stringify({op,arg})+'\n')
 let entered=false,started=false,stopped=false,frames=0,rows=[]
 const timer=setTimeout(()=>{p.stdin.end();process.exitCode=1;console.error('Timeout',rows)},21000)
 createInterface({input:p.stdout}).on('line',line=>{
  const [kind,data]=JSON.parse(line)
  if(kind!=='frame')console.log(kind,data)
  if(kind==='location'&&!entered){entered=true;setTimeout(()=>cmd('navigate','https://live.douyin.com/1234567'),500)}
  if(kind==='location'&&data.room&&!started){started=true;setTimeout(()=>cmd('start'),300)}
  if(kind==='frame')frames++
  if(kind==='messages'){
   rows.push(...data)
   if(rows.length===1)cmd('click',{x:.5,y:.5})
   else cmd('stop')
  }
  if(kind==='stopped'){stopped=true;p.stdin.end()}
  if(kind==='error')console.error(data)
 })
 p.on('close',code=>{
  clearTimeout(timer)
  fs.rmSync(dir,{recursive:true,force:true})
  assert.equal(code,0)
  assert(stopped&&frames>0)
  assert.deepEqual(rows,['几天发货？','包装破损了'])
  console.log('PASS · isolated page, preview, first chat, click, live update, stop')
 })
}
