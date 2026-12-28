// Exercise chooser and PiP state without macOS screen-recording privileges.
const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs')
const read=name=>fs.readFileSync(__dirname+'/../ui/'+name,'utf8')
const html=read('execution.html')
const controls=new Map(),calls=[]
function control(){
 return {style:{},classList:{toggle(){}},children:[],setAttribute(k,v){this[k]=v},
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
  if(name==='browser_location')return null
  if(name==='native_frame')return new Uint8Array([1])
  assert.equal(name,'native_window')
  switch(args.op){
   case 'list':return {items:[{id:42,app:'WPS',title:'订单'},{id:43,app:'WPS',title:'日报'}]}
   case 'thumbnail':return {image:'test'}
   case 'select':assert.equal(args.key,42);return {selected:true}
   case 'status':return {desktop:true,live:true,name:'WPS',title:'订单',origin:'window:1'}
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
 await el('switchWindow').click()
 await el('systemPicker').click()
 assert.match(el('windowNotice').textContent,/已取消/)
 el('windowPicker').close()
 assert.equal(vm.runInContext('nativeActive',ctx),true)
 await el('endCast').click()
 assert.ok(calls.some(([,op])=>op==='stop'))
 assert.ok(!calls.some(([n])=>n.includes('chrome')))
 console.log('Native source, search, selection, cancel, read-only controls and stop passed')
})()
