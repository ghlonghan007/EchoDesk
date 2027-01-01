// Click through a real window.open/target=_blank path in a disposable Chrome profile.
// Only the local fixtures respond to page requests.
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
  const watch=page=>page.on('domcontentloaded',()=>{
   if(page.url().startsWith('https://live.douyin.com/'))
    process.stdout.write(JSON.stringify(['loaded',new URL(page.url()).pathname.slice(1)])+'\n')
  })
  watch(ctx.pages()[0])
  ctx.on('page',watch)
  // The worker registers its navigation restrictions after this fixture.
  const register=ctx.route.bind(ctx)
  ctx.route=async(pattern,handler)=>register(pattern,async r=>{
   const req=r.request()
   if(!req.isNavigationRequest())return r.abort()
   if(new URL(req.url()).hostname!=='live.douyin.com')return handler(r)
   const body=new URL(req.url()).pathname==='/'?`
    <a target="_blank" href="/111222?from=card" style="position:fixed;inset:10% 10% 60%">直播卡片</a>
    <button style="position:fixed;inset:60% 10% 10%" onclick="const w=window.open('about:blank');setTimeout(()=>w.location.href='https://live.douyin.com/333444',180)">延迟打开</button>
   `:'<div>直播间</div>'
   // Static pages must appear without an animation to generate additional frames.
   return r.fulfill({contentType:'text/html;charset=utf-8',body})
  })
  return ctx
 }
 process.argv.splice(2,1)
 require(path.join(source,'browser.cjs'))
}else{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'echo-navigation-'))
 const child=spawn(process.execPath,[__filename,'--fixture',dir],{stdio:['pipe','pipe','inherit']})
 const cmd=(op,arg)=>child.stdin.write(JSON.stringify({op,arg})+'\n')
 let current,loaded,step=0,hasFrame=false
 const seen=[],documents=[]
 const timer=setTimeout(()=>{console.error('Timeout at',seen);child.stdin.end();process.exitCode=1},12500)
 createInterface({input:child.stdout}).on('line',line=>{
  const [kind,data]=JSON.parse(line)
  if(kind==='error')console.error(data)
  if(kind==='location')current=data.room
  if(kind==='loaded'){documents.push(data);loaded=data;hasFrame=false}
  if(kind==='frame')hasFrame=true
  if(!hasFrame||loaded!==current||current!==['','111222','','333444'][step])return
  hasFrame=false
  loaded=undefined
  seen.push(current)
  switch(step++){
   case 0:cmd('click',{x:.5,y:.25});break
   case 1:cmd('back');break
   case 2:cmd('click',{x:.5,y:.75});break
   case 3:child.stdin.end();break
  }
 })
 child.on('close',code=>{
  clearTimeout(timer)
  fs.rmSync(dir,{recursive:true,force:true})
  assert.equal(code,0)
  assert.deepEqual(seen,['','111222','','333444'])
  assert.deepEqual(documents,seen,'each room should be loaded only once')
  console.log('PASS · room link in new tab, back to lobby, delayed popup')
 })
}
