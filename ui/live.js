// Both workspace tabs share a single local agent, room, chat and capture timeline.
window.echoLiveAgent=(()=>{
 const roomTab='liveRoom'
 let profile,capture,extra,root,events,agent,releasePointer,refine=false,connected=false,mode='all'
 let turns=[],source='',canRefine=false,room='',running=false,closing=false,partial,view='',timer,lastFrame='',previousRate
 const find=selector=>root.querySelector(selector)
 const text=(selector,value)=>{find(selector).textContent=value}
 const call=(op,arg)=>invoke('live_workspace',{op,arg}).catch(err=>{if(root)error(String(err))})
 const icon=(name,label,op)=>`<button type="button" data-live="${op}" aria-label="${label}" title="${label}">${I(name,16)}</button>`
 function build(){
  profile=liveConfig()
  capture=profile.state.includes('capture')
  agent=new LiveAgent('');mode='all'
  root=document.createElement('div');root.className='lv'
  root.innerHTML=`
   <div class="lvMain">
    <div class="lvTitle"><span class="lvLogo">${I('pulse',18)}</span><b>${esc(profile.name)}</b><span class="lvBadge">本地 Agent</span><div class="grow"></div><button data-live="summary">${I('log',14)} 本场复盘</button></div>
    <form class="lvAddress">${icon('back','返回','back')}${icon('reset','重新加载网页，会停止采集','refresh')}<input aria-label="抖音直播间地址" placeholder="输入直播间号或抖音网址" autocomplete="off" maxlength="2048"><button>进入</button><button type="button" data-live="sync" title="更新当前画面，保留网页和采集">同步画面</button><button type="button" data-live="home">直播大厅</button><button type="button" data-live="chat">${I('chat',14)} 回到聊天</button></form>
    <div class="lvChat scroll" role="log"><div class="lvIntro">
     <span class="lvLogo">${I('pulse',24)}</span><h2>今天播什么？</h2>
     <p>点右边的预览进入直播间，登录后点击「开始副驾」。<br>我会帮你记录主播发言、整理弹幕并提示优先回答的问题。</p>
     <div><button data-live="help">如何开始</button><button data-live="questions">观众在问什么</button><button data-live="risk">检查话术</button></div>
    </div></div>
    <div class="lvStage"><div class="lvViewport" tabindex="0" aria-label="抖音直播间，可点击、滚动或输入"><img draggable="false" alt=""><span>正在连接直播大厅…</span></div></div>
    <div class="lvCue" hidden><div class="row"><b></b><div class="grow"></div><small></small><button data-live="done">已处理 ✓</button></div><p></p><div class="lvHint"></div></div>
    <form class="lvCompose"><textarea rows="2" aria-label="给直播副驾发消息" placeholder="问直播副驾，或输入一条观众问题…" maxlength="1500"></textarea><div><label class="lvModel" hidden><input type="checkbox"> 使用 Echo 模型</label><span class="lvPrivacy">本地提词 · 不向直播间发言</span><button aria-label="发送给直播副驾">${I('up',17)}</button></div></form>
   </div>
   <aside class="lvSide">
    <div class="lvTitle"><b>直播间</b><span class="grow"></span><small class="lvRoomNo">未进入</small></div>
    <button class="lvPreview" data-live="room" title="在新标签打开直播间" aria-label="打开直播间标签"><img alt="" draggable="false"><span>连接直播大厅…</span><b>${I('split',14)} 打开直播间</b></button>
    <div class="lvActions"><button data-live="login" title="在抖音页内登录">登录</button><button data-live="start" class="lvStart" disabled>开始副驾</button><label title="SenseVoice 对每段语音二次识别" hidden><input type="checkbox"> 精识别</label></div>
    <div class="lvNotice" role="status">正在连接直播页…</div>
    <div class="lvCapture"><div class="lvTitle"><b>实时采集</b><time>00:00</time><div class="grow"></div>${icon('download','导出本场到下载目录','export')}</div>
     <div class="lvFilters"><button data-live="all">全部</button><button data-live="speech">转录</button><button data-live="messages">弹幕 <span>0</span></button></div>
     <div class="lvSignals" hidden></div>
     <div class="lvFeed scroll"></div>
    </div>
   </aside>`
  extra=null
  const panes=agentPanes(liveKey())
  if(panes.length){
   const side=find('.lvSide'),main=document.createElement('div')
   main.className='lvPrimary col'
   main.append(...side.childNodes)
   side.innerHTML='<div class="acSwitch"><button data-live="primary">直播间</button>'+
    panes.map(c=>'<button data-live="extra" data-pane="'+c.pane+'">'+c.title+'</button>').join('')+'</div>'
   side.append(main)
   side.insertAdjacentHTML('beforeend','<div class="lvExtra col" hidden></div>')
  }
  for(const key of profile.state){
   const c=agentComponents[key]
   if(c.slot)find(c.slot).dataset.source=c.source
  }
  if(!capture){
   find('.lvCapture').hidden=true
   find('[data-live=summary]').hidden=true
   find('.lvIntro h2').textContent=profile.name
   find('.lvIntro p').textContent='点击右上角打开浏览器。本配置不采集声音和弹幕。'
   find('.lvIntro>div').hidden=true
  }
  if(profile.commands){
   find('.lvCompose textarea').placeholder=Object.keys(profile.commands).join('  ')||'发送消息…'
   find('.lvCompose textarea').setAttribute('aria-label','给'+profile.name+'发消息')
   find('.lvIntro h2').textContent=profile.name
  }
  root.onclick=click
  find('.lvAddress').onsubmit=e=>{
   e.preventDefault()
   const input=find('.lvAddress input'),raw=input.value.trim()
   input.blur()
   if(raw)call('navigate',/^\d+$/.test(raw)?'https://live.douyin.com/'+raw:raw)
  }
  find('.lvModel input').onchange=e=>{
   text('.lvPrivacy',e.target.checked?'仅向模型发送手动对话，不附加采集内容':'本地提词 · 不向直播间发言')
   if(!e.target.checked)turns=[]
  }
  find('.lvCompose').onsubmit=e=>{
   e.preventDefault()
   const box=find('.lvCompose textarea'),q=box.value.trim()
   if(!q||box.readOnly)return
   const component=panelCommand(profile,q)
   if(component===null)return
   if(component){
    box.value=''
    if(component===agentComponents.browser)return jump(roomTab)
    if(component===agentComponents.capture){extra=null;render();return}
    return selectExtra(component)
   }
   if(find('.lvModel input').checked&&modelUI.settings?.model){
    if(Array.from(q).length>500)return notify('模型提问最多 500 字')
    box.value=''
    askModel(q,box)
   }else{box.value='';ask(q)}
  }
  find('.lvCompose textarea').onkeydown=e=>{
   if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();find('.lvCompose').requestSubmit()}
  }
  find('.lvActions input').onchange=e=>{refine=e.target.checked}
  const frame=find('.lvViewport')
  const clamp=n=>Math.max(0,Math.min(n,1))
  const position=e=>{
   const b=frame.getBoundingClientRect()
   return {x:clamp((e.clientX-b.left)/b.width),y:clamp((e.clientY-b.top)/b.height)}
  }
  let last=0,pressed=null,point,raf=0
  frame.onpointermove=e=>{
   if(pressed!==null){
    if(e.pointerId!==pressed)return
    point=position(e)
    if(!raf)raf=requestAnimationFrame(()=>{raf=0;call('move',point)})
   }else if(!e.buttons&&Date.now()-last>=90){
    last=Date.now();call('move',position(e))
   }
  }
  frame.onpointerdown=e=>{
   if(e.button!==0||pressed!==null||!lastFrame)return
   e.preventDefault()
   frame.focus({preventScroll:true})
   frame.setPointerCapture(e.pointerId)
   pressed=e.pointerId;point=position(e)
   call('pointerDown',point)
  }
  releasePointer=e=>{
   if(pressed===null||e?.pointerId!=null&&pressed!==e.pointerId)return
   if(raf)cancelAnimationFrame(raf)
   raf=0;pressed=null
   call('pointerUp',e?.type==='pointerup'?position(e):point)
  }
  frame.onpointerup=frame.onpointercancel=frame.onlostpointercapture=frame.onblur=releasePointer
  window.addEventListener('blur',releasePointer)
  frame.onwheel=e=>{e.preventDefault();call('wheel',{...position(e),dy:e.deltaY})}
  frame.onkeydown=e=>{
   if(e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return
   e.preventDefault();call(e.key.length===1?'text':'key',e.key)
  }
  frame.onpaste=e=>{e.preventDefault();call('text',e.clipboardData.getData('text/plain').slice(0,120))}
  timer=setInterval(()=>{if(running)text('.lvCapture time',agent.clock())},1000)
  update()
  connect()
 }
 function error(msg){
  text('.lvNotice',msg);find('.lvNotice').classList.add('lvError')
 }
 function status(msg){
  text('.lvNotice',msg);find('.lvNotice').classList.remove('lvError')
 }
 function connect(){
  const own=events=window.__TAURI__?.core?.Channel?new window.__TAURI__.core.Channel():{}
  own.onmessage=([kind,data])=>{if(events===own&&root)receive(kind,data)}
  connected=true;previousRate=null
  invoke('live_workspace',{op:'connect',events:own}).catch(e=>{
   if(own===events){connected=false;error(String(e));update()}
  })
 }
 function update(){
  const start=find('.lvStart')
  find('[data-live=login]').hidden=view!=='liveRoom'||running||!connected
  find('.lvActions label').hidden=!capture||!canRefine||view!=='liveRoom'
  start.hidden=connected&&(!capture||view!==roomTab&&!running)
  start.disabled=connected&&(closing||(!room&&!running))
  start.textContent=!connected?'重新连接':closing?'收尾中…':running?'停止副驾':'开始副驾'
  start.classList.toggle('lvStop',running)
  find('.lvActions input').disabled=running||closing
  find('[data-live=export]').disabled=!agent.log.length
  text('[data-live=messages] span',agent.comments)
  find('.lvSignals').hidden=!running
  for(const b of root.querySelectorAll('.lvFilters button'))b.classList.toggle('selected',b.dataset.live===mode)
  find('.lvFeed').dataset.mode=mode
  const q=agent.current
  find('.lvCue').hidden=!q
  if(q){
   find('.lvCue').classList.toggle('lvAlert',q.priority>=5)
   text('.lvCue b',q.title);text('.lvCue small','待处理 '+agent.queue.length)
   text('.lvCue p',q.text);text('.lvHint',q.hint)
  }
  if(!connected){text('.lvPreview span','连接已断开');text('.lvViewport span','请点右侧重新连接')}
 }
 function showFrame(){
  for(const sel of ['.lvPreview','.lvViewport']){
   const parent=find(sel),img=parent.querySelector('img')
   parent.classList.toggle('hasFrame',!!lastFrame)
   if(!lastFrame)img.removeAttribute('src')
   else if((sel==='.lvViewport')===(view===roomTab))img.src='data:image/jpeg;base64,'+lastFrame
  }
 }
 function receive(kind,data){
  switch(kind){
   case 'frame':lastFrame=data;if(isLive(view))showFrame();return
   case 'clearFrame':lastFrame='';showFrame();return
   case 'location':
    source=data.url;room=data.room
    canRefine=data.canRefine
    text('.lvRoomNo',room?'房间 '+room:'抖音')
    if(document.activeElement!==find('.lvAddress input'))find('.lvAddress input').value=source
    if(!running&&!closing)status(!capture?'仅浏览 · 未启用采集':room?'确认有权采集，打开声音后开始。':'请进入具体直播间，再开始副驾。')
    break
   case 'started':
    running=true;closing=false;partial=null;agent=new LiveAgent(data)
    find('.lvFeed').replaceChildren();mode='all';text('.lvCapture time','00:00')
    text('.lvSignals','正在连接声音和评论区…')
    find('.lvFeed').dataset.empty='正在连接直播页…'
    status('准备本地识别服务…')
    bubble('已开始采集房间 '+data+'。我会把需要优先处理的问题放在聊天框上方。')
    break
   case 'ready':status(data?'助播中 · SenseVoice 精识别':refine?'精识别未就绪 · 已使用实时识别':'助播中 · 实时识别');break
   case 'state':
    text('.lvSignals',data.join(' · '))
    if(find('.lvFeed').childElementCount===0)find('.lvFeed').dataset.empty=data[0]==='本地转录中'?'已收到声音，等待清晰人声…':'等待直播声音或评论…'
    break
   case 'speech':
    partial?.remove();partial=null
    if(data.text){
     if(data.final)agent.ingest('转录',data.text,data.speaker||0)
     const el=append('speech',data.text,null,data.speaker)
     if(!data.final){partial=el;el.classList.add('lvPartial')}
    }
    break
   case 'messages':for(const line of data)append('messages',line,agent.ingest('弹幕',line));break
   case 'closing':closing=true;status('正在保存最后一段…');break
   case 'stopped':
    running=closing=false;agent.end=Date.now();partial?.remove();partial=null
    find('.lvFeed').dataset.empty='本场没有采集到文字。'
    text('.lvCapture time',agent.clock());status('已停止 · 再次开始将清空本场采集')
    break
   case 'error':error(data);break
   case 'disconnected':
    connected=running=closing=false;lastFrame='';showFrame()
    error('直播页已断开，请重新连接。');break
  }
  update()
 }
 function append(type,line,q,speaker){
  const feed=find('.lvFeed'),follow=feed.scrollHeight-feed.clientHeight-feed.scrollTop<50
  const el=document.createElement('div');el.className='lvLine '+type
  const badge=document.createElement('button')
  badge.textContent=type==='messages'?'弹幕':speaker?agent.name(speaker):'转录'
  if(speaker){
   badge.dataset.speaker=speaker
   badge.onclick=()=>{
    const own=agent
    popup('给说话人命名','<form id="lvRename"><input aria-label="说话人名字" maxlength="12" placeholder="主播、助播…"><button class="btn primary">保存</button></form>')
    const form=$('#lvRename')
    form.querySelector('input').focus()
    form.onsubmit=e=>{
     e.preventDefault()
     if(agent===own){
      const name=form.querySelector('input').value.trim()
      if(name)agent.names.set(speaker,name);else agent.names.delete(speaker)
      for(const b of feed.querySelectorAll('[data-speaker]'))b.textContent=agent.name(Number(b.dataset.speaker))
     }
     modal.close()
    }
   }
  }else badge.disabled=true
  const t=document.createElement('time');t.textContent=agent.clock()
  const content=document.createElement(q?'button':'p');content.textContent=line
  if(q)content.onclick=()=>{agent.current=q;update()}
  el.append(badge,t,content);feed.append(el)
  if(feed.children.length>240)feed.firstChild.remove()
  if(follow)feed.scrollTop=feed.scrollHeight
  return el
 }
 function bubble(message,user=false){
  find('.lvIntro').hidden=true
  const list=find('.lvChat'),el=document.createElement('div')
  el.dataset.author=profile.name
  el.className=user?'lvMe':'lvReply';el.textContent=message;list.append(el)
  list.scrollTop=list.scrollHeight
  return el
 }
 async function askModel(q,box){
  const own=root,history=turns
  bubble(q,true)
  const reply=bubble('正在整理回答…')
  box.readOnly=true
  find('.lvModel input').disabled=true
  try{
   const result=await modelCall(profile===agentPresets.live?{op:'liveChat',text:q,history:history.slice(-5)}:agentModelRequest(profile,q,history.slice(-5)))
   if(own!==root)return
   reply.textContent=result.text
   history.push({question:q,answer:Array.from(result.text).slice(0,2000).join('')})
   if(history.length>5)history.shift()
  }catch(e){reply.textContent='模型服务不可用 · '+String(e)}
  finally{
   if(root===own){
    box.readOnly=false
    find('.lvModel input').disabled=false
    find('.lvChat').scrollTop=find('.lvChat').scrollHeight
   }
  }
 }
 function ask(q){
  bubble(q,true)
  if(!capture)return bubble('浏览器已启用。要讨论页面内容，请开启 Echo 模型并手动提供需要分析的文字。')
  if(/如何开始|怎么开始|怎么使用/.test(q))return bubble('点击右上角的直播预览，进入「直播间」标签。选择直播，按页面提示登录并打开声音，再点「开始副驾」。切回聊天仍可查看采集。')
  if(/刚才说|主播说|最新转录|最近说/.test(q))return bubble(agent.log.filter(row=>row[1]==='转录').slice(-3).map(row=>agent.name(row[3])+' · '+row[2]).join('\n')||'还没有确认的语音片段。')
  if(/复盘|总结/.test(q))return bubble(agent.log.length?agent.report():'暂无本场数据。开始副驾后可以生成复盘。')
  if(/观众在问|待处理|弹幕汇总/.test(q))return bubble(agent.queue.map(v=>v.text+' · '+v.title).slice(0,6).join('\n')||'还没有待处理的问题。')
  if(/检查话术|风险提醒/.test(q))return bubble(agent.queue.filter(v=>v.priority>=5).map(v=>v.text+'\n'+v.hint).slice(0,4).join('\n')||'暂未发现高风险话术。请核实价格和承诺，避免宣传健康功效。')
  if(!matchTopic(q).priority)return bubble('我可以整理直播弹幕、查看刚才的发言、检查话术和生成复盘。你也可以把观众的具体问题发给我。')
  const item=agent.ingest('手动',q.replace(/\d{7,}/g,'[已隐藏]'))
  bubble(item.hint);update()
 }
 function selectExtra(component){
  extra=component
  if(extra?.pane===4)return openMemory()
  render()
 }
 async function click(e){
  const op=e.target.closest('[data-live]')?.dataset.live
  if(!op)return
  if(op==='primary'||op==='extra'){
   return selectExtra(op==='primary'?null:agentPanes(liveKey()).find(c=>c.pane===Number(e.target.closest('[data-pane]').dataset.pane)))
  }
  if(op==='room'||op==='chat')return jump(op==='room'?roomTab:liveKey())
  if(op==='start'){
   if(!connected){status('正在重新连接…');room='';connect();update();call('rate',view===roomTab?7:1);return}
   if(!capture)return
   if(running)return call('stop')
   if(view!==roomTab)return jump(roomTab)
   return call('start',refine)
  }
  if(op==='login')return call('login')
  if(op==='home')return call('navigate','https://live.douyin.com/')
  if(['back','refresh','sync'].includes(op))return call(op)
  if(op==='export'){
   const name=await call('export',agent.exportText())
   if(name)notify('已保存至下载目录 · '+name)
   return
  }
  if(op==='done'){agent.resolve();update();return}
  if(['all','speech','messages'].includes(op)){mode=op;update();find('.lvFeed').scrollTop=find('.lvFeed').scrollHeight;return}
  ask({summary:'本场复盘',questions:'观众在问什么？',risk:'检查话术',help:'如何开始？'}[op])
 }
 function mount(key,keys){
  if(root&&view===roomTab&&key!==roomTab)releasePointer()
  if(!keys.some(isLive)&&root){
   window.removeEventListener('blur',releasePointer)
   clearInterval(timer);events=null;connected=running=closing=refine=false
   turns=[];canRefine=false;lastFrame=room=source=view='';partial=root=agent=null
   call('close');return
  }
  if(key!==view)extra=null
  view=key
  if(isLive(key)){
   if(!root)build()
   root.classList.toggle('lvRoom',key===roomTab)
   const model=modelUI.settings?.model||''
   const label=find('.lvModel')
   if(label.dataset.model!==model){
    turns=[];label.dataset.model=model;label.hidden=!model
    label.querySelector('input').checked=false
    text('.lvPrivacy','本地提词 · 不向直播间发言')
   }
   const slot=find('.lvExtra')
   if(slot){
    find('.lvPrimary').hidden=!!extra
    slot.hidden=!extra
    slot.dataset.source=extra?.source||''
    slot.innerHTML=extra?extra.render():''
    for(const b of root.querySelectorAll('.acSwitch button'))b.setAttribute('aria-pressed',String((b.dataset.pane??'')===String(extra?.pane??'')))
   }
   $('#liveHost').append(root)
   update()
   showFrame()
  }
  const rate=key===roomTab?7:isLiveChat(key)?1:0
  if(root&&previousRate!==rate){previousRate=rate;call('rate',rate)}
 }
 return {mount,hasSession:()=>!!root&&(running||closing||agent.log.length>0||!!find('.lvReply'))}
})()
