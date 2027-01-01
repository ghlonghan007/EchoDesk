// Two sandboxed preloads with controlled streams and no access to live media.
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const path=require('node:path')
const handlers={},events=[],nodes=[]
let poll,getStream
const ipcRenderer={
 on:(channel,fn)=>{handlers[channel]=(...args)=>fn({},...args)},
 send:(channel,id,kind,data)=>{
  events.push([channel,id,kind,data])
  if(kind==='fallback')handlers['live:element'](id)
 }
}
class Track{
 constructor(kind='audio'){this.kind=kind;this.readyState='live'}
 stop(){this.readyState='ended'}
 clone(){return new Track(this.kind)}
}
class MediaStream{
 constructor(list){this.list=list}
 getTracks(){return this.list}
 getAudioTracks(){return this.list.filter(t=>t.kind==='audio')}
 getVideoTracks(){return this.list.filter(t=>t.kind==='video')}
}
class AudioContext{
 state='running'
 createMediaStreamSource(){return {connect(){},disconnect(){}}}
 createScriptProcessor(){
  const node={connect(){},disconnect(){}}
  nodes.push(node)
  return node
 }
 async resume(){}
 async close(){}
}
const block={inputBuffer:{getChannelData:()=>new Float32Array(4096).fill(.125)}}
let attempts=0
const late=new MediaStream([])
const player={isConnected:true,volume:1,readyState:4,captureStream(){attempts++;return late}}
for(const script of ['bridge','room']){
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../live/embedded/'+script+'.cjs'),'utf8'),{
  require:()=>({ipcRenderer,contextBridge:{exposeInMainWorld(){}}}),
  location:{hostname:'live.douyin.com',origin:'https://live.douyin.com',pathname:'/101'},
  window:{addEventListener(){}},document:{querySelectorAll:q=>q.includes('video')?[player]:[]},
  navigator:{mediaDevices:{getDisplayMedia:()=>getStream()}},
  setInterval:fn=>{poll=fn},clearInterval(){},setTimeout,clearTimeout,MediaStream,AudioContext
 })
}
async function test(){
 const audio=new Track(),video=new Track('video')
 getStream=()=>new MediaStream([audio,video])
 handlers['live:capture'](1,true)
 await handlers['agent:listen'](1)
 assert.equal(video.readyState,'ended')
 const stale=nodes[0].onaudioprocess
 stale(block);poll()
 assert.equal(attempts,0)
 assert.equal(events.find(e=>e[2]==='pcm')[3].byteLength,8192)
 audio.onended()
 assert.equal(events.filter(e=>e[2]==='fallback').length,1)
 assert.match(events.at(-1)[3][0],/自动重连/)
 stale(block)
 late.list.push(new Track())
 poll()
 assert.equal(attempts,1)
 nodes[1].onaudioprocess(block)
 poll()
 assert.equal(events.at(-1)[3][0],'本地转录中')
 assert.equal(events.filter(e=>e[2]==='pcm').length,2)
 const original=new Track()
 player.srcObject=new MediaStream([original])
 poll()
 assert.equal(late.list[0].readyState,'ended')
 assert.equal(nodes[1].onaudioprocess,null)
 player.muted=true;poll()
 assert.match(events.at(-1)[3][0],/静音/)
 assert.equal(nodes[2].onaudioprocess,null)
 assert.equal(original.readyState,'live')
 handlers['live:capture'](null)
 let resolve
 const delayed=new Track()
 getStream=()=>new Promise(r=>{resolve=r})
 const pending=handlers['agent:listen'](2)
 await handlers['agent:listen'](null)
 resolve(new MediaStream([delayed]))
 await pending
 assert.equal(delayed.readyState,'ended')
 assert(!events.some(e=>e[1]===2))
 console.log('PASS · ended tab, late audio, player replacement, mute, stale PCM and delayed start after stop')
}
test().catch(e=>{console.error(e);process.exitCode=1})
