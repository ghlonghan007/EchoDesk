const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('echoLive',{
 action:(op,arg)=>ipcRenderer.invoke('agent:action',op,arg),
 subscribe:cb=>ipcRenderer.on('agent:update',(_,type,data)=>cb(type,data))
})

// Runs only in the trusted local desk. The main process restricts capture
// to the active room's WebContents and keeps normal playback enabled.
let current
function closeAudio(){
 const a=current
 if(!a)return
 current=null
 clearTimeout(a.timeout)
 if(a.node){a.node.onaudioprocess=null;a.node.disconnect()}
 a.input?.disconnect()
 for(const track of a.stream?.getTracks()||[])track.stop()
 a.ctx?.close().catch(()=>{})
}
async function listen(id){
 closeAudio()
 if(!id)return
 const a=current={id}
 function fallback(reason){
  if(current!==a)return
  closeAudio()
  ipcRenderer.send('agent:audio',id,'fallback',reason)
 }
 a.timeout=setTimeout(()=>fallback('startup'),5000)
 try{
  const stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:true})
  if(current!==a){for(const track of stream.getTracks())track.stop();return}
  a.stream=stream
  for(const track of stream.getVideoTracks())track.stop()
  const audio=stream.getAudioTracks()[0]
  if(!audio||audio.readyState!=='live')return fallback('missing')
  audio.onended=()=>fallback('ended')
  const ctx=a.ctx=new AudioContext({sampleRate:16000})
  a.input=ctx.createMediaStreamSource(new MediaStream([audio]))
  const node=a.node=ctx.createScriptProcessor(4096,1,1)
  node.onaudioprocess=e=>{
   if(current!==a)return
   clearTimeout(a.timeout)
   a.timeout=setTimeout(()=>fallback('stalled'),4000)
   const floats=e.inputBuffer.getChannelData(0),pcm=new Int16Array(floats.length)
   for(let i=0;i<floats.length;i++)pcm[i]=Math.max(-32768,Math.min(32767,Math.round(floats[i]*32768)))
   ipcRenderer.send('agent:audio',id,'pcm',pcm.buffer)
  }
  a.input.connect(node);node.connect(ctx.destination)
  await ctx.resume()
 }catch(err){fallback(err.name)}
}
ipcRenderer.on('agent:listen',(_,id)=>listen(id))
window.addEventListener('pagehide',closeAudio)
