const $=id=>document.getElementById(id)
const act=window.echoLive.action
let running=false,room='',closing=false,agent=new LiveAgent(''),partial,report=false
function status(text,error=false){
 $('status').textContent=$('status').title=text
 $('status').classList.toggle('error',error)
}
function controls(){
 $('refine').disabled=running||closing
 $('start').disabled=closing||(!room&&!running)
 $('start').textContent=closing?'停止中…':running?'停止助播':'开始助播'
 $('start').classList.toggle('stop',running)
 $('report').disabled=$('save').disabled=!agent.log.length
 $('report').textContent=report?'返回提词':'复盘'
 $('done').disabled=report||!agent.current
}
function draw(){
 const q=agent.current
 $('clock').textContent=agent.clock()
 $('count').textContent=agent.comments
 $('cue').classList.toggle('risk',!report&&q?.priority>=5)
 $('topic').textContent=report?'本场复盘':q?.title||'主播提示'
 $('open').textContent=agent.queue.length?'待处理 '+agent.queue.length:''
 $('question').textContent=report?'按当前会话统计':q?q.kind+' · '+q.text+(q.repeats?' ×'+q.repeats:''):'等待观众提问'
 $('hint').textContent=report?agent.report():q?.hint||'请核实商品、优惠和配送条件后再回答。副驾不会替你发言。'
 controls()
}
function append(id,text,question){
 const feed=$(id),follow=feed.scrollHeight-feed.clientHeight-feed.scrollTop<40
 const node=document.createElement(question?'button':'p')
 const time=document.createElement('time');time.textContent=agent.clock()
 node.append(time,text)
 if(question)node.onclick=()=>{agent.current=question;report=false;draw()}
 feed.append(node)
 if(feed.children.length>120)feed.firstChild.remove()
 if(follow)feed.scrollTop=feed.scrollHeight
 return node
}
let renaming=0
function labelSpeaker(el,id){
 const badge=document.createElement('button')
 badge.className='speaker';badge.dataset.voice=String(id)
 badge.textContent=agent.name(id)
 badge.title=id?'点击为本场的这个声音命名':'语音太短或声音不确定'
 badge.disabled=!id
 badge.onclick=()=>{
  renaming=id;$('alias').value=agent.names.get(id)||''
  $('rename').hidden=false;$('alias').focus()
 }
 el.firstChild.after(badge)
}
$('cancel').onclick=()=>{$('rename').hidden=true}
$('rename').onsubmit=e=>{
 e.preventDefault()
 const name=$('alias').value.trim()
 if(name)agent.names.set(renaming,name)
 else agent.names.delete(renaming)
 for(const badge of document.querySelectorAll('.speaker'))badge.textContent=agent.name(Number(badge.dataset.voice))
 $('rename').hidden=true
}
function message(kind,text,speaker){
 const q=agent.ingest(kind,text,speaker)
 if(q?.priority>=5||kind==='手动')report=false
 if(kind!=='转录')append('messages',text,q)
 draw()
}
window.echoLive.subscribe((type,data)=>{
 switch(type){
  case 'layout':$('panel').style.height=data+'px';break
  case 'location':
   $('quality').hidden=!data.canRefine
   room=data.room
   if(document.activeElement!==$('address'))$('address').value=data.url
   if(!running&&!closing)status(room?'已进入直播间 · 仅采集获准使用的直播':'请选择上方直播间')
   controls();break
  case 'started':
   running=true;closing=report=false;agent=new LiveAgent(data)
   $('rename').hidden=true;partial=null;$('speech').replaceChildren();$('messages').replaceChildren()
   $('speech').dataset.hint='正在连接直播声音…'
   status('准备本机识别服务…');draw();break
  case 'ready':
   status(data?'助播中 · SenseVoice 分段精识别':$('refine').checked?'精识别不可用 · 已切回实时识别':'助播中 · 本地规则 · 不自动发言')
   break
  case 'state':
   $('voice').textContent=data[0];$('chatState').textContent=data[1]
   $('voice').classList.toggle('warn',data[0]!=='本地转录中')
   $('speech').dataset.hint=data[0]==='本地转录中'?'已收到声音，正在等待可辨认的中文语音。':data[0]
   break
  case 'messages':for(const line of data)message('弹幕',line);break
  case 'speech':
   partial?.remove();partial=null
   if(data.text){
    const el=append('speech',data.text)
    if(data.final){labelSpeaker(el,data.speaker||0);message('转录',data.text,data.speaker||0)}
    else{partial=el;el.id='partial'}
   }
   break
  case 'closing':closing=true;status('正在收尾…');controls();break
  case 'stopped':
   running=closing=false;agent.end=Date.now();partial?.remove()
   $('voice').textContent=$('chatState').textContent='已停止'
   $('speech').dataset.hint='本场未识别到可转录的语音。'
   status('已停止 · 重新开始会清空本场');draw();break
  case 'error':status(data,true);break
 }
})
$('nav').onsubmit=e=>{
 e.preventDefault()
 const value=$('address').value.trim()
 $('address').blur()
 act('navigate',/^\d+$/.test(value)?'https://live.douyin.com/'+value:value)
}
$('home').onclick=()=>act('navigate','https://www.douyin.com/')
$('rooms').onclick=()=>act('navigate','https://live.douyin.com/')
for(const op of ['refresh','back'])$(op).onclick=()=>act(op)
$('pin').onclick=async()=>{const on=await act('pin');$('pin').textContent=on?'取消置顶':'置顶';$('pin').classList.toggle('on',on)}
$('start').onclick=()=>act(running?'stop':'start',$('refine').checked)
$('report').onclick=()=>{report=!report;draw()}
$('done').onclick=()=>{agent.resolve();draw()}
$('manual').onsubmit=e=>{
 e.preventDefault()
 const line=$('ask').value.trim();$('ask').value=''
 if(line==='/复盘'){report=true;draw()}
 else if(line)message('手动',line.replace(/\d{7,}/g,'[已隐藏]'))
}
$('save').onclick=()=>{
 const body=agent.exportText()
 const url=URL.createObjectURL(new Blob([body],{type:'text/plain;charset=utf-8'}))
 const a=document.createElement('a');a.href=url;a.download='Echo-直播复盘-'+Date.now()+'.txt';a.click()
 setTimeout(()=>URL.revokeObjectURL(url),5000)
}
setInterval(()=>{if(running)$('clock').textContent=agent.clock()},500)
