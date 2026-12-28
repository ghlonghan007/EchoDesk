const token=location.hash.slice(1),mode=new URLSearchParams(location.search).get('mode')
history.replaceState(null,'',location.pathname)
const el=id=>document.getElementById(id)
const desktop=mode==='window', surface=desktop?'window':'browser'
if(desktop){
  document.title='Echo · 选择应用窗口'
  document.querySelector('header span').textContent='应用窗口画中画'
}
const promptText=desktop?'在「窗口」中选中已打开的 Excel、WPS 或其他应用窗口。请勿选择 Echo 自身。确认后，小窗会显示该窗口的画面。':mode==='sample'?'在 Chrome 标签页列表中选择「销售明细 · 华东 ERP」体验自动化，也可以选择已有的标签页。':
  mode==='new'?'目标网页已在同一窗口打开。请在 Chrome 的标签页列表中选中它，也可以选择其他已打开的标签页。':el('prompt').textContent
el('prompt').textContent=promptText
let active=null,closed=false,picking=false,serial=Promise.resolve()

// Serialize uploads and stop notifications, so the last frame cannot reappear
// after a user stops sharing or changes sources.
function send(event,body=null,sample=false){
  const request=async()=>{
    const response=await fetch('/cast',{method:'POST',body,cache:'no-store',
      headers:{'X-Echo-Cast':token,'X-Echo-Event':event,'X-Echo-Sample':sample?'1':'0'},
      signal:AbortSignal.timeout(4000)})
    if(!response.ok)throw Error('disconnected')
    return response.json()
  }
  serial=serial.then(request,request)
  return serial
}
function render(){
  el('pick').disabled=closed||picking
  el('pick').hidden=closed
  el('stop').hidden=!active
  el('pick').textContent=desktop?(active?'更换窗口':'选择应用窗口'):active?'更换标签页':'选择 Chrome 标签页'
  el('status').textContent=closed?'连接已断开':active?'投屏中':'已连接本机 Echo'
  el('heading').textContent=closed?'本次投屏已结束':active?'正在投到 Echo':desktop?'把应用窗口投到 Echo':'把标签页投到 Echo'
  el('prompt').textContent=closed?'可以关闭此页。需要再次投屏时，请从 Echo 的画中画中重新打开。':
    active&&desktop?'仅显示选定窗口。窗口内切换文件后，新的内容也会显示。':active?'切换到其他标签页不影响投屏。选中的标签页跳转后，新内容仍会显示在画中画中。':promptText
  el('note').hidden=closed
}
function release(){
  if(!active)return
  const {track,video,channel}=active
  active=null
  channel?.close()
  track.stop()
  video.srcObject=null
}
function disconnect(){
  closed=true
  release()
  render()
}
async function stop(){
  release()
  render()
  try{await send('stop')}catch{disconnect()}
}
function demoHandle(track){
  if(desktop)return null
  const tag=track.getCaptureHandle?.()
  return tag?.origin===location.origin && tag.handle ? tag.handle : null
}
async function pump(stream){
  const {track,video,handle}=stream
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false})
  await video.play()
  while(active===stream){
    if(track.readyState!=='live'||demoHandle(track)!==handle){await stop();return}
    if(video.videoWidth&&video.videoHeight&&!track.muted){
      const scale=Math.min(1,1280/video.videoWidth,900/video.videoHeight)
      canvas.width=Math.max(1,Math.round(video.videoWidth*scale))
      canvas.height=Math.max(1,Math.round(video.videoHeight*scale))
      ctx.drawImage(video,0,0,canvas.width,canvas.height)
      const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.82))
      if(active!==stream)return
      if(!jpeg)throw Error('frame')
      const step=await send('frame',jpeg,!!handle)
      if(active===stream&&handle&&step.args&&demoHandle(track)===handle)stream.channel.postMessage(step)
    }
    await new Promise(resolve=>setTimeout(resolve,160))
  }
}
el('pick').onclick=async()=>{
  if(closed||picking)return
  picking=true
  el('error').textContent=''
  render()
  let track
  try{
    const media=await navigator.mediaDevices.getDisplayMedia({
      video:{displaySurface:surface,width:{ideal:1280},frameRate:{ideal:8}},
      audio:false,monitorTypeSurfaces:'exclude',selfBrowserSurface:'exclude',surfaceSwitching:'exclude'
    })
    track=media.getVideoTracks()[0]
    if(track.getSettings().displaySurface!==surface){
      track.stop()
      el('error').textContent=desktop?'请选择单个应用窗口。屏幕和标签页不会被传输。':'请选择 Chrome 标签页。窗口和整个屏幕不会被传输。'
      return
    }
    if(active)await stop()
    if(closed){track.stop();return}
    const video=document.createElement('video')
    video.muted=true
    video.playsInline=true
    video.srcObject=media
    const handle=demoHandle(track)
    const channel=handle?new BroadcastChannel('echo-'+handle):null
    const stream={track,video,channel,handle}
    active=stream
    if(channel)channel.onmessage=({data})=>{
      if(active===stream)send('reply',JSON.stringify(data)).catch(disconnect)
    }
    track.onended=()=>{if(active===stream)stop()}
    track.oncapturehandlechange=()=>{if(active===stream&&demoHandle(track)!==handle)stop()}
    pump(stream).catch(()=>{if(active===stream)disconnect()})
  }catch(e){
    track?.stop()
    el('error').textContent=e.name==='NotAllowedError'?'未选择或未授权投屏。可随时重试。':'无法开始投屏，请在 Chrome 中重新选择来源。'
  }finally{picking=false;render()}
}
el('stop').onclick=stop
window.addEventListener('pagehide',()=>{
  if(closed)return
  disconnect()
  fetch('/cast',{method:'POST',keepalive:true,headers:{'X-Echo-Cast':token,'X-Echo-Event':'end'}}).catch(()=>{})
})
async function check(){
  if(closed)return
  try{
    await send('ping')
    render()
    setTimeout(check,1500)
  }catch{disconnect()}
}
if(token)check()
else disconnect()
