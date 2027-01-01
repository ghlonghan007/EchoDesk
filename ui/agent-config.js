// Definitions contain only data. All renderers, commands and state sources are local.
const agentComponents={
 files:{command:'/文件',title:'文件管理',source:'workspace.files',pane:0,icon:'pages',render:()=>files()},
 execution:{command:'/进度',title:'执行详情',messages:'chat',source:'agent.runs',pane:3,icon:'checklist',render:()=>agentRuns()},
 memory:{command:'/记忆',title:'会话与记忆',source:'agent.memory',pane:4,icon:'clock',render:()=>memoryPane()},
 browser:{command:'/直播间',title:'抖音浏览器',source:'room.page',slot:'.lvPreview'},
 capture:{command:'/采集',title:'实时采集',source:'room.events',slot:'.lvCapture',requires:'browser'}
}
const agentPresets={
 echo:{name:'Echo',messages:'chat',instructions:'协助整理文件、分析问题和跟进任务。',state:['files','execution','memory']},
 live:{name:'直播副驾',messages:'live',instructions:'帮助主播准备话术和回答观众问题，无法核实的信息请标明。',state:['browser','capture']}
}
const agentProfiles=new Map()
let profileStorage=''
function parseAgent(raw){
 const fail=reason=>{throw Error(reason)}
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!['name','messages','instructions','state','commands'].includes(k)))fail('配置仅支持 name、messages、instructions、state 和 commands')
 const {name,messages,instructions,state}=raw
 if(typeof name!=='string'||!name.trim()||name.length>32||/[\u0000-\u001f]/.test(name))fail('请填写 1 至 32 字的名称')
 if(typeof instructions!=='string'||instructions.length>1000||instructions.includes('\0'))fail('角色说明最多 1000 字')
 if(!['chat','live'].includes(messages))fail('请选择普通对话或直播对话')
 if(!Array.isArray(state)||state.some(k=>typeof k!=='string'||!Object.hasOwn(agentComponents,k))||new Set(state).size!==state.length)fail('组件名称未知或重复')
 for(const key of state){
  const c=agentComponents[key]
  if(c.requires&&!state.includes(c.requires))fail(c.title+'需要'+agentComponents[c.requires].title)
  if(messages==='chat'&&c.slot)fail('浏览器组件需要直播对话')
  if(c.messages&&messages!==c.messages)fail(c.title+'需要普通对话的任务执行器')
 }
 if(messages==='live'&&state[0]!=='browser')fail('直播对话的第一个组件必须是浏览器')
 if(state.includes('capture')&&state[1]!=='capture')fail('实时采集应紧跟浏览器')
 const commands=Object.hasOwn(raw,'commands')?raw.commands:defaultCommands(state)
 if(!commands||typeof commands!=='object'||Array.isArray(commands)||Object.keys(commands).length>16)fail('commands 应为最多 16 个快捷指令的对象')
 for(const [command,to] of Object.entries(commands)){
  if(!/^\/[a-zA-Z0-9_一-龥-]{1,18}$/.test(command)||/^\/(task|tesk|compact|memory)$/i.test(command))fail('快捷指令请用 / 加名称，不能使用系统保留指令')
  if(!state.includes(to))fail(command+' 的目标组件未启用')
 }
 return {name:name.trim(),messages,instructions:instructions.trim(),state:[...state],commands:{...commands}}
}
function defaultCommands(state){
 return Object.fromEntries(state.map(k=>[agentComponents[k].command,k]))
}
function panelCommand(spec,text){
 const commands=spec?.commands||{}
 if(!Object.hasOwn(commands,text))return
 const key=commands[text]
 if(key==='memory'&&!mem.enabled){notify('本机记忆服务未启用');return null}
 return agentComponents[key]
}
function commandHints(spec){
 return Object.keys(spec.commands||{}).map(c=>'<button class="link" data-a="shortcut:'+c+'">'+esc(c)+'</button>').join('')

}
function loadProfiles(profile){
 const key='echo.agent-config.v1.'+(profile||'local')
 if(profileStorage===key)return
 for(const id of agentProfiles.keys())delete agentNames[id]
 agentProfiles.clear()
 profileStorage=key
 try{
  const rows=JSON.parse(localStorage.getItem(key)||'[]')
  if(!Array.isArray(rows))throw Error()
  const profiles=new Map()
  for(const {id,config} of rows){
   if(typeof id!=='string'||!/^agent-[a-f0-9]{32}$/.test(id)||profiles.has(id))throw Error()
   profiles.set(id,parseAgent(config))
  }
  for(const [id,agent] of profiles){
   agentProfiles.set(id,agent)
   agentNames[id]=agent.name
  }
 }catch{profileStorage=null;notify('本机 Agent 配置损坏，已暂停写入，原配置保留。')}
}
function saveProfile(config,id){
 if(!profileStorage)throw Error('配置存储不可用')
 const agent=parseAgent(config)
 if(Object.entries(agentNames).some(([k,v])=>k!==id&&v===agent.name)||agent.name===agentPresets.live.name)throw Error('该名称已使用，请换一个名称')
 if(id&&(tabs.includes(id)||taskForm?.thread===id||activeRun?.owner===id))throw Error('请先关闭该 Agent 的标签并结束相关任务')
 if(!id)id='agent-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
 if(agentProfiles.has(id)&&agentProfiles.get(id).messages!==agent.messages)throw Error('修改对话方式请使用复制，保留原 Agent 的任务和记忆')
 const next=new Map(agentProfiles).set(id,agent)
 localStorage.setItem(profileStorage,JSON.stringify([...next].map(([id,config])=>({id,config}))))
 agentProfiles.set(id,agent)
 agentNames[id]=agent.name
 return id
}
const profileFor=key=>agentProfiles.get(key)
const isLiveChat=key=>key==='live'||profileFor(key)?.messages==='live'
const liveKey=()=>tabs.find(isLiveChat)||'live'
const agentOwner=()=>active==='liveRoom'?liveKey():active
const liveConfig=()=>profileFor(liveKey())||agentPresets.live
const hasComponent=(key,name)=>profileFor(key)?.state.includes(name)??true
function agentRuns(){
 const runs=taskRuns.filter(r=>r.owner===active)
 return '<div class="treehead row"><b class="grow">执行详情</b>'+ib('execution','plus','新建任务')+'</div><div class="scroll tree">'+
  (runs.map(r=>'<button class="lineitem" data-a="viewRun:'+r.id+'"><span class="grow cut">'+esc(r.title)+'</span>'+taskStatus(r)+'</button>').join('')||'<p class="hint">输入 /task 执行任务后，可在这里查看步骤和结果。</p>')+'</div>'
}
function agentPanes(key){
 return (profileFor(key)?.state||[]).map(k=>agentComponents[k]).filter(c=>c.pane!=null&&(c.pane!==4||mem.enabled))
}
function agentSideLinks(){
 return [...agentProfiles].map(([id,a])=>nav('tab:'+id,a.messages==='live'?'pulse':'spark',esc(a.name),active===id||active==='liveRoom'&&liveKey()===id)).join('')
}
function agentCatalog(){
 const cards=[['echo',agentPresets.echo],['live',agentPresets.live],...agentProfiles]
 return '<div class="bar"><h1>Agent</h1><button class="btn primary" data-a="createAgent">'+I('plus',14)+'新建 Agent</button></div>'+
  '<p class="meta">选择对话方式和右侧组件。配置保存在这台设备上。</p><div class="acList">'+cards.map(([id,a])=>{
   const route=id==='echo'?'tab:new':id==='live'?'liveAgent':'tab:'+id
   return '<div class="acRow"><button data-a="'+route+'">'+I(a.messages==='live'?'pulse':'spark',18)+'<span><b>'+esc(a.name)+'</b><small>'+ (a.state.map(k=>agentComponents[k].title).join(' · ')||'仅聊天')+'</small></span></button>'+
   (agentProfiles.has(id)?'<button class="link" data-a="editAgent:'+id+'">编辑</button>':'')+ib('cloneAgent:'+id,'copy','复制为新 Agent')+'</div>'
  }).join('')+'</div>'
}
function agentEditor(id,edit=false){
 const source=profileFor(id)||agentPresets[id]||agentPresets.echo
 let config={...source,name:edit?source.name:id?source.name+' 副本':''}
 popup(edit?'编辑 Agent':'新建 Agent','<form id="acForm" class="model-form">'+
  '<div class="acFields"><label>名称<input id="acName" maxlength="32" placeholder="例如，合同审阅助手"></label>'+
  '<label>对话方式<select id="acMode"><option value="chat">普通对话</option><option value="live">直播对话</option></select></label>'+
  '<label>角色说明<textarea id="acPrompt" maxlength="1000"></textarea></label>'+
  '<div><b>右侧组件</b><div id="acOptions"></div></div><small id="acInfo"></small></div>'+
  '<textarea id="acJson" aria-label="Agent JSON 配置" spellcheck="false" hidden></textarea>'+
  '<div role="alert"></div><div class="bar"><button class="link" type="button" id="acToggle">编辑 JSON</button><div class="row"><button type="button" class="btn" data-a="dismiss">取消</button>'+
  '<button type="submit" class="btn primary">'+(edit?'保存配置':'创建 Agent')+'</button></div></div></form>')
 const form=$('#acForm'),raw=$('#acJson'),fields=form.querySelector('.acFields'),err=form.querySelector('[role=alert]')
 function paint(){
  $('#acName').value=config.name;$('#acMode').value=config.messages;$('#acPrompt').value=config.instructions
  const live=config.messages==='live'
  const keys=live?[...new Set(['browser','capture',...config.state,'files','memory'])]:[...new Set([...config.state,...agentPresets.echo.state])]
  $('#acOptions').innerHTML=keys.map(k=>'<label><input type="checkbox" value="'+k+'" '+(config.state.includes(k)?'checked ':'')+(k==='browser'?'disabled':'')+'>'+agentComponents[k].title+'</label>').join('')
  $('#acInfo').textContent=live?'共用 Echo 抖音登录环境，同一时间仅打开一个浏览器 Agent。启用模型后仅发送角色说明和手动对话。':'首个组件默认打开。文件树使用工作区示例数据。模型聊天使用角色说明和本会话，不自动发送右栏数据。'
 }
 function read(){
  if(!raw.hidden)return JSON.parse(raw.value)
  const state=[...form.querySelectorAll('#acOptions input:checked')].map(i=>i.value)
  const commands=Object.fromEntries(Object.entries(config.commands||defaultCommands(config.state)).filter(([,target])=>state.includes(target)))
  for(const key of state)if(!config.state.includes(key))commands[agentComponents[key].command]??=key
  return {name:$('#acName').value,messages:$('#acMode').value,instructions:$('#acPrompt').value,state,commands}
 }
 $('#acMode').onchange=()=>{
  const preset=agentPresets[$('#acMode').value==='live'?'live':'echo']
  const current=$('#acPrompt').value
  config={...preset,name:$('#acName').value,instructions:Object.values(agentPresets).some(a=>a.instructions===current)?preset.instructions:current};paint()
 }
 $('#acToggle').onclick=()=>{
  try{
   err.textContent=''
   if(raw.hidden)raw.value=JSON.stringify(read(),null,2)
   else{config=parseAgent(read());paint()}
   fields.hidden=!fields.hidden;raw.hidden=!raw.hidden
   $('#acToggle').textContent=raw.hidden?'编辑 JSON':'返回表单'
  }catch(e){err.textContent=e.message}
 }
 form.onsubmit=e=>{
  e.preventDefault()
  try{
   const key=saveProfile(read(),edit?id:null)
   modal.close();render();jump(key)
  }catch(error){err.textContent=error.message}
 }
 paint();$('#acMode').disabled=edit;$('#acName').focus()
}
function agentModelRequest(profile,text,history,summary=null){
 return {op:'agentChat',role:profile.name,instructions:profile.instructions,text,history,summary}
}
