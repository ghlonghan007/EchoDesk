// Sandboxed, isolated preload. No bridge or Node APIs exposed to the website.
const {ipcRenderer}=typeof require==='function'?require('electron'):globalThis.echoRoomBridge
let session
function send(s,type,data){
 if(session===s&&s.path===location.origin+location.pathname)ipcRenderer.send('live:event',s.id,type,data)
}
function releaseAudio(s){
 s.node?.disconnect();s.input?.disconnect()
 if(s.node)s.node.onaudioprocess=null
 if(s.stream){s.stream.onaddtrack=null;for(const t of s.stream.getTracks())t.stop()}
 s.ctx?.close().catch(()=>{})
 s.node=s.ctx=s.input=s.video=s.stream=s.audio=null
}
function stop(){
 const s=session;session=null
 if(!s)return
 clearInterval(s.poll);clearTimeout(s.pending);clearTimeout(s.settle);s.watch?.disconnect()
 releaseAudio(s)
}
function chat(s){
 const list=s.list
 if(session!==s||!list?.isConnected||s.warming)return
 if(!s.initialized){
   if(!list.innerText.trim())return
   // First load passes through multiple temporary lists with new indices.
   // Sample once after hydration; later mutations use the normal short debounce.
   s.warming=true
   s.settle=setTimeout(()=>{s.initialized=true;s.warming=false;chat(s)},1600)
   return
 }
 // Prefer each rendered list row's index. React can recycle a node or
 // repaint an earlier row when resizing. Preserve identical text at new indices.
 const items=list.querySelectorAll('[data-index]')
 let changed=[]
 if(items.length){
   const rows=[]
   for(const item of items){
     for(const line of item.innerText.split(/\n+/).map(t=>t.trim())){
       if(!line||line.length>350||!/[：:]/.test(line))continue
       rows.push({line,key:item.dataset.index+'|'+line})
     }
   }
   if(!rows.length)return
   // Some rooms renumber the entire visible window at once. Match one
   // occurrence per old row, first reserving rows with an unchanged index.
   const previous=s.indexed||[]
   const oldKeys=new Set(previous.map(r=>r.key))
   const newKeys=new Set(rows.map(r=>r.key))
   const displaced=new Map()
   for(const {line,key} of previous){
     if(!newKeys.has(key))displaced.set(line,(displaced.get(line)||0)+1)
   }
   const moved=new Set(rows.filter(r=>!oldKeys.has(r.key)&&displaced.has(r.line)).map(r=>r.line))
   for(const {line,key} of rows){
     const known=s.seen.has(key)
     s.seen.add(key)
     if(s.seen.size>2048)s.seen.delete(s.seen.values().next().value)
     if(oldKeys.has(key))continue
     if(moved.size>=2&&displaced.get(line)>0){
       displaced.set(line,displaced.get(line)-1)
       continue
     }
     if(!known)changed.push(line)
   }
   s.indexed=rows
 }else{
   const rows=list.innerText.split(/\n+/).map(r=>r.trim()).filter(r=>r.length&&r.length<=350).slice(-120)
   if(!rows.length||s.seen.size)return
   let overlap=Math.min(rows.length,s.prev.length)
   while(overlap&&s.prev.slice(-overlap).some((v,i)=>rows[i]!==v))overlap--
   s.prev=rows
   changed=rows.slice(overlap)
 }
 const comments=[]
 for(const line of changed){
   const m=line.match(/^.{1,50}?[：:]\s*(.+)$/u)
   if(!m||/欢迎来到直播间|抖音严禁|严禁违法违规|^系统消息|^平台提醒/.test(line))continue
   const text=m[1].replace(/\d{7,}/g,'[已隐藏]').slice(0,180).trim()
   if(text)comments.push(text)
 }
 if(comments.length){
   s.lastReceived=Date.now()
   for(let i=0;i<comments.length;i+=100)send(s,'messages',comments.slice(i,i+100))
 }
}
function attach(s,v){
 // A stream may receive its first audio track after the video starts.
 // Keep it alive across polls. Never stop the site's original srcObject tracks.
 if(s.video!==v||!s.stream||s.src!==v.currentSrc||s.object!==v.srcObject||
    (s.audio&&s.audio.readyState!=='live')||(!s.audio&&Date.now()-s.attached>3500)){
  releaseAudio(s)
  s.video=v;s.src=v.currentSrc;s.object=v.srcObject;s.attached=Date.now()
  const original=v.srcObject?.getAudioTracks?.().find(t=>t.readyState==='live')
  const stream=s.stream=original?new MediaStream([original.clone()]):v.captureStream()
  stream.onaddtrack=({track})=>{if(track.kind==='video')track.stop()}
  for(const t of stream.getVideoTracks())t.stop()
 }
 if(s.audio)return true
 const audio=s.stream.getAudioTracks().find(t=>t.readyState==='live')
 if(!audio)return false
 s.audio=audio
 const ctx=s.ctx=new AudioContext({sampleRate:16000})
 s.input=ctx.createMediaStreamSource(new MediaStream([audio]))
 // Use an isolated audio graph without injecting a worker or changing the site's CSP.
 const node=s.node=ctx.createScriptProcessor(4096,1,1)
 node.onaudioprocess=e=>{
  if(session!==s||s.node!==node||!s.video||s.video.paused||s.video.muted||!s.video.volume)return
  const floats=e.inputBuffer.getChannelData(0)
  const pcm=new Int16Array(floats.length)
  let peak=0
  for(let i=0;i<floats.length;i++){
   pcm[i]=Math.max(-32768,Math.min(32767,Math.round(floats[i]*32768)))
   peak=Math.max(peak,Math.abs(pcm[i]))
  }
  if(peak>70)s.sound=Date.now()
  send(s,'pcm',pcm.buffer)
 }
 s.input.connect(node);node.connect(ctx.destination)
 ctx.resume().catch(()=>{})
 s.sound=0
 return true
}
function tick(s){
 if(session!==s)return
 if(location.origin+location.pathname!==s.path){stop();ipcRenderer.send('live:moved',s.id);return}
 const list=[...document.querySelectorAll('.webcast-chatroom___list')].find(el=>el.clientHeight>110)
 if(s.list!==list){
   s.watch?.disconnect()
   s.list=list
   if(list){
    s.watch=new MutationObserver(()=>{
      if(!s.pending)s.pending=setTimeout(()=>{s.pending=null;chat(s)},50)
    })
    s.watch.observe(list,{subtree:true,childList:true,characterData:true})
    chat(s)
   }
 }
 const players=[...document.querySelectorAll('video,audio')].filter(v=>v.isConnected&&!v.paused&&v.readyState>=2)
 const active=players.filter(v=>!v.muted&&v.volume>0)
 let voice='等待直播播放'
 if(!active.length){
   if(s.video)releaseAudio(s)
   if(players.length)voice='播放器静音 · 请打开声音'
 }else if(s.tab){
   voice='等待直播声音'
 }else{
   const v=active.includes(s.video)?s.video:active[(s.next||0)%active.length]
   try{
     if(!attach(s,v)){
       voice='等待音轨 · 自动重连中'
       if(active.length>1&&Date.now()-s.attached>1500){s.next=active.indexOf(v)+1;releaseAudio(s)}
     }else if(s.ctx.state!=='running')voice='请点击直播画面开启音频'
     else voice=Date.now()-s.sound<4000?'本地转录中':'等待直播声音'
   }catch(err){
     releaseAudio(s);s.next=active.indexOf(v)+1
     voice=err.name==='SecurityError'?'播放器限制取音 · 请重启助播':'等待音轨 · 自动重连中'
   }
 }
 const signIn=!s.lastReceived&&Date.now()-s.begin>4500&&
   !list?.innerText.trim()&&document.body?.innerText?.includes('需先登录，才能开始聊天')
 const state=[voice,signIn?'评论区为空 · 请在直播间登录':!list?'等待评论区':s.lastReceived?(Date.now()-s.lastReceived<20000?'正在接收':'暂无新评论'):(Date.now()-s.begin>10000?'未收到 · 检查直播评论区':'等候首条评论')]
 if(String(state)!==String(s.last)){s.last=state;send(s,'state',state)}
}
ipcRenderer.on('live:element',(_,id)=>{
 if(session?.id!==id)return
 session.tab=false;session.last=null;tick(session)
})
ipcRenderer.on('live:capture',(_,id,tab)=>{
 stop()
 if(!id||location.hostname!=='live.douyin.com'||!/^\/\d+\/?$/.test(location.pathname))return
 const s=session={id,tab,path:location.origin+location.pathname,prev:[],seen:new Set(),begin:Date.now()}
 s.poll=setInterval(()=>tick(s),600)
 tick(s)
})
window.addEventListener('pagehide',stop)
