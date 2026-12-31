// Only the visible sheet range or sampled JPEGs enter the local replay store.
// Records contain no runnable tool calls. Playback never invokes the desktop bridge.
let playback=null,replayDB
function frameStore(mode,operation){
 if(!replayDB)replayDB=new Promise((resolve,reject)=>{
  const request=indexedDB.open(taskStorage+'.frames',1)
  request.onupgradeneeded=()=>request.result.createObjectStore('runs')
  request.onsuccess=()=>resolve(request.result)
  request.onerror=()=>reject(request.error)
 })
 return replayDB.then(db=>new Promise((resolve,reject)=>{
  const tx=db.transaction('runs',mode)
  tx.onabort=()=>reject(tx.error)
  const request=operation(tx.objectStore('runs'))
  tx.oncomplete=()=>resolve(request?.result)
 }))
}
function beginFrames(r){
 if(r.kind==='report'||r.config.saveFrames)r.capture={items:[],size:0}
 const keep=new Set(taskRuns.slice(0,10).map(x=>x.id))
 frameStore('readwrite',store=>{
  const keys=store.getAllKeys()
  keys.onsuccess=()=>{for(const key of keys.result)if(!keep.has(key))store.delete(key)}
 }).catch(()=>{})
}
function captureFrame(r,frame){
 const buffer=r.capture
 if(!buffer||buffer.full)return
 const time=Date.now(),index=r.events.length-1
 const last=buffer.items.at(-1)
 if(frame.jpeg&&last?.index===index&&time-last.time<450)return
 const size=frame.jpeg?.byteLength??JSON.stringify(frame.view).length*2
 if(buffer.size+size>8*1024*1024){
  buffer.full=true
  notify('已达到单次回放画面上限，后续仅保留日志')
  return
 }
 buffer.size+=size
 buffer.items.push({index,time,...frame})
}
function saveFramesForReplay(r){
 const buffer=r.capture
 delete r.capture
 if(!buffer?.items.length)return
 frameStore('readwrite',store=>store.put(buffer,r.id)).catch(()=>notify('画面未能保存，可回放任务对话与日志'))
}
async function forgetFrames(id){
 const p=playback
 if(p?.run.id!==id||p.run.demo)return
 await frameStore('readwrite',store=>store.delete(id))
 if(p!==playback)return
 p.frames=[];p.full=false
 paintPlayback(true)
}
function demoRuns(){
 const groups=new Map()
 for(const [,title,text,id,time] of logs){
  if(!id)continue
  if(!groups.has(id))groups.set(id,{id:'demo'+id,title,time,demo:true,events:[],request:getTask(id)?.p||title})
  groups.get(id).events.unshift({time,text})
 }
 return [...groups.values()]
}
// Give simultaneous events a readable interval and compress long idle stretches.
function selectPlayback(run){
 closePlayback()
 const events=run.events
 const at=[0]
 for(let i=1;i<events.length;i++)at.push(at[i-1]+Math.min(5000,Math.max(750,events[i].time-events[i-1].time)))
 const duration=at.at(-1)+1000
 const p=playback={run,at,duration,position:duration,frames:[],speed:1}
 if(run.demo)return
 frameStore('readonly',store=>store.get(run.id)).then(data=>{
  if(playback!==p||!data)return
  p.full=data.full
  p.frames=data.items.map((frame,j)=>{
   const i=frame.index,delta=frame.time-events[i].time
   if(frame.view||data.items[j-1]?.index!==i&&delta<500)return {...frame,at:at[i]}
   const actual=(events[i+1]?.time??frame.time)-events[i].time
   const interval=(at[i+1]??duration)-at[i]
   return {...frame,at:at[i]+Math.min(interval-1,Math.max(0,delta*interval/Math.max(actual,interval)))}
  })
  paintPlayback(true)
 }).catch(()=>{})
}
function closePlayback(){
 if(!playback)return
 clearInterval(playback.timer)
 if(playback.url)URL.revokeObjectURL(playback.url)
 playback=null
}
function availableRecords(){
 return [...taskRuns.filter(r=>!runBusy(r)&&r.events.length),...demoRuns()]
}
function recordsPane(){
 const list=availableRecords()
 if(!list.length||activeRun){
  closePlayback()
  return '<section class="doc scroll"><article><h1>执行记录</h1><p class="meta">'+(activeRun?'任务结束后可在这里回放。':'暂无执行记录。')+'</p></article></section>'
 }
 const selected=list.find(r=>r.id===playback?.run.id)
 if(!selected)selectPlayback(list[0])
 else if(selected.demo&&selected.events.length!==playback.run.events.length)selectPlayback(selected)
 const p=playback,r=p.run
 const options=list.map(x=>selectedOption(x.id,(x.demo?'演示 · ':'')+x.title+'　'+taskDate(x.time),r.id)).join('')
 return '<section class="review col" aria-label="执行记录">'+
  '<div class="review-head row"><h2>执行记录</h2><select id="recordChoice" aria-label="选择执行记录">'+options+'</select>'+
  (r.demo?'<small>演示</small>':taskStatus(r))+'</div>'+
  '<div class="review-grid">'+
  '<section class="review-chat col"><h3>'+I('chat',15)+'任务对话</h3><div class="scroll" id="reviewThread">'+
  '<div class="request">'+esc(r.request||r.title)+'</div><div class="row">'+glyph+(r.demo?'演示 Agent':'本地子 Agent')+'</div><div id="reviewMessages"></div></div></section>'+
  '<section class="review-view col"><h3>'+I('desk',15)+'执行画面<small id="reviewSource" class="grow cut"></small>'+
   '<button class="link" id="eraseFrames" hidden>删除画面</button></h3><div id="reviewScreen"></div></section>'+
  '<section class="review-log col"><h3>'+I('log',15)+'执行日志<small id="reviewIndex"></small></h3><div class="scroll" id="reviewSteps">'+
  r.events.map((e,i)=>'<button class="review-step '+(e.kind==='error'?'error':'')+'" data-seek="'+i+'"><time>'+taskTime(e.time)+'</time>'+I(e.kind==='error'?'x':e.kind==='done'?'check':'pulse',13)+'<span>'+esc(e.text)+'</span></button>').join('')+
  '</div></section></div>'+
  '<div class="review-controls row"><button id="playRecord"></button><input id="reviewProgress" type="range" aria-label="回放进度" min="0" max="'+p.duration+'" step="1">'+
  '<time id="reviewClock"></time><button id="reviewSpeed" aria-label="切换倍速">'+p.speed+'×</button></div></section>'
}
function replayTime(ms){
 const seconds=Math.floor(ms/1000)
 return [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
}
function paintPlayback(force=false){
 const p=playback
 if(!p||!$('#reviewScreen'))return
 const {run:r,position,duration}=p
 const index=p.at.findLastIndex(t=>t<=position)
 const frame=p.frames.findLast(f=>f.at<=position)
 const slider=$('#reviewProgress'),play=$('#playRecord')
 slider.value=position
 $('#reviewClock').textContent=replayTime(position)+' / '+replayTime(duration)
 const label=p.timer?'暂停回放':position===duration?'重新播放':'播放'
 if(play.title!==label){
  play.title=label
  play.setAttribute('aria-label',label)
  play.innerHTML=p.timer?'<span>Ⅱ</span>':I('play',17)
 }
 if(force||index!==p.index){
  $('#reviewIndex').textContent=(index+1)+' / '+r.events.length
  for(const [i,node] of [...$('#reviewSteps').children].entries()){
   node.classList.toggle('current',i===index)
   node.classList.toggle('future',i>index)
  }
  followReplayStep()
  const messages=r.events.slice(0,index+1).map((e,i)=>{
   if(flowEntry(r,e,i))return ''
   const final=e.text===r.result
   if(i<index&&!final&&e.kind==='info'&&i<2&&!r.demo)return ''
   return '<button data-seek="'+i+'" class="'+(i===index?'current ':'')+(final?'outcome':'')+'">'+esc(e.text)+'</button>'
  })
  $('#reviewMessages').innerHTML=agentFlow(r,p,index)+messages.join('')
  const thread=$('#reviewThread')
  if(!p.expandedCalls?.has('all'))thread.scrollTop=thread.scrollHeight
  else{
   const current=$('#reviewMessages .current')
   if(current)current.scrollIntoView({block:'nearest'})
  }
 }
 if(force||p.frame!==frame||(!frame&&index!==p.index)){
  if(p.url)URL.revokeObjectURL(p.url)
  p.url=null
  const screen=$('#reviewScreen')
  $('#reviewSource').textContent=p.full?'仅部分画面':p.frames.length?'本机快照':'步骤回顾'
  $('#eraseFrames').hidden=!p.frames.length
  if(frame?.view)screen.innerHTML=sheetMarkup(frame.view)
  else if(frame?.jpeg){
   p.url=URL.createObjectURL(new Blob([frame.jpeg],{type:'image/jpeg'}))
   screen.innerHTML='<img alt="已保存的执行画面">'
   screen.firstChild.onerror=()=>{screen.textContent='无法读取该帧'}
   screen.firstChild.src=p.url
  }else screen.innerHTML='<div class="review-placeholder">'+I(r.demo?'file':'desk',25)+'<b>'+esc(r.events[index].text)+'</b><small>'+(p.frames.length?'此时尚未采集画面':'此记录没有保存画面')+'</small></div>'
  p.frame=frame
 }
 p.index=index
}
function followReplayStep(){
 const node=$('#reviewSteps .current')
 if(!node)return
 const list=node.parentElement
 const offset=node.getBoundingClientRect().top-list.getBoundingClientRect().top
 if(offset<0||offset+node.offsetHeight>list.clientHeight)list.scrollTop+=offset-list.clientHeight/2
}
window.addEventListener('resize',()=>{if(playback)followReplayStep()})
function seekPlayback(position){
 const p=playback
 clearInterval(p.timer)
 p.timer=null
 p.position=position
 paintPlayback()
}
function togglePlayback(){
 const p=playback
 if(p.timer)return seekPlayback(p.position)
 if(p.position>=p.duration)p.position=0
 let last=performance.now()
 p.timer=setInterval(()=>{
  const now=performance.now()
  p.position+=(now-last)*p.speed
  last=now
  if(p.position>=p.duration)seekPlayback(p.duration)
  else paintPlayback()
 },50)
 paintPlayback()
}
document.addEventListener('input',e=>{
 if(playback&&e.target.id==='reviewProgress')seekPlayback(Number(e.target.value))
})
document.addEventListener('change',e=>{
 if(e.target.id!=='recordChoice')return
 const run=availableRecords().find(r=>r.id===e.target.value)
 if(run){selectPlayback(run);render()}
})
document.addEventListener('click',e=>{
 const p=playback
 if(!p)return
 const btn=e.target.closest('.review button')
 if(!btn)return
 if(btn.dataset.seek!==undefined)seekPlayback(p.at[Number(btn.dataset.seek)])
 if(btn.id==='playRecord')togglePlayback()
 if(btn.id==='reviewSpeed'){
  p.speed=p.speed===1?1.5:p.speed===1.5?2:1
  btn.textContent=p.speed+'×'
 }
 if(btn.id==='eraseFrames'){
  seekPlayback(p.position)
  popup('删除本次回放画面','<p>删除后仅保留任务对话和执行日志。</p><div class="modalfoot row"><button class="btn" data-a="dismiss">取消</button><button class="btn primary" data-a="forgetFrames:'+p.run.id+'">删除画面</button></div>')
 }
})
