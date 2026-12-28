const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const read=name=>fs.readFileSync(__dirname+'/../ui/'+name,'utf8')
const html=read('execution.html')
const nodes=new Map(),invocations=[]
for(const [,id] of html.matchAll(/ id="([^"]+)"/g)){
 assert.ok(!nodes.has(id),id)
 nodes.set(id,{classList:{toggle(){}},style:{},removeAttribute(){},addEventListener(){},
  showModal(){this.open=true},close(){this.open=false},click(){return this.onclick()}})
}
const el=id=>nodes.get(id)
const context=vm.createContext({
 document:{body:{dataset:{}},getElementById:el,querySelectorAll:()=>[]},URLSearchParams,
 location:{search:'?id=1&configure=true'},setInterval(){},setTimeout(){},
 window:{__TAURI__:{core:{invoke:async(name,args)=>{invocations.push([name,args]);return null}}}}
})
for(const [,src] of html.matchAll(/<script src="(.*?)"><\/script>/g))vm.runInContext(read(src),context,{filename:src})
;(async()=>{
 assert.equal(el('source').open,true)
 el('intent').value='both'
 el('intent').onchange()
 assert.equal(el('existing').disabled,true)
 assert.equal(el('navigate').disabled,false)
 el('url').value='https://example.test'
 el('url').oninput()
 assert.equal(el('navigate').disabled,true)
 await el('native').click()
 assert.equal(invocations.at(-1)[0],'open_browser_window')
 assert.equal(el('source').open,false)
 el('changePage').click()
 assert.equal(el('source').open,true)
 assert.equal(el('existing').disabled,false)
 await el('existing').click()
 assert.equal(invocations.at(-1)[1].existing,true)
 vm.runInContext("page={chrome:true,live:true,origin:'chrome://local/1'};lastFrame='blob:1';buttons()",context)
 assert.equal(el('grant').disabled,true)
 el('record').click()
 assert.ok(el('both').disabled&&el('stepsOnly').disabled&&!el('videoOnly').disabled)
 vm.runInContext("page={sample:true,origin:'http://127.0.0.1',path:'/sales'};buttons()",context)
 assert.equal(el('grant').disabled,false)
 el('record').click()
 assert.equal(el('both').disabled,false)
 assert.throws(()=>vm.runInContext("loadProgram({scope:'https://other.test',steps:'click #buy'})",context))
 console.log('Startup, source choice, recording controls and scope checks passed')
})()

assert.equal(vm.runInContext("decimal('00123')||decimal('=SUM(A1:A2)')||decimal('1234567890123456')",context),false)
assert.equal(vm.runInContext("decimal('48')&&decimal('-2.35')&&validCell('Z500')&&!validCell('B501')",context),true)
assert.equal(vm.runInContext("rangeBounds('B5:AB11').join(',')",context),'2,5,28,11')
assert.throws(()=>vm.runInContext("checkSheetStep({action:'click',selector:'#exportBook'})",context))
