// Only non-secret settings come back from Rust. Chat turns stay in this WebView's memory.
const modelUI={settings:null,route:'auto',next:0}
const routes={auto:'自动匹配',model:'模型聊天',keywords:'关键词匹配'}
const modelCall=request=>invoke('model_service',{request})
const memoryCommand=/^(?:\/memory(?:\s+|$)|(?:请|帮我)?记住[：:\s]*)([\s\S]*)$/i
function chatModeLabel(){
 const settings=modelUI.settings
 if(!settings?.model)return auto?'Auto':modes[mode]
 const label=auto?routes[modelUI.route]:modes[mode]+'执行'
 return '<span class="cut">'+esc(label+(modelUI.route==='keywords'?'':' · '+settings.model))+'</span>'
}
function modelOptions(){
 if(!modelUI.settings)return ''
 const configured=!!modelUI.settings.model
 return '<div class="row-heading">聊天方式</div>'+
  Object.entries(routes).filter(([key])=>configured||key==='keywords').map(([key,label])=>
   nav('model:route:'+key,key==='model'?'spark':'chat',label,configured?modelUI.route===key:key==='keywords')).join('')+
  nav('model:settings','server','模型服务')
}
function modelSettings(){
 const {base,model,hasKey}=modelUI.settings
 popup('模型服务','<form class="model-form" id="modelSettings" autocomplete="off">'+
  '<small>主 Agent 和记忆 Agent 共用配置。设置仅本次启动有效，重新配置会清空临时对话。</small>'+
  '<label>服务基础地址<input id="modelBase" type="url" required maxlength="1024" placeholder="http://127.0.0.1:11434/v1" value="'+esc(base)+'"></label>'+
  '<label>模型名称<input id="modelName" required maxlength="200" placeholder="服务提供的模型 ID" value="'+esc(model)+'"></label>'+
  '<label>API 密钥<input id="modelKey" type="password" autocomplete="new-password" maxlength="4096" placeholder="'+(hasKey?'地址不变时留空沿用，停用可清除':'本机免密服务可留空')+'"></label>'+
  '<small>兼容 Chat Completions。模型聊天将发送本次提问、近期对话和 Echo 的身份与记忆。自动模式优先匹配本地关键词，未匹配才发送。记忆提炼只发送你确认的原文。</small>'+
  '<div role="alert"></div><div class="bar">'+(model?'<button class="link" type="submit" value="disable" formnovalidate>停用并清除</button>':'<span></span>')+
  '<button type="submit" class="btn primary">应用配置</button></div></form>')
 const form=$('#modelSettings')
 modal.addEventListener('close',()=>{form.querySelector('#modelKey').value=''},{once:true})
 form.onsubmit=async e=>{
  e.preventDefault()
  if(form.inert)return
  form.inert=true
  const request=e.submitter?.value==='disable'?{op:'disable'}:
    {op:'configure',base:$('#modelBase').value.trim(),model:$('#modelName').value.trim(),key:$('#modelKey').value}
  try{
   const settings=await modelCall(request)
   // Do not carry earlier turns across a configuration or account change.
   modelUI.settings=settings
   chatSessions.clear()
   modelUI.route='auto';auto=true
   if(form.isConnected&&modal.open)modal.close()
   render()
   notify(settings.model?'已应用配置，首次发送时连接模型':'已停用模型，使用本地关键词')
  }catch(error){form.querySelector('[role=alert]').textContent=String(error)}
  finally{form.inert=false;form.querySelector('#modelKey').value=''}
 }
}
function modelAction(action,value){
 if(action==='settings')return modelSettings()
 if(action==='compactCommand'){draft='';render();return compactChat()}
 if(action==='memoryCommand')return routeChat('/memory',-1)
 if(action==='compact')return compactChat()
 if(action==='fromSummary')return openExtraction(currentChat().summary)
 if(action==='later'){
  const s=currentChat()
  s.mutedUntil=recentTurns(s).length+5;s.error=''
  render();return
 }
 if(action==='route'){
  modelUI.route=value;auto=true
  render();$('#prompt')?.focus()
  return
 }
 if(action==='extract'){
  const turn=currentChat().turns.find(t=>t.id===Number(value))
  return openExtraction(turn?turnSource(turn):'')
 }
}
function turnSource(t){
 return Array.from('用户：'+t.question+(t.answer?'\nEcho：'+t.answer:'')).slice(0,4000).join('')
}
function openExtraction(source){
 if(profileFor(active))return perform('panel:4')
 if(!modelUI.settings?.model){
  notify('请先配置模型服务，或在记忆面板手动添加')
  return modelSettings()
 }
 popup('提炼到 Echo 长期记忆','<form id="extractNote" class="model-form">'+
  '<small id="extractHint">记忆 Agent 将使用 '+esc(modelUI.settings.model)+'。只发送下方原文，请删去敏感内容。</small>'+
  '<textarea id="extractText" aria-label="记忆原文" placeholder="输入想长期保留的偏好或事实" required maxlength="4000">'+esc(source)+'</textarea>'+
  '<div role="alert"></div><div class="bar"><button type="button" class="btn" data-a="dismiss">取消</button>'+
  '<button type="submit" class="btn primary">提炼记忆</button></div></form>')
 const form=$('#extractNote'),input=$('#extractText'),submit=form.querySelector('[type=submit]')
 const hint=$('#extractHint'),error=form.querySelector('[role=alert]')
 let preview=false
 input.focus()
 form.onsubmit=async e=>{
  e.preventDefault()
  if(submit.disabled)return
  const text=input.value.trim()
  if(!text){error.textContent='请先填写内容';return}
  error.textContent=''
  submit.disabled=true;input.readOnly=true
  const saving=preview
  submit.textContent=saving?'保存中…':'提炼中…'
  try{
   if(!saving){
    const result=await modelCall({op:'extract',text})
    if(!form.isConnected||!modal.open)return
    preview=true
    hint.textContent='请核对并编辑候选内容。确认后才会写入主 Agent Echo 的 MEMORY.md。'
    input.value=result.text
    input.maxLength=1000
    input.setAttribute('aria-label','记忆候选')
    input.focus()
   }else{
    const profile=await memoryCall({op:'saveCandidate',text})
    if(!form.isConnected||!modal.open)return
    modal.close()
    ++mem.seq
    Object.assign(mem,{profile,tab:'notes',agent:'echo',all:false,session:null,offset:0,loading:false,error:''})
    if(!dockRun&&active!=='records'){
     panel=4;right=true
     if(innerWidth<1010)left=false
    }
    render()
    notify(profile.mirrored?'已保存到 Echo 长期记忆':'已保存到本机数据库，Markdown 副本未同步')
   }
  }catch(e){error.textContent=String(e)}
  finally{
   input.readOnly=false;submit.disabled=false
   submit.textContent=preview?'确认保存到 Echo':'提炼记忆'
  }
 }
}
function modelMessage(t){
 return '<section class="task-reply model-reply"><div class="request">'+esc(t.question)+'</div><div class="row task-author">'+glyph+
  esc(profileFor(t.owner)?.name||'Echo')+' · '+esc(t.model)+'</div><p class="mem-text" aria-live="polite">'+esc(t.error||t.answer||'正在思考…')+'</p>'+
  (t.answer&&!profileFor(t.owner)?'<button class="link" data-a="model:extract:'+t.id+'">提炼记忆</button>':'')+'</section>'
}
function sendChat(text){
 const s=currentChat()
 if(s.loading||awaitingReply(s))return notify('请等待本轮处理结束')
 const history=recentTurns(s).slice(-5).map(t=>({question:t.question,answer:Array.from(t.answer).slice(0,2000).join('')}))
 const turn={owner:active,id:++modelUI.next,time:Date.now(),question:text,model:modelUI.settings.model}
 s.turns.push(turn)
 draft=''
 render();scrollToTask();$('#prompt')?.focus()
 // Do not block the global action queue or task controls while waiting for the provider.
 const profile=profileFor(active)
 const request=profile?agentModelRequest(profile,text,history,s.summary):{op:'chat',text,history,summary:s.summary}
 modelCall(request).then(result=>{turn.answer=result.text;turn.long=charCount(result.text)>2000})
  .catch(error=>{turn.error=String(error)})
  .finally(()=>{
   if(active===turn.owner&&chatSessions.get(turn.owner)===s){render();scrollToTask()}
  })
}
function routeChat(p,match){
 if(!modelUI.settings||!p)return false
 if(/^\/compact$/i.test(p)){compactChat(true);return true}
 const command=p.match(memoryCommand)
 if(command){
  const session=currentChat(),last=recentTurns(session).at(-1)
  if(modelUI.settings.model){draft='';render()}
  openExtraction(command[1].trim()||(last?turnSource(last):session.summary||''))
  return true
 }
 if(!modelUI.settings.model||modelUI.route==='keywords'||(modelUI.route==='auto'&&match>=0))return false
 sendChat(p)
 return true
}
