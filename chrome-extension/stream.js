let current=null
const step=(s,args)=>chrome.runtime.sendMessage({to:'worker',op:'step',target:s.target,args})
async function post(s,event,body){
  const response=await fetch('http://127.0.0.1:'+s.port+'/cast',{
    method:'POST',body,credentials:'omit',redirect:'error',cache:'no-store',
    headers:{'X-Echo-Event':event,'X-Echo-Cast':s.token},signal:AbortSignal.timeout(3500)
  })
  if(!response.ok)throw Error('连接失效，请在 Echo 重新生成配对码')
  return response.json()
}
function end(s){
  if(current!==s)return
  current=null
  s.media?.getTracks().forEach(t=>t.stop())
  if(s.video)s.video.srcObject=null
  step(s,{action:'release'}).catch(()=>{})
  if(s.paired)post(s,'end').catch(()=>{})
}
async function pump(s){
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{alpha:false})
  const {video}=s
  while(current===s){
    const track=s.media.getVideoTracks()[0]
    if(track.readyState!=='live'||track.muted||!video.videoWidth)throw Error('画面已断开')
    const scale=Math.min(1,1280/video.videoWidth,900/video.videoHeight)
    canvas.width=Math.max(1,Math.round(video.videoWidth*scale))
    canvas.height=Math.max(1,Math.round(video.videoHeight*scale))
    ctx.drawImage(video,0,0,canvas.width,canvas.height)
    const frame=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.8))
    // Capture survives navigation. Validate after drawing, before releasing any pixels.
    if(!frame||await step(s,null)!=='ok'||current!==s)return
    const {id,args}=await post(s,'frame',frame)
    if(args&&current===s){
      const result=await step(s,args)
      if(current!==s||result==='moved'||typeof result!=='string')return
      await post(s,'reply',JSON.stringify({id,result}))
    }
    await new Promise(resolve=>setTimeout(resolve,160))
  }
}
async function start(s){
  if(current)throw Error('已有连接')
  current=s
  try{
    const {secret}=await post(s,'pair',s.site)
    if(!secret)throw Error('配对失败')
    s.token=secret
    s.paired=true
    if(current!==s)throw Error('已取消')
    const media=await navigator.mediaDevices.getUserMedia({audio:false,video:{mandatory:{
      chromeMediaSource:'tab',chromeMediaSourceId:s.streamId,maxFrameRate:8
    }}})
    if(current!==s){media.getTracks().forEach(t=>t.stop());throw Error('已取消')}
    s.media=media
    media.getVideoTracks()[0].onended=()=>end(s)
    s.video=document.createElement('video')
    s.video.muted=true
    s.video.srcObject=media
    await s.video.play()
    if(current!==s||await step(s,null)!=='ok')throw Error('页面已切换')
    pump(s).catch(()=>{}).finally(()=>end(s))
    return {ok:true}
  }catch(e){end(s);throw e}
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg.to!=='stream'||sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL('worker.js'))return
  if(msg.op==='start'){
    start(msg).then(reply,e=>reply({error:e.message}))
    return true
  }
  if(msg.op==='stop'&&current)end(current)
  reply({site:current?.site})
})
