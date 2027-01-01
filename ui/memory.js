// History belongs to the local workspace. Only an explicit save creates an Agent note.
const agentNames={echo:'Echo',project:'项目助理',files:'文件整理员',research:'调研助手',meetings:'会议助手'}
function agentFor(owner){
 if(profileFor(owner))return owner
 const task=getTask(owner)
 return task?['project','files','research','meetings'][botIndex(task)]||'echo':'echo'
}
const agentOptions=agent=>Object.entries(agentNames).map(([key,name])=>selectedOption(key,name,agent)).join('')
const mem={enabled:false,tab:'history',agent:'echo',all:true,query:'',session:null,offset:0,rows:[],profile:null,seq:0}
const memoryCall=request=>invoke('agent_memory',{request})
let indexReady=Promise.resolve(),searchTimer
function indexTasks(records){
 if(!mem.enabled)return
 const runs=records.filter(r=>!runBusy(r)).map(({id,agent,session,title,kind,time,phase,result})=>({
  id,agent,session,title,kind,time,phase,result:phase==='completed'?result||'':''
 }))
 if(!runs.length)return
 indexReady=indexReady.then(()=>memoryCall({op:'index',runs})).catch(()=>notify('会话索引更新失败，可重新打开工作区重试'))
}
function initMemory(){
 mem.enabled=true
 for(const r of taskRuns){
  if(!Object.hasOwn(agentNames,r.agent)&&!/^agent-[a-f0-9]{32}$/.test(r.agent))r.agent=agentFor(r.owner)
  if(typeof r.session!=='string'||!/^r\d+$/.test(r.session))r.session=r.id
 }
 persistRuns()
 indexTasks(taskRuns)
}
async function taskContext(f){
 if(!mem.enabled)return null
 await indexReady
 try{return await memoryCall({op:'context',agent:f.agent,session:f.session})}
 catch{notify('本地记忆不可用，本次按表单执行');return null}
}
function memoryPane(){
 const history=mem.tab==='history',filter=history&&!mem.session
 const options=profileFor(agentOwner())?selectedOption(agentOwner(),agentNames[agentOwner()],agentOwner()):(filter?selectedOption('all','全部 Agent',mem.all?'all':''):'')+agentOptions(filter&&mem.all?'':mem.agent)
 return '<section class="memory col"><div class="bar"><b>会话与记忆</b><small>'+I('desk',13)+' 本机</small></div>'+
  '<div class="mem-tabs">'+Object.entries({history:'会话历史',notes:'记忆',identity:'身份'}).map(([key,label])=>
   '<button data-a="mem:'+key+'" aria-pressed="'+(mem.tab===key)+'">'+label+'</button>').join('')+'</div>'+
  (mem.session?'<div class="bar"><button class="link" data-a="mem:back">'+I('back',14)+'返回列表</button>'+esc(agentNames[mem.agent]||'本机 Agent')+'</div>':
  '<div class="bar"><select id="memAgent" aria-label="筛选 Agent">'+options+'</select>'+ib('mem:reload','reset','刷新本机数据')+'</div>')+
  (filter?'<label class="mem-search">'+I('search',16)+'<input type="search" id="memQuery" aria-label="搜索会话" maxlength="128" placeholder="搜索任务名或结果" value="'+esc(mem.query)+'"></label>':'')+
  '<div class="scroll" id="memBody">'+memoryBody()+'</div></section>'
}
function memoryBody(){
 if(mem.error)return '<p role="alert">'+esc(mem.error)+'</p>'
 if(mem.loading)return '<p>正在读取…</p>'
 if(mem.tab==='history'){
  const detail=!!mem.session
  const items=mem.rows.slice(0,30).map((r,i)=>{
   const body='<b>'+esc(r.title)+'</b><p>'+esc(r.result||taskStates[r.phase])+'</p><small>'+esc(agentNames[r.agent]||'本机 Agent')+' · '+taskDate(r.time)+'</small>'
   if(!detail)return '<button class="mem-item" data-a="mem:open:'+i+'">'+body+'</button>'
   return '<div class="mem-item">'+body+'<div class="row">'+
    '<button class="link" data-a="mem:continue:'+i+'">继续任务</button>'+
    '<button class="link" data-a="mem:remember:'+i+'">记住</button>'+
    (taskRuns.some(x=>x.id===r.id)?'<button class="link" data-a="reviewRun:'+r.id+'">回放</button>':'')+'</div></div>'
  }).join('')
  return (items||'<p>'+(mem.query?'没有匹配的会话':'执行 /task 后，会话摘要会保存在本机。')+'</p>')+
   '<div class="bar">'+(mem.offset?'<button class="link" data-a="mem:prev">上一页</button>':'')+
   (mem.rows.length>30?'<button class="link" data-a="mem:next">下一页</button>':'')+'</div>'
 }
 const p=mem.profile
 if(!p)return ''
 const warning=p.mirrored?'':'<p role="alert">Markdown 副本未同步，请检查目录权限并刷新。</p>'
 if(mem.tab==='identity')return warning+'<div class="bar"><small>SOUL.md</small><button class="link" data-a="mem:soul">编辑</button></div>'+
  '<p class="mem-text">'+esc(p.identity)+'</p><small>执行时最多读取前 1000 字。</small>'
 return warning+'<div class="bar"><small>MEMORY.md · '+p.notes.length+' 条</small><div class="row">'+
  (mem.agent==='echo'&&modelUI.settings?.model?'<button class="link" data-a="model:extract">提炼记忆</button>':'')+
  '<button class="link" data-a="mem:add">'+I('plus',13)+'添加记忆</button></div></div>'+
  (p.notes.map((note,i)=>'<div class="mem-item"><p class="mem-text">'+esc(note.text)+'</p><small>来源 · '+esc(note.extracted?'记忆 Agent · 手动确认':note.title||'手动添加')+
   (note.source?' · '+esc(note.source):'')+'</small><div class="bar"><small>'+taskDate(note.updated)+'</small><div class="row">'+
   '<button class="link" data-a="mem:edit:'+i+'">编辑</button><button class="link" data-a="mem:forget:'+i+'">遗忘</button></div></div></div>').join('')||
   '<p>还没有记忆。可手动添加，或在会话详情里选择“记住”。</p>')+
  '<small>'+(mem.agent==='echo'?'模型聊天会附带 Echo 的记忆。':'仅供该 Agent 的本机任务参考。')+'最多读取最近 200 行、3000 字。</small>'
}
function paintMemory(){
 const body=$('#memBody')
 if(body){body.innerHTML=memoryBody();body.scrollTop=0}
}
async function loadMemory(redraw=true){
 clearTimeout(searchTimer)
 const seq=++mem.seq
 mem.loading=true;mem.error=''
 if(redraw)render()
 else paintMemory()
 try{
  await indexReady
  if(seq!==mem.seq)return
  const {tab,session,offset,agent,all,query}=mem
  const result=await memoryCall(tab!=='history'?{op:'profile',agent}:
   session?{op:'history',agent,session,offset}:{op:'search',agent:all?null:agent,query,offset})
  if(seq!==mem.seq)return
  if(tab==='history')mem.rows=result
  else mem.profile=result
 }catch(e){if(seq===mem.seq)mem.error='无法读取本机数据 · '+String(e)}
 if(seq===mem.seq){mem.loading=false;paintMemory()}
}
function openMemory(){
 mem.agent=profileFor(agentOwner())?agentOwner():taskForm?.content.agent||taskRuns.find(r=>r.owner===active)?.agent||agentFor(active)
 mem.all=mem.agent==='echo'
 mem.query='';mem.tab='history';mem.session=null;mem.offset=0
 return loadMemory()
}
function memoryEditor(action,index){
 const note=mem.profile?.notes[index],r=mem.rows[index],forget=action==='forget',soul=action==='soul'
 const op=({remember:'add',add:'add',edit:'edit',soul:'identity',forget:'forget'})[action]
 const request={op,agent:mem.agent}
 if(action==='edit'||forget)Object.assign(request,{id:note.id,version:note.version})
 if(soul)request.version=mem.profile.version
 if(action==='remember')request.source=r.id
 const initial=soul?mem.profile.identity:action==='remember'?r.title+'\n'+r.result:action==='add'?'':note.text
 const title=({add:'添加记忆',edit:'编辑记忆',forget:'遗忘这条记忆？',identity:'编辑身份'})[op]
 popup(title,'<form id="memoryEditor"><small>'+esc(agentNames[mem.agent]||'本机 Agent')+' · '+(forget?'原会话和回放仍保留':'保存在本机，请勿填写密码或密钥')+'</small>'+
  (forget?'<p class="mem-text">'+esc(initial)+'</p>':'<textarea id="memoryText" aria-label="'+title+'" required maxlength="'+(soul?4000:1000)+'">'+esc(initial)+'</textarea>')+
  '<p role="alert"></p><div class="bar"><button type="button" class="btn" data-a="dismiss">取消</button><button class="btn primary" type="submit">'+(forget?'确认遗忘':'保存')+'</button></div></form>')
 const form=$('#memoryEditor')
 form.querySelector('textarea')?.focus()
 form.onsubmit=async e=>{
  e.preventDefault()
  const submit=form.querySelector('[type="submit"]')
  if(submit.disabled)return
  submit.disabled=true
  try{
   if(!forget)request.text=form.querySelector('textarea').value.trim()
   const profile=await memoryCall(request)
   if(!form.isConnected||!modal.open)return
   modal.close()
   ++mem.seq
   Object.assign(mem,{profile,tab:soul?'identity':'notes',session:null,offset:0,loading:false,error:''})
   render()
  }catch(error){form.querySelector('[role="alert"]').textContent=String(error)}
  finally{submit.disabled=false}
 }
}
function memoryAction(key,index){
 if(['history','identity','notes','back'].includes(key)){
  mem.tab=key==='back'?'history':key;mem.session=null;mem.offset=0
 }else if(key==='open'){
  const r=mem.rows[index]
  mem.agent=r.agent;mem.session=r.session;mem.offset=0
 }else if(key==='continue'){
  if(taskForm)return notify('请先完成或取消当前任务表单')
  const r=mem.rows[index]
  if(isLive(active)||!profileFor(active))selectTab('new')
  return showTaskForm(r.title,r.kind,r)
 }else if(key==='next'||key==='prev'){
  mem.offset+=key==='next'?30:-30
 }else if(key!=='reload')return memoryEditor(key,index)
 return loadMemory()
}
document.addEventListener('change',e=>{
 if(e.target.id==='memQuery'&&mem.query!==e.target.value){mem.query=e.target.value;mem.offset=0;loadMemory(false);return}
 if(e.target.id!=='memAgent')return
 const key=e.target.value
 mem.all=key==='all'
 if(!mem.all)mem.agent=key
 mem.offset=0
 loadMemory()
})
document.addEventListener('input',e=>{
 if(e.target.id!=='memQuery')return
 mem.query=e.target.value;mem.offset=0
 ++mem.seq;clearTimeout(searchTimer)
 searchTimer=setTimeout(()=>loadMemory(false),150)
})
