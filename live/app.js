'use strict'
const byId=Object.fromEntries([...document.querySelectorAll('[id]')].map(e=>[e.id,e]))
const $=key=>byId[key]
const key=location.hash.slice(1)||sessionStorage.getItem('echo.key')
if(key)sessionStorage.setItem('echo.key',key)
history.replaceState(null,'','/')
const stage=$('stage'),video=$('video'),desk=$('desk')
let active=null, pending=false, pin=null, historyRows=[], questions=[], focused=null, total=0, partial=null
const clock=ms=>[Math.floor(ms/60000),Math.floor(ms/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')
const elapsed=()=>active?clock(performance.now()-active.t):'00:00'
const wait=ms=>new Promise(r=>setTimeout(r,ms))
function note(text=''){$('notice').textContent=text;$('notice').hidden=!text}
for(let i=0;i<35;i++){
  const line=document.createElement('i')
  line.style.height=(4+36*Math.abs(Math.sin(i*.58))*Math.sin(i/35*Math.PI))+'px'
  line.style.opacity=.3+.7*Math.sin(i/35*Math.PI)
  document.querySelector('.waves').append(line)
}
async function api(endpoint,body=null,s=null){
  const res=await fetch('/'+endpoint,{method:'POST',headers:{'X-Echo':key,'X-Session':s?.id||''},
    body,signal:endpoint==='ocr'?AbortSignal.any([s.scanAbort.signal,AbortSignal.timeout(9000)]):AbortSignal.timeout(4000)})
  if(!res.ok)throw Error(String(res.status))
  return res.json()
}
async function ping(){
  try{await api('ping');if(!active&&!pending)$('status').textContent='本机服务就绪'}
  catch{if(active&&!active.demo)await stop();$('status').textContent='服务已断开';note('请重新打开 Echo 直播副驾。')}
}
ping();setInterval(ping,15000)
function row(box,text,isChat=false){
  box.querySelector('.empty')?.remove()
  const follow=box.scrollHeight-box.scrollTop-box.clientHeight<40
  const node=document.createElement(isChat?'button':'p'),stamp=document.createElement('time')
  stamp.textContent=elapsed()
  node.append(stamp,text);box.append(node)
  while(box.children.length>100)box.firstChild.remove()
  if(follow)box.scrollTop=box.scrollHeight
  return node
}
function record(source,text){
  historyRows.push([elapsed(),source,text])
  if(historyRows.length>5000)historyRows.shift()
  $('save').disabled=false
}
function focusQuestion(q){
  focused?.node?.classList.remove('picked')
  focused=q
  q?.node?.classList.add('picked')
  $('topic').textContent=q?.title||'等待提问'
  $('coach').classList.toggle('urgent',q?.priority>=5)
  $('question').textContent=q?q.source+' · '+q.text:'优先显示需要主播跟进的问题'
  $('suggestion').textContent=q?.hint||'本地规则辅助提词，价格、时效及赠品请核实后再答。'
  $('resolve').disabled=!q
}
function addChat(text,source='弹幕'){
  if(!text)return
  const node=row($('chat'),text,true)
  const q={text,source,node,...matchTopic(text)}
  record(source,text);$('count').textContent=String(++total)
  node.onclick=()=>focusQuestion(q)
  if(q.priority){
    questions.push(q)
    if(questions.length>100)questions.shift()
    if(!focused||q.priority>focused.priority)focusQuestion(q)
  }
}
$('resolve').onclick=()=>{
  if(!focused)return
  questions=questions.filter(q=>q!==focused)
  focusQuestion(questions.sort((a,b)=>b.priority-a.priority)[0])
}
function speech(text,final){
  partial?.remove();partial=null
  if(!text)return
  const n=row($('speech'),text)
  if(!final){partial=n;n.id='partial';return}
  record('转录',text)
  const risk=matchTopic(text)
  if(risk.title==='话术风险'&&(focused?.priority??0)<5){
    focusQuestion({...risk,source:'转录提醒 · 请核对原话',text})
  }
}
function clearSession(){
  historyRows=[];questions=[];total=0;partial=null
  $('chat').replaceChildren();$('speech').replaceChildren()
  $('count').textContent='0';$('timer').textContent='00:00';$('save').disabled=true
  focusQuestion(null);note()
}
function render(){
  const live=active&&!active.demo
  $('set').hidden=!active?.demo
  $('welcome').hidden=!!active;$('badge').hidden=!active?.demo
  video.hidden=!live;$('stop').hidden=!active;$('pick').hidden=!!active
  $('crop').disabled=!live;$('pick').disabled=$('demo').disabled=pending
  $('dot').classList.toggle('on',!!active)
  $('status').textContent=active?.demo?'样例演练':live?'采集中':pending?'连接中…':'本机服务就绪'
  if(!live){$('box').hidden=true;stage.classList.remove('selecting');$('crop').textContent='框选弹幕'}
}
setInterval(()=>{if(active)$('timer').textContent=elapsed()},500)
$('manual').onsubmit=e=>{
  e.preventDefault()
  const text=$('message').value.trim()
  if(text)addChat(text.replace(/\d{7,}/g,'[已隐藏]'),'手动')
  $('message').value=''
}
$('save').onclick=()=>{
  const url=URL.createObjectURL(new Blob([historyRows.map(r=>r.join('　')).join('\n')],{type:'text/plain'}))
  const a=document.createElement('a');a.href=url;a.download='Echo-直播记录-'+Date.now()+'.txt';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),5000)
}
function audioNote(text=''){
  if($('soundNote').textContent===text)return
  $('soundNote').textContent=text
  $('soundNote').hidden=!text
}
async function audio(s){
  if(!s.media.getAudioTracks().length){$('voice').textContent='未共享音频';audioNote('没有共享音频。请停止后重选直播页，勾选「同时分享标签页音频」。');return}
  const ctx=s.ctx=new AudioContext({sampleRate:16000})
  await ctx.resume()
  await ctx.audioWorklet.addModule('/pcm.js')
  if(s!==active||s.closing)return
  const source=s.source=ctx.createMediaStreamSource(s.media)
  const sink=s.sink=new AudioWorkletNode(ctx,'mono-pcm',{channelCount:1,channelCountMode:'explicit'})
  source.connect(sink).connect(ctx.destination)
  $('voice').textContent='正在听'
  s.media.getAudioTracks()[0].onended=()=>{if(active===s){$('voice').textContent='音频已停止';audioNote('标签页声音已停止，请重新选择直播页。')}}
  s.n=0
  sink.port.onmessage=({data})=>{
    if(!data){s.flushed?.();return}
    if(s!==active)return
    let peak=0
    for(const x of new Int16Array(data))peak=Math.max(peak,Math.abs(x))
    $('level').value=Math.min(1,peak/9000)
    if(peak>70)s.lastSound=performance.now()
    if(s.n>9){$('voice').textContent='处理延迟 · 已跳帧';return}
    s.n++
    s.queue=s.queue.then(async()=>{
      try{
        const r=await api('pcm',data,s)
        if(active===s){
          const silent=performance.now()-s.lastSound>4000
          if(s.media.getAudioTracks()[0]?.readyState==='live'){
            $('voice').textContent=silent?'暂无声音':'正在听'
            audioNote(silent?'未检测到声音，请确认抖音正在播放，并点击播放器里的「打开声音」。':'')
          }
          speech(r.text,r.final)
        }
      }catch{if(active===s)$('voice').textContent='转录连接异常'}
      finally{s.n--}
    })
  }
}
async function stop(){
  const s=active
  if(!s||s.closing)return
  pending=s.closing=true;$('stop').disabled=true
  s.scanAbort?.abort()
  s.media?.getTracks().forEach(t=>t.stop())
  s.source?.disconnect()
  if(s.sink){
    await Promise.race([new Promise(done=>{s.flushed=done;s.sink.port.postMessage('flush')}),wait(300)])
    s.sink.disconnect()
  }
  s.ctx?.close().catch(()=>{})
  video.srcObject=null
  if(s.id){
    await Promise.race([s.queue,wait(1200)])
    try{const r=await api('end',null,s);speech(r.text,true)}catch{note('已停止，最后一句可能未识别完整。')}
  }
  active=null;pending=false;audioNote();$('stop').disabled=false
  $('voice').textContent='已停止';$('ocr').textContent='已停止';$('level').value=0
  render()
}
$('stop').onclick=stop
window.addEventListener('pagehide',()=>active?.media?.getTracks().forEach(t=>t.stop()))
$('pick').onclick=async()=>{
  if(active||pending)return
  pending=true;note();render()
  let media
  try{
    media=await navigator.mediaDevices.getDisplayMedia({video:{displaySurface:'browser',frameRate:{ideal:15},width:{ideal:1920}},
      audio:true,selfBrowserSurface:'exclude',surfaceSwitching:'exclude',monitorTypeSurfaces:'exclude',systemAudio:'exclude'})
    const track=media.getVideoTracks()[0]
    if(track.getSettings().displaySurface!=='browser')throw Error('tab')
    video.srcObject=media
    await video.play()
    const {session}=await api('start')
    if(track.readyState!=='live')throw Error('ended')
    clearSession()
    const s=active={media,id:session,t:performance.now(),queue:Promise.resolve(),lastSound:performance.now(),seen:new Map()}
    track.onended=()=>{if(active===s)stop()}
    render();startCrop()
    try{await audio(s)}catch{if(active===s)$('voice').textContent='无法转录，请重选含音频的标签页'}
  }catch(e){
    media?.getTracks().forEach(t=>t.stop());video.srcObject=null
    note(e.message==='tab'?'只支持 Chrome 标签页，请勿选择窗口或全屏。':
      e.name==='NotAllowedError'?'未授权分享，点击「选择直播页」重试。':'连接失败，请确认本机服务正常并使用 Chrome。')
  }finally{pending=false;render()}
}
// Map the pointer into the uncropped video, excluding letterbox margins.
function frame(){
  const ratio=Math.min(stage.clientWidth/video.videoWidth,stage.clientHeight/video.videoHeight)
  const w=ratio*video.videoWidth,h=ratio*video.videoHeight
  return {w,h,x:(stage.clientWidth-w)/2,y:(stage.clientHeight-h)/2}
}
function point(e){
  const {w,h,x,y}=frame(),r=stage.getBoundingClientRect(),clamp=n=>Math.max(0,Math.min(1,n))
  return [clamp((e.clientX-r.left-x)/w),clamp((e.clientY-r.top-y)/h)]
}
function paint(rect){
  if(!rect||!video.videoWidth)return
  const {w,h,x,y}=frame()
  Object.assign($('box').style,{left:x+w*rect.x+'px',top:y+h*rect.y+'px',width:w*rect.w+'px',height:h*rect.h+'px'})
  $('box').hidden=false
}
new ResizeObserver(()=>paint(active?.rect)).observe(stage)
function startCrop(){
  if(!active||active.demo)return
  active.scanAbort?.abort();active.scanAbort=new AbortController()
  active.rect=null;active.down=null
  stage.classList.add('selecting');$('box').hidden=true
  $('ocr').textContent='请框选评论区';$('crop').textContent='重新框选'
  note('在预览上拖框，只框住滚动的文字评论。')
}
$('crop').onclick=startCrop
stage.onpointerdown=e=>{
  if(!stage.classList.contains('selecting')||!video.videoWidth)return
  stage.setPointerCapture(e.pointerId);active.down=point(e)
}
function bounds(e){
  const [a,b]=active.down,[x,y]=point(e)
  return {x:Math.min(x,a),y:Math.min(y,b),w:Math.abs(x-a),h:Math.abs(y-b)}
}
stage.onpointermove=e=>{if(active?.down)paint(bounds(e))}
stage.onpointercancel=()=>{if(active?.down)startCrop()}
stage.onpointerup=e=>{
  if(!active?.down)return
  const r=bounds(e)
  active.down=null
  if(r.w*video.videoWidth<65||r.h*video.videoHeight<24){$('box').hidden=true;note('选区过小，请重新拖框。');return}
  stage.classList.remove('selecting');active.rect=r
  paint(r);note();scan(active,r)
}
// The capture track may renegotiate resolution when the desk enters/exits PiP.
// Keep the normalized selection and the running scanner across those changes.
video.addEventListener('resize',()=>{if(active?.rect&&video.videoWidth)paint(active.rect)})
async function scan(s,r){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false})
  let last=new Set(),emptyFrames=0
  const valid=()=>s===active&&r===s.rect&&!s.closing
  $('ocr').textContent='识别中…'
  while(valid()){
    try{
      const w=video.videoWidth,h=video.videoHeight
      const scale=Math.min(2,1550/Math.max(w*r.w,h*r.h))
      canvas.width=Math.round(w*r.w*scale);canvas.height=Math.round(h*r.h*scale)
      ctx.drawImage(video,r.x*w,r.y*h,r.w*w,r.h*h,0,0,canvas.width,canvas.height)
      const blob=await new Promise(done=>canvas.toBlob(done,'image/png'))
      if(!valid())break
      const {lines}=await api('ocr',blob,s)
      if(!valid())break
      const now=performance.now(),current=new Set()
      for(const [id,t] of s.seen)if(now-t>12000)s.seen.delete(id)
      const messages=visibleComments(lines)
      for(const text of messages){
        const id=signature(text)
        if(!last.has(id)&&!s.seen.has(id))addChat(text)
        current.add(id);s.seen.set(id,now)
      }
      last=current
      emptyFrames=messages.length?0:emptyFrames+1
      $('ocr').textContent=messages.length?'画面识别中':emptyFrames>6?'暂无评论 · 请检查选区':'等待评论'
    }catch{if(valid())$('ocr').textContent='识别失败 · 重试中'}
    await wait(740)
  }
}
$('demo').onclick=async()=>{
  if(active||pending)return
  clearSession()
  const s=active={demo:true,t:performance.now()}
  render();$('voice').textContent='样例';$('ocr').textContent='样例'
  const list=[['我们来看一下这款双瓶礼盒的包装','两瓶是各有一个手提袋吗？'],['我们先确认一下大家需要的日期','周五在成都办宴席，来得及到吗？'],['收到商品有问题可以联系店铺客服','收到漏酒了怎么办？']]
  for(const [index,[a,b]] of list.entries()){
    if(active!==s)break
    $('scene').textContent=['开箱展示','配送答疑','售后服务'][index]
    $('sceneText').textContent=a
    speech(a,true);addChat(b,'样例')
    await wait(2700)
  }
}
$('restore').onclick=()=>pin?.close()
$('float').hidden=!window.documentPictureInPicture
$('float').onclick=async()=>{
  if(pin){pin.close();return}
  try{
    pin=await window.documentPictureInPicture.requestWindow({width:620,height:800})
    const css=document.querySelector('link[rel=stylesheet]').cloneNode()
    css.href=location.origin+'/style.css';pin.document.head.append(css)
    pin.document.body.append(desk);$('docked').hidden=false;$('float').textContent='退出置顶'
    pin.addEventListener('pagehide',()=>{document.body.prepend(desk);$('docked').hidden=true;pin=null;$('float').textContent='置顶小窗'},{once:true})
  }catch{note('无法置顶，请在桌面版 Chrome 中重试。')}
}
