// Exercise chooser and PiP state without macOS screen-recording privileges.
const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs')
const read=name=>fs.readFileSync(__dirname+'/../ui/'+name,'utf8')
const html=read('execution.html')
const controls=new Map(),calls=[],actions=[],grants=[]
let nextCommand=null,origin='window:1'
const items=[{id:'plus',label:'放大',action:'click'},{id:'search',label:'查找',action:'fill'}]
function control(){
 return {focus(){},style:{},classList:{toggle(){}},children:[],setAttribute(k,v){this[k]=v},
  removeAttribute(){},addEventListener(){},replaceChildren(...c){this.children=c},
  append(...items){this.children.push(...items)},showModal(){this.open=true},
  close(){if(this.open){this.open=false;this.onclose?.()}},click(){return this.onclick()}}
}
for(const [,id] of html.matchAll(/ id="([^"]+)"/g))controls.set(id,control())
const el=id=>controls.get(id)
const ctx=vm.createContext({
 document:{body:{dataset:{}},getElementById:el,querySelectorAll:()=>[],querySelector:()=>null,createElement:control},
 URLSearchParams,URL,Blob,location:{search:'?windows=true'},setInterval(){},setTimeout(){},
 window:{__TAURI__:{core:{invoke:async (name,args={})=>{
  calls.push([name,args.op,args.key])
  if(name==='native_control'){
   actions.push(args)
   if(args.action==='inspect')return {controls:items}
   return {ok:true}
  }
  if(name==='agent_access'){grants.push(args);return {}}
  if(name==='agent_sync'){const command=nextCommand;nextCommand=null;return command}
  if(name==='browser_location')return null
  if(name==='native_frame')return new Uint8Array([1])
  assert.equal(name,'native_window')
  switch(args.op){
   case 'list':return {items:[{id:42,app:'WPS',title:'订单'},{id:43,app:'WPS',title:'日报'}]}
   case 'thumbnail':return {image:'test'}
   case 'select':assert.equal(args.key,42);return {selected:true}
   case 'status':return {desktop:true,live:true,name:'WPS',title:'订单',origin}
   case 'pick':return {cancelled:true}
   case 'stop':case 'forget':return {}
   default:throw Error(args.op)
  }
 }}}}
})
for(const [,src] of html.matchAll(/<script src="(.*?)"><\/script>/g))vm.runInContext(read(src),ctx,{filename:src})
;(async()=>{
 await new Promise(setImmediate)
 assert.ok(el('windowPicker').open)
 assert.equal(el('windowItems').children.length,2)
 el('windowSearch').value='订单'
 el('windowSearch').oninput()
 assert.equal(el('windowItems').children.length,1)
 assert.ok(el('confirmWindow').disabled)
 el('windowItems').children[0].click()
 assert.equal(el('confirmWindow').disabled,false)
 await el('confirmWindow').click()
 await vm.runInContext('preview()',ctx)
 assert.equal(el('job').textContent,'订单')
 assert.ok(el('start').hidden&&el('grant').disabled&&el('takeover').hidden)
 assert.ok(!el('switchWindow').hidden&&!el('record').disabled)
 assert.ok(calls.some(([n])=>n==='native_frame'))
 assert.equal(actions.length,0)
 const authorize=async()=>{
  await el('controls').click()
  assert.equal(el('controlRows').children.length,0)
  assert.ok(el('controlRows').hidden&&el('controlValue').hidden&&el('runControl').hidden)
  el('selectControls').click()
  assert.equal(el('controlRows').children.length,2)
  assert.equal(el('grantControls').disabled,true)
  const row=el('controlRows').children[0]
  const box=row.children[0]
  box.checked=true
  box.onchange()
  el('grantControls').click()
  assert.ok(el('agent').open)
  assert.equal(el('agentPlan').textContent,'点击 · 放大')
  await el('authorize').click()
  assert.deepEqual(Array.from(grants.at(-1).native.controls),[items[0]])
  assert.equal(el('takeover').hidden,false)
  el('agent').close()
 }
 await el('controls').click()
 assert.ok(el('controlValue').hidden)
 el('controlChoice').value='plus'
 el('controlChoice').onchange()
 assert.ok(el('controlValue').hidden&&!el('runControl').hidden)
 assert.equal(actions.at(-1).action,'inspect')
 el('controlChoice').value='search'
 el('controlChoice').onchange()
 assert.ok(!el('controlValue').hidden&&el('runControl').disabled)
 el('controlValue').value='订单'
 el('controlValue').oninput()
 await el('runControl').click()
 assert.ok(el('controlValue').hidden&&!el('controlValue').value)
 assert.equal(actions.at(-1).value,'订单')
 assert.equal(grants.length,0)
 el('controlPanel').close()
 assert.equal(actions.at(-1).action,'release')
 await authorize()
 nextCommand={name:'echo_click',id:'plus',origin}
 await vm.runInContext('agentSync()',ctx)
 assert.equal(actions.at(-1).id,'plus')
 assert.equal(vm.runInContext('progress.phase',ctx),'completed')
 await el('takeover').click()
 assert.equal(grants.at(-1).program,null)
 assert.equal(actions.at(-1).action,'release')
 assert.equal(el('takeover').hidden,true)
 assert.ok(!calls.some(([n])=>n==='focus_browser'))
 await authorize()
 nextCommand={name:'echo_fill',id:'search',value:'unapproved',origin}
 await vm.runInContext('agentSync()',ctx)
 assert.equal(actions.at(-1).action,'release')
 assert.ok(!actions.some(a=>a.value==='unapproved'))
 await authorize()
 origin='window:2'
 await vm.runInContext('preview()',ctx)
 assert.equal(actions.at(-1).action,'release')
 assert.equal(actions.at(-1).origin,'window:1')
 assert.ok(el('takeover').hidden)
 await el('switchWindow').click()
 await el('systemPicker').click()
 assert.match(el('windowNotice').textContent,/已取消/)
 el('windowPicker').close()
 assert.equal(vm.runInContext('nativeActive',ctx),true)
 await el('endCast').click()
 assert.ok(calls.some(([,op])=>op==='stop'))
 assert.ok(!calls.some(([n])=>n.includes('chrome')))
 console.log('Native source, search, selection, cancel, native controls, per-control MCP, takeover, switch and stop passed')
})()
