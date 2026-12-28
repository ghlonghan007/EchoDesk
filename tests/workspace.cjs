const assert=require('node:assert/strict'),fs=require('fs')
const read=file=>fs.readFileSync(require('node:path').join(__dirname,'../ui',file),'utf8')
const src=read('client.js')+'\n'+read('workspace.js')
const el={classList:{add(){},remove(){}},focus(){},remove(){},scrollIntoView(){},style:{},showModal(){this.open=true},close(){this.open=false},innerHTML:'',scrollTop:0}
const document={querySelector:()=>el,addEventListener(){}}
const samplesTest=require('../src/examples.json')
let launches=[]
let innerWidth=1240, switched=false,attempt=1,executionId=undefined
const setTimeout=f=>f,clearTimeout=()=>{},setInterval=()=>{}
const board={online:true,revision:1,logs:[],tasks:samplesTest.map((s,k)=>({id:1001+k,k,p:s[1],s:k===3?4:3,time:Date.now(),approved:k===3,stop:false,rejected:false,attempt}))}
const window={addEventListener(){},__TAURI__:{core:{invoke:async(n,p)=>{
 if(n==='bootstrap')return {admin:switched,samples:samplesTest}
 if(n==='snapshot')return {board,focus:switched?1001:null}
 if(n==='open_chrome'||n==='open_browser_window'){launches.push([n,p]);return}
 if(n==='open_execution_window'){executionId=p.id;return}
 if(n==='switch_window'){assert.equal(p.id,1001);switched=p.admin;return}
 if(n==='change'){assert.deepEqual(p.request,{action:'review',id:1001,attempt:1,approve:true});board.revision++;board.tasks[0].approved=true;return board}
 throw new Error(n)
}}}}
eval(src.slice(0,src.lastIndexOf('init().catch')).replace('catch(e){notify(String(e))}', 'catch(e){throw e}')+`
;(async()=>{
await init()
assert.ok(el.innerHTML.includes('前往审批'))
assert.ok(el.innerHTML.includes('Agent 广场'))
await act('browser')
assert.ok(el.innerHTML.includes('选择已有标签页'))
el.value='https://example.org/report'
await act('openBrowser')
await act('openBrowser:tabs')
await act('openBrowser:echo')
assert.deepEqual(launches,[
 ['open_chrome',{url:'https://example.org/report',existing:false}],
 ['open_chrome',{url:'',existing:true}],
 ['open_browser_window',{url:'https://example.org/report'}]
])
el.value=''
await act('panel:3');assert.ok(el.innerHTML.includes('重播任务'))
await act('panel:1');assert.ok(el.innerHTML.includes('运行环境'))
await act('panel:2');assert.ok(el.innerHTML.includes('个文件'))
await act('panel:0')
await act('doc:1001');assert.ok(el.innerHTML.includes('下周计划'))
await act('closeTab:doc1001');assert.equal(active,'1001')
await act('new');assert.equal(cur,null)
await act('execution');assert.equal(executionId,null)
await act('tab:plaza');assert.ok(el.innerHTML.includes('项目组'))
await act('tab:agents');assert.ok(el.innerHTML.includes('工作区中的演示 Agent'))
await act('tab:records');assert.ok(el.innerHTML.includes('执行记录'))
await act('new')
await act('fill:3');assert.ok(draft.includes('销售'))
await act('open:1001');assert.equal(cur,1001)
await act('execution');assert.equal(executionId,1001)
await act('tab:new');assert.ok(draft.includes('销售'))
await act('back');assert.equal(cur,1001)
await act('review:1001')
assert.ok(switched)
await init()
assert.ok(admin&&modal.open)
await act('approve:1001')
assert.ok(!modal.open&&current().approved&&!wait(current()))
console.log('UI contract verified')
})()`)
