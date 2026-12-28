const vm = require('node:vm')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const source = fs.readFileSync(__dirname+'/../web/cast.js','utf8')

async function verify(mode, selected, allowed) {
 const nodes={},events=[]
 let stopped=false,opts
 const track={readyState:'live',stop(){stopped=true},getSettings:()=>({displaySurface:selected})}
 const ctx=vm.createContext({
  location:{origin:'http://localhost',hash:'#mock',pathname:'/',search:'?mode='+mode},history:{replaceState(){}},
  URLSearchParams,AbortSignal,
  window:{addEventListener(){}},setTimeout(){},
  document:{
   querySelector:()=>({}),getElementById:id=>nodes[id]??={},
   createElement:kind=>kind==='video'?{videoWidth:600,videoHeight:400,async play(){}}:
    {getContext:()=>({drawImage(){}}),toBlob:cb=>cb('mock')}
  },
  navigator:{mediaDevices:{getDisplayMedia:async options=>{
   opts=options
   return {getVideoTracks:()=>[track]}
  }}},
  fetch:async (_,r)=>{events.push(r.headers);return {ok:true,json:async()=>({})}}
 })
 vm.runInContext(source,ctx)
 await nodes.pick.onclick()
 await new Promise(setImmediate)
 assert.equal(opts.video.displaySurface,mode==='window'?'window':'browser')
 assert.equal(opts.audio,false)
 assert.equal(opts.monitorTypeSurfaces,'exclude')
 const frames=events.filter(h=>h['X-Echo-Event']==='frame')
 assert.equal(frames.length,allowed?1:0)
 assert.equal(stopped,!allowed)
 if(allowed){
  assert.equal(frames[0]['X-Echo-Sample'],'0')
  await nodes.stop.onclick()
  assert.equal(stopped,true)
 }
}
;(async()=>{
 await verify('window','window',true)
 await verify('window','monitor',false)
 await verify('window','browser',false)
 await verify('tabs','window',false)
 await verify('tabs','browser',true)
 console.log('Window/tab isolation and frame delivery passed')
})()
