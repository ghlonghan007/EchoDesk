// AG-UI activities are rendered locally in the originating conversation.
// Only text summaries and the event timeline enter history, never tool payloads.
const taskKinds={report:'汇总销售额 · 示例',sheet:'填写 Excel 单元格',window:'操作应用窗口',chrome:'回放 Chrome 程序'}
const taskStates={starting:'准备中',running:'执行中',paused:'已暂停',completed:'已完成',failed:'失败',stopped:'已停止',taken:'已接管',interrupted:'已中断'}
let taskForm=null,taskRuns=[],activeRun=null,dockRun=null,taskStorage='',taskClosing=false
const taskDelay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const taskCommand=/^\/?t[ae]sk(?:\s+([\s\S]*))?$/i
const exportable=r=>r.sheet&&r.kind==='sheet'&&['completed','taken'].includes(r.phase)
const taskEntry=()=>nav('execution','checklist','新建任务',false,'<small>/task</small>')
const taskTime=ms=>new Date(ms).toLocaleTimeString('zh-CN',{hour12:false})
const taskDate=ms=>new Date(ms).toLocaleDateString('zh-CN')+' '+taskTime(ms)
const runBusy=r=>['starting','running','paused'].includes(r.phase)
const taskStatus=r=>'<span class="task-state '+r.phase+'">'+taskStates[r.phase]+'</span>'
function restoreTaskRuns(profile){
 taskStorage='echo.tasks.v1.'+(profile||'local')
 try{
  const saved=JSON.parse(localStorage.getItem(taskStorage)||'[]')
  taskRuns=saved.filter(r=>r&&/^r\d+$/.test(r.id)&&Object.hasOwn(taskKinds,r.kind)&&Object.hasOwn(taskStates,r.phase)&&Array.isArray(r.events))
  for(const r of taskRuns)if(runBusy(r)){
   interruptToolCall(r,'interrupted')
   r.phase='interrupted'
   r.result='上次会话已结束，任务未继续。'
   r.events.push({time:Date.now(),text:r.result})
  }
  persistRuns()
 }catch{taskRuns=[]}
}
function persistRuns(){
 if(!taskStorage)return
 const records=taskRuns.map(({id,owner,agent,session,kind,title,time,events,phase,result})=>({id,owner,agent,session,kind,title,time,events,phase,result}))
 try{localStorage.setItem(taskStorage,JSON.stringify(records))}
 catch{notify('本地空间不足，本次记录仅在当前会话有效')}
}
function taskHistory(){
 return taskRuns.map(r=>'<button class="lineitem" data-a="viewRun:'+r.id+'">'+I('bolt',15)+
 '<span class="grow cut">'+esc(r.title)+'<small> · '+taskDate(r.time)+'</small></span>'+taskStatus(r)+'</button>').join('')
}
function taskMessage(r){
 const output=exportable(r)&&dockRun!==r?
  '<button class="btn" data-a="exportRun:'+r.id+'">'+I('download',14)+'导出副本</button>':''
 return '<section class="task-reply" id="reply-'+r.id+'"><div class="request">'+esc(r.title)+'</div><div class="row task-author">'+glyph+
 (mem.enabled?esc(agentNames[r.agent]||'Echo')+' · ':'')+'本地子 Agent'+taskStatus(r)+'</div>'+agentFlow(r)+'<p>'+esc(r.result||r.step||'正在准备任务…')+'</p><div class="row">'+
 '<button class="link" data-a="'+(runBusy(r)?'viewRun:':'reviewRun:')+r.id+'">'+(runBusy(r)?'查看执行':'查看回放')+I('right',14)+'</button>'+output+'</div></section>'
}
function chatTasks(){
 const form=taskForm?.thread===active
 const replies=taskRuns.filter(r=>r.owner===active).slice(0,10).reverse()
 const session=currentChat(),turns=session.turns
 return replies.concat(turns).sort((a,b)=>a.time-b.time).map(t=>t.question!==undefined?modelMessage(t):taskMessage(t)).join('')+sessionInfo(session)+(form?renderTaskForm(taskForm):'')
}
function selectedOption(value,label,current){
 return '<option value="'+esc(value)+'" '+(String(current)===String(value)?'selected':'')+'>'+esc(label)+'</option>'
}
function programSteps(program,inputs={}){
 if(!program)return []
 return program.steps.trim().split('\n').map(line=>{
  const match=/^(click|highlight|fill|wait)\s+(.+)$/.exec(line.trim())
  if(!match)throw Error('无法读取程序步骤')
  const [,action,target]=match,parts=target.split('|')
  if(action==='wait')return {action,ms:Number(target),label:'等待 '+target+' 毫秒'}
  const selector=action==='fill'?parts.shift().trim():target
  const value=action==='fill'?parts.join('|').trim():''
  const key=/^\{\{(input\d+)\}\}$/.exec(value)?.[1]
  return {action,selector,key,value:key?inputs[key]:value,label:({click:'点击',highlight:'定位',fill:'填写'})[action]+'控件'}
 })
}
function renderTaskForm(activity){
 const f=activity.content
 const options=Object.entries(taskKinds).map(([k,v])=>selectedOption(k,v,f.kind)).join('')
 let fields='',note='',ready=true
 if(f.kind==='sheet'){
  fields='<div class="task-line"><label class="file-pick">'+I('file',15)+'<span class="cut">'+esc(f.source?.file||'销售示例.xlsx')+'</span><input type="file" id="taskFile" accept=".xlsx" aria-label="选择工作簿"></label></div>'
  if(f.source?.tabs.length>1)fields+='<label>工作表<select id="taskTab">'+f.source.tabs.map((t,i)=>selectedOption(i,t.name,f.tab)).join('')+'</select></label>'
  fields+='<div class="task-line"><label>单元格<input id="taskCell" maxlength="4" value="'+esc(f.cell)+'"></label><label>填写内容<input id="taskValue" autocomplete="off" maxlength="1024" value="'+esc(f.value)+'" placeholder="输入新值"></label></div>'
  ready=!f.fileFailed
  note='只编辑副本。点击文件名可选择其他工作簿。'
 }else if(f.kind==='window'){
  fields='<label>目标窗口<select id="taskWindow">'+selectedOption('','请选择窗口',f.windowKey)+
   f.windows.map(w=>selectedOption(w.id,w.app+' · '+w.title,f.windowKey)).join('')+
   selectedOption('system','使用系统窗口选择器',f.windowKey)+'</select></label>'
  note='开始后显示实时画面。操作前还需确认具体控件。'
  ready=!!f.windowKey
 }else if(f.kind==='chrome'){
  const program=f.programs[f.programIndex]
  fields='<label>已录制程序<select id="taskProgram">'+selectedOption('','请选择程序',f.programIndex)+
    f.programs.map((p,i)=>selectedOption(i,p.name,f.programIndex)).join('')+'</select></label>'
  if(program){
   fields+='<small class="scope-label">'+esc(program.scope)+'</small><pre>'+esc(program.steps)+'</pre>'
   for(const key of new Set(programSteps(program).map(s=>s.key).filter(Boolean))){
    fields+='<label>'+key+'<input id="taskParam'+key+'" autocomplete="off" data-task-param="'+key+'" maxlength="4096" value="'+esc(f.inputs[key]||'')+'"></label>'
   }
  }
  note=f.programs.length?'开始后请配对当前标签页。点击和填写可能提交数据。':'暂无网页程序。可从工作区选项打开独立小窗录制。'
  ready=!!program
 }else note='从本地示例工作簿读取明细，按数量和单价计算销售额。'
 return '<section class="task-card" id="taskForm" aria-label="新建任务"><div class="bar"><h2 class="row">'+I('checklist',17)+'新建任务</h2>'+ib('cancelForm','x','取消创建')+'</div>'+
  '<label>任务名称<input id="taskTitle" maxlength="96" value="'+esc(f.title)+'" placeholder="'+esc(taskKinds[f.kind])+'"></label>'+
  '<label>执行操作<select id="taskKind">'+options+'</select></label>'+fields+
  (f.kind==='report'?'':'<label class="capture-opt"><input type="checkbox" id="saveFrames" '+(f.saveFrames?'checked':'')+'>保存回放画面到本机（可能含敏感信息）</label>')+
  '<small>'+(f.loading?'正在读取…':esc(note))+'</small><div class="form-error" role="alert">'+esc(f.error)+'</div>'+
  '<div class="bar task-submit"><span class="row">'+I('desk',15)+(mem.enabled?(f.session?'继续会话 · '+esc(agentNames[f.agent]):'<select id="taskAgent" aria-label="执行 Agent" '+(profileFor(active)?'disabled':'')+'>'+agentOptions(f.agent)+'</select>'):'本机执行')+'</span><button class="btn primary" data-a="startTask" '+(f.loading||!ready||activeRun||taskClosing?'disabled':'')+'>'+I('play',14)+'开始执行</button></div></section>'
}
function scrollToTask(){const root=$('.thread');if(root)root.scrollTop=root.scrollHeight}
function showTaskForm(title='',kind='report',resume=null){
 if(activeRun||taskClosing){notify('请先完成或停止当前任务');return}
 if(dockRun)hideRun()
 if(isFile(active)||isLive(active))selectTab('new')
 right=false
 taskForm={type:'ACTIVITY_SNAPSHOT',messageId:'form-'+Date.now(),activityType:'echo.task',thread:active,
  content:{kind,agent:resume?.agent||agentFor(active),session:resume?.session||null,title:title.slice(0,96),cell:'C2',value:'',tab:0,windows:[],windowKey:'',programs:[],programIndex:'',inputs:{},error:''}}
 render()
 scrollToTask()
 if(kind!=='report')setTaskKind(kind)
}
function refreshTaskForm(){
 if(taskForm?.thread!==active)return
 const form=$('#taskForm')
 if(form)form.outerHTML=renderTaskForm(taskForm)
 scrollToTask()
}
async function setTaskKind(kind){
 if(!taskForm||!Object.hasOwn(taskKinds,kind))return
 if(taskForm.content.kind==='window'&&kind!=='window')invoke('native_window',{op:'forget'}).catch(()=>{})
 const f=taskForm.content={...taskForm.content,kind,saveFrames:false,error:'',source:null,fileFailed:false,tab:0,windowKey:'',programIndex:'',inputs:{},value:'',loading:['window','chrome'].includes(kind)}
 refreshTaskForm()
 try{
  if(kind==='window'){
   const result=await invoke('native_window',{op:'list'})
   if(taskForm?.content!==f)return
   f.windows=result.items||[]
   if(result.system||!f.windows.length)f.windowKey='system'
  }
  if(kind==='chrome'){
   const result=await invoke('recordings',{reveal:false})
   f.programs=result.files.map(x=>x.program).filter(p=>p&&/^https?:/.test(p.scope))
  }
 }catch(e){f.error=String(e)}
 finally{f.loading=false;if(taskForm?.content===f)refreshTaskForm()}
}
async function loadTaskSheet(file){
 if(!file||!taskForm)return
 const f=taskForm.content
 f.loading=true;f.error='';f.source=null;f.saveFrames=false;f.tab=0;f.fileFailed=true
 refreshTaskForm()
 try{
  if(!/\.xlsx$/i.test(file.name)||file.size>5*1024*1024)throw Error('请选择不超过 5 MB 的 .xlsx')
  const data=await new Promise((resolve,reject)=>{
   const reader=new FileReader()
   reader.onload=()=>resolve(reader.result.split(',')[1])
   reader.onerror=()=>reject(Error('无法读取文件'))
   reader.readAsDataURL(file)
  })
  const parts=await invoke('sheet_open',{data}),tabs=sheetChoices(parts)
  if(!tabs.length)throw Error('工作簿没有可用的工作表')
  f.source={file:file.name,data,parts,tabs}
  f.fileFailed=false
 }catch(e){f.error=String(e)}
 finally{f.loading=false;if(taskForm?.content===f)refreshTaskForm()}
}
document.addEventListener('input',e=>{
 const f=taskForm?.content,t=e.target
 if(!f)return
 if(t.id==='taskTitle')f.title=t.value
 if(t.id==='taskCell')f.cell=t.value.toUpperCase()
 if(t.id==='taskValue')f.value=t.value
 if(t.dataset.taskParam)f.inputs[t.dataset.taskParam]=t.value
})
document.addEventListener('change',e=>{
 const t=e.target,f=taskForm?.content
 if(t.id==='runControlChoice')return chooseRunControl(t.value)
 if(!f)return
 if(t.id==='saveFrames')f.saveFrames=t.checked
 if(t.id==='taskAgent'&&!f.session)f.agent=t.value
 if(t.id==='taskKind')setTaskKind(t.value)
 if(t.id==='taskWindow'){f.saveFrames=false;f.windowKey=t.value;refreshTaskForm()}
 if(t.id==='taskFile')loadTaskSheet(t.files[0])
 if(t.id==='taskTab')f.tab=Number(t.value)
 if(t.id==='taskProgram'){f.saveFrames=false;f.programIndex=t.value;f.inputs={};refreshTaskForm()}
})

async function startTask(){
 if(!taskForm||taskForm.thread!==active||activeRun||taskClosing)return
 const f=taskForm.content
 if(f.loading||f.fileFailed)return
 try{
  if(f.kind==='sheet'&&(!validCell(f.cell)||!f.value||/[\x00-\x1f]/.test(f.value)))throw Error('请输入 A1 至 Z500 的单元格和单行内容。')
  if(f.kind==='window'&&!f.windowKey)throw Error('请选择目标窗口。')
  const program=f.programs[f.programIndex],steps=programSteps(program,f.inputs)
  if(f.kind==='chrome'&&(!program||!steps.length||steps.some(s=>s.key&&!s.value)))throw Error('请选择程序并填写所需参数。')
  const form=$('#taskForm')
  form.inert=true
  const context=await taskContext(f)
  form.inert=false
  if(taskForm?.content!==f||taskForm.thread!==active||activeRun)return
  const worker=createTaskAgent()
  const time=Date.now()
  const r={id:'r'+time,owner:active,agent:f.agent,session:f.session||'r'+time,kind:f.kind,title:f.title.trim()||taskKinds[f.kind],time,phase:'starting',result:'',events:[],
   worker,config:f,steps,preview:'',step:'',index:0}
  activeRun=r
  taskForm=null
  taskRuns.unshift(r)
  taskRuns=taskRuns.slice(0,100)
  beginFrames(r)
  // Demo previews can be discarded. A working copy stays available for export.
  for(const older of taskRuns.slice(1))if(older.kind==='report')older.sheet=null
  worker.onmessage=({data})=>receiveTaskEvent(r,data)
  worker.onerror=e=>{e.preventDefault();finishRun(r,'failed','无法运行本地子 Agent。')}
  logTask(r,'已创建本地子 Agent')
  showRun(r.id)
  scrollToTask()
  worker.postMessage({type:'start',runId:r.id,threadId:r.session,context,spec:{kind:r.kind,cell:f.cell,steps:steps.map(s=>s.label)}})
  r.watchdog=setTimeout(()=>{if(activeRun===r&&r.phase==='starting')finishRun(r,'failed','子 Agent 启动超时。')},8000)
 }catch(e){f.error=String(e.message||e);refreshTaskForm()}
}
function logTask(r,text,kind='info',callId){
 r.events.push({text,time:Date.now(),kind,callId})
 persistRuns()
 if(dockRun===r)paintTaskLog(r)
}
function paintTaskLog(r){
 const list=$('#runLog')
 if(!list)return
 const nearEnd=list.scrollHeight-list.scrollTop-list.clientHeight<45
 list.innerHTML=r.events.map(event=>'<div class="run-entry '+(event.kind==='error'?'bad':event.kind==='done'?'good':'')+'"><time>'+taskTime(event.time)+'</time>'+I(event.kind==='done'?'check':event.kind==='error'?'x':'pulse',13)+'<span>'+esc(event.text)+'</span></div>').join('')
 if(nearEnd)list.scrollTop=list.scrollHeight
}
function showRun(id){
 const r=taskRuns.find(x=>x.id===id)
 if(!r)return
 if(activeRun===r&&dockRun===r)return
 if(activeRun&&r!==activeRun){notify('请先完成当前任务再查看其他日志');return}
 right=false
 dockRun=r
 const dock=$('#taskDock')
 dock.hidden=false
 document.body.classList.add('task-open')
 dock.innerHTML='<div class="top run-heading" data-tauri-drag-region>'+I('pulse',16)+'<b class="grow cut">'+esc(r.title)+'</b><span id="runState"></span>'+ib('hideRun','panel','收起执行区')+'</div>'+
 '<div id="runView"></div><div id="runInteraction"></div><div id="runActions" class="bar"></div>'+
 '<div class="run-log-head row">'+I('log',15)+'执行日志</div><div id="runLog" class="scroll" role="log"></div>'
 paintView(r)
 paintActions(r)
 paintTaskLog(r)
 render()
}
function hideRun(redraw=true){
 if(activeRun)return
 dockRun=null
 document.body.classList.remove('task-open')
 $('#taskDock').hidden=true
 $('#taskDock').replaceChildren()
 if(redraw)render()
}
function paintActions(r){
 if(dockRun!==r)return
 const message=$('#reply-'+r.id)
 if(message)message.outerHTML=taskMessage(r)
 $('#runState').innerHTML=taskStatus(r)
 $('#taskDock [data-a="hideRun"]').hidden=runBusy(r)
 const paused=r.phase==='paused'
 $('#runActions').innerHTML=runBusy(r)?
  '<span class="cut grow">'+esc(r.step||'启动子 Agent')+'</span><button class="btn" data-a="pauseRun">'+(paused?'继续':'暂停')+'</button><button class="btn" data-a="stopRun">停止</button><button class="btn primary" data-a="takeRun">接管</button>':
  '<span class="cut grow" title="'+esc(r.result)+'">'+esc(r.result)+'</span>'+(exportable(r)?'<button class="btn" data-a="exportRun:'+r.id+'">导出副本</button>':'')
}
function paintView(r){
 if(dockRun!==r)return
 const root=$('#runView')
 if(r.frame){
  if(!root.querySelector('img'))root.innerHTML='<img alt="应用窗口实时画面">'
  root.querySelector('img').src=r.frame
 }else if(r.sheet){
  const view=sheetViewport(r)
  root.innerHTML=sheetMarkup(view,r.phase==='taken'&&r.kind==='sheet'?r.sheet:null)
  if(activeRun===r)captureFrame(r,{view})
 }else root.innerHTML='<div class="run-empty">'+I(runBusy(r)?'desk':'log',26)+'<span>'+esc(runBusy(r)?r.preview||'正在连接执行环境…':r.result)+'</span></div>'
}
function sheetViewport(r){
  const sheet=r.sheet
  const ref=r.focus||'A1',start=Math.min(22,Math.max(1,columnNumber(ref)-2)),row=Math.min(495,Math.max(1,+ref.slice(1)-2))
  const cols=Array.from({length:5},(_,i)=>String.fromCharCode(64+start+i))
  const values=Array.from({length:6},(_,i)=>cols.map(c=>{
   const key=c+(row+i)
   return sheet.changes.get(key)??sheet.cells.get(key)?.value??''
  }))
  return {cols,row,values,name:sheet.name,focus:r.focus,amount:r.amount}
}
function sheetMarkup({cols,row,values,name,focus,amount},editable){
  const lines=values.map((cells,i)=>'<tr><th>'+esc(row+i)+'</th>'+cols.map((c,j)=>{
   const key=c+(row+i),value=cells[j]
   const manual=editable&&!editable.locked.has(key)
   const content=manual?'<button class="sheet-manual" aria-label="编辑 '+key+'" data-a="manualCell:'+key+'">'+esc(value)+'</button>':esc(value)
   return '<td class="'+(focus===key?'marked':'')+'">'+content+'</td>'
  }).join('')+'</tr>').join('')
  return '<div class="run-sheet"><div class="bar">'+I('grid',15)+'<b class="grow cut">'+esc(name)+'</b><span>工作副本</span></div><table><thead><tr><th></th>'+cols.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+lines+'</tbody></table>'+(amount?'<div class="sales-total">合计　¥'+esc(amount)+'</div>':'')+'</div>'
}
function requireRun(r){
 if(activeRun!==r)throw Error('任务已结束')
}
async function checkpoint(r){
 requireRun(r)
 while(r.phase==='paused'){await taskDelay(80);requireRun(r)}
}
function pauseRun(){
 const r=activeRun
 if(!r)return
 const paused=r.phase!=='paused'
 r.phase=paused?'paused':'running'
 r.worker.postMessage({type:paused?'pause':'resume'})
 $('#runInteraction').inert=paused
 logTask(r,paused?'已暂停后续操作':'继续执行')
 paintActions(r)
 render()
}
async function receiveTaskEvent(r,event){
 if(activeRun!==r||event.runId!==r.id||event.threadId!==r.session)return
 if(event.type==='RUN_STARTED'){
  clearTimeout(r.watchdog)
  if(r.phase==='starting')r.phase='running'
  if(event.loaded)logTask(r,'已加载 '+agentNames[r.agent]+' 身份 · '+event.loaded.notes+' 条记忆 · '+event.loaded.recent+' 次历史'+(event.loaded.truncated?'（已裁剪）':''))
  logTask(r,'开始执行 · '+taskKinds[r.kind])
 }else if(event.type==='STEP_STARTED'){
  r.step=event.stepName
  logTask(r,r.step,'step',event.callId)
 }else if(event.type==='STEP_FINISHED'){
  const line=r.events.find(e=>e.kind==='step'&&e.callId===event.callId)
  if(line){line.kind='done';persistRuns();paintTaskLog(r)}
 }else if(event.type==='RUN_FINISHED')return finishRun(r,'completed',event.result.summary)
 else if(event.type==='RUN_ERROR')return finishRun(r,'failed',event.message)
 else if(event.type==='CUSTOM'&&event.name==='echo.tool'){
  const {tool,args,callId}=event.value
  const step=r.events.findLast(e=>e.kind==='step'&&e.callId===callId)
  if(!step||step.call)return
  try{
   await checkpoint(r)
   const call=beginToolCall(r,step,tool,args)
   const result=await runTool(r,tool,args)
   if(activeRun!==r)return
   endToolCall(r,call,'completed',callOutput(r,tool,result))
   r.worker.postMessage({type:'reply',callId,result})
  }catch(e){
   if(activeRun!==r)return
   endToolCall(r,step.call,'failed','调用失败，请查看执行日志')
   r.worker.postMessage({type:'reply',callId,error:String(e.message||e)})
  }
  persistRuns()
  paintActions(r)
  return
 }
 paintActions(r)
}
async function finishRun(r,phase,message){
 if(!r||activeRun!==r)return
 activeRun=null
 taskClosing=true
 saveFramesForReplay(r)
 clearTimeout(r.watchdog)
 r.worker.terminate()
 r.worker=null
 interruptToolCall(r,phase)
 r.phase=phase
 r.result=message
 indexTasks([r])
 if(phase==='taken'&&r.kind==='sheet'&&r.sheet){
  r.focus=r.config.cell
  r.result='已停止自动填写。点右侧单元格可手动修改副本。'
 }
 r.confirm?.reject(Error('已取消'))
 r.confirm=null
 $('#runInteraction').replaceChildren()
 logTask(r,r.result,phase==='failed'?'error':phase==='completed'?'done':'info')
 paintActions(r)
 try{
  if(r.kind==='window'){
   await invoke('native_window',{op:'cancel'})
   await invoke('native_window',{op:'reset'})
  }else if(r.kind==='chrome')await invoke('stop_chrome')
 }catch{logTask(r,'请确认原应用已断开连接。','error')}
 if(r.frame)URL.revokeObjectURL(r.frame)
 r.frame=null
 r.config=null;r.steps=null;r.controls=null
 r.preview=''
 if(phase!=='completed'&&phase!=='taken')r.sheet=null
 if(r.sheet){
  // The parsed worksheet DOM is only needed for creating an edited copy.
  if(r.kind==='report'){r.sheet.data=null;r.sheet.xml=null;r.sheet.body=null}
  for(const cell of r.sheet.cells.values())delete cell.node
 }
 taskClosing=false
 paintView(r)
 render()
 if(active===r.owner)scrollToTask()
}
function editRunCell(key){
 const r=dockRun
 if(!r?.sheet||r.phase!=='taken'||r.kind!=='sheet'||!validCell(key)||r.sheet.locked.has(key))return
 const current=r.sheet.changes.get(key)??r.sheet.cells.get(key)?.value??''
 const input=document.createElement('input')
 input.id='manualCellValue'
 input.maxLength=1024
 input.value=current
 input.autocomplete='off'
 input.setAttribute('aria-label','编辑 '+key)
 const button=$('[data-a="manualCell:'+key+'"]')
 if(!button)return
 let cancelled=false
 input.onkeydown=e=>{
  if(e.isComposing)return
  if(e.key==='Escape'||e.key==='Enter'){
   e.preventDefault()
   cancelled=e.key==='Escape'
   input.blur()
  }
 }
 input.onblur=()=>{
  if(!cancelled&&input.value!==current&&!/[\x00-\x1f]/.test(input.value)){
   r.sheet.changes.set(key,input.value)
   logTask(r,'手动修改 '+key,'done')
  }
  button.textContent=r.sheet.changes.get(key)??current
  input.replaceWith(button)
 }
 button.replaceWith(input)
 input.focus()
 input.select()
}
async function exportRun(id){
 const r=taskRuns.find(x=>x.id===id)
 if(!r||!exportable(r))return
 const {data,key}=r.sheet
 const name=await invoke('sheet_export',{data,key,xml:patchedXML(r.sheet)})
 logTask(r,'已导出副本 · '+name,'done')
 notify('已保存至下载目录 · '+name)
}

async function openTaskSheet(r){
 let source=r.config.source
 if(!source){
  const data=await invoke('sheet_demo')
  await checkpoint(r)
  const parts=await invoke('sheet_open',{data})
  source={file:'销售示例.xlsx',data,parts,tabs:sheetChoices(parts)}
 }
 await checkpoint(r)
 r.sheet=readSheet(source,source.tabs[r.config.tab])
 paintView(r)
}
async function runTool(r,tool,args){
 const f=r.config
 if(r.kind==='sheet'||r.kind==='report'){
  if(tool==='openSheet')return openTaskSheet(r)
  const sheet=r.sheet
  if(r.kind==='report'){
   if(tool==='salesRows'){
    r.focus='C2'
    paintView(r)
    const rows=[]
    for(let i=2;i<=500;i++){
     const quantity=sheet.cells.get('C'+i),price=sheet.cells.get('D'+i)
     if(!quantity||!price)continue
     if(!decimal(quantity.value)||!decimal(price.value))throw Error('销售明细格式不正确')
     rows.push({quantity:Number(quantity.value),price:Number(price.value)})
    }
    if(!rows.length)throw Error('未找到销售明细')
    return rows
   }
   if(tool==='report'){r.amount=args.amount;r.focus='';paintView(r);return}
  }else{
   if(!validCell(f.cell)||sheet.locked.has(f.cell))throw Error('该单元格不可填写，请检查公式、合并或保护设置。')
   if(tool==='locate'){r.focus=f.cell;paintView(r);return}
   if(tool==='write'){sheet.changes.set(f.cell,f.value);paintView(r);return}
   if(tool==='verify'){
    const xml=patchedXML(sheet)
    const check=readSheet({parts:{[sheet.key]:xml}},sheet)
    if(check.cells.get(f.cell)?.value!==f.value)throw Error('工作表内容核对失败。')
    return
   }
  }
 }else if(r.kind==='window'){
  if(tool==='connectWindow'){
   const result=await invoke('native_window',f.windowKey==='system'?{op:'pick'}:{op:'select',key:Number(f.windowKey)})
   requireRun(r)
   if(!result.selected)throw Error('未选择共享窗口')
   return connectTaskFrame(r,true)
  }
  if(tool==='inspect'){
   const result=await invoke('native_control',{action:'inspect',origin:r.origin})
   requireRun(r)
   if(!result.controls.length)throw Error('未找到可用的窗口控件，已结束共享。')
   r.controls=result.controls
   return
  }
  if(tool==='control'){
   const choice=await new Promise((resolve,reject)=>{
    r.confirm={resolve,reject}
    $('#runInteraction').innerHTML='<select id="runControlChoice" aria-label="选择窗口控件"><option value="">请选择控件</option>'+
     r.controls.map(c=>selectedOption(c.id,(c.action==='click'?'点击':'填写')+' · '+c.label,'')).join('')+
     '</select><div id="runControlAction"></div><small>只执行一次，可能修改或提交原应用的数据。</small>'
   })
   await checkpoint(r)
   await invoke('native_control',{origin:r.origin,action:choice.item.action,id:choice.item.id,value:choice.value})
   return choice.item.action
  }
 }else if(r.kind==='chrome'){
  if(tool==='pair'){
   const code=await invoke('pair_chrome')
   if(activeRun!==r){
    if(!activeRun)await invoke('stop_chrome')
    return
   }
   r.preview='在目标标签页打开 Echo 扩展并输入配对码'
   paintView(r)
   $('#runInteraction').innerHTML='<code class="pair-token">'+esc(code)+'</code><small>仅在本机扩展中使用，3 分钟内有效。</small>'
   await connectTaskFrame(r,false)
   requireRun(r)
   $('#runInteraction').replaceChildren()
   return
  }
  if(tool==='browser'){
   if(args.index!==r.index++)throw Error('网页步骤顺序异常')
   const step=r.steps[args.index]
   if(step.action==='wait'){
    for(let ms=step.ms;ms>0;ms-=100){await checkpoint(r);await taskDelay(Math.min(100,ms))}
    return
   }
   const {action,selector,value}=step
   await invoke('browser_action',{origin:r.origin,action,selector,value})
   return
  }
 }
 throw Error('当前任务不支持这项操作。')
}
function chooseRunControl(id){
 const item=activeRun?.controls?.find(c=>c.id===id)
 $('#runControlAction').innerHTML=item?
   (item.action==='fill'?'<input id="runControlValue" autocomplete="off" maxlength="1024" placeholder="输入替换文本">':'')+
   '<button class="btn primary" data-a="confirmRunControl">'+(item.action==='fill'?'确认填写':'确认点击')+'</button>':''
}
function confirmRunControl(){
 const r=activeRun
 if(!r?.confirm||r.phase!=='running')return
 const item=r.controls.find(c=>c.id===$('#runControlChoice').value)
 if(!item)return
 const value=item.action==='fill'?$('#runControlValue').value:null
 if(value==='')return notify('请输入填写内容')
 const confirm=r.confirm
 r.confirm=null
 $('#runInteraction').replaceChildren()
 logTask(r,item.action==='fill'?'已确认填写一次':'已确认点击一次')
 confirm.resolve({item,value})
}
async function connectTaskFrame(r,native){
 const deadline=Date.now()+(native?15000:180000)
 let ready=false
 async function sample(){
  const status=await invoke(native?'native_window':'browser_location',native?{op:'status'}:{})
  requireRun(r)
  if(!status||status.ended||r.origin&&status.origin!==r.origin)throw Error('共享已结束或目标已变化')
  if(!status.live){
   if(ready||Date.now()>deadline)throw Error('未收到目标窗口画面')
   return
  }
  if(!native&&(!status.extension||status.site!==r.config.programs[r.config.programIndex].scope))throw Error('配对页面与程序绑定的网址不同')
  r.origin=status.origin
  const frame=await invoke(native?'native_frame':'browser_frame',{origin:r.origin})
  requireRun(r)
  if(r.phase!=='paused')captureFrame(r,{jpeg:frame})
  const last=r.frame
  r.frame=URL.createObjectURL(new Blob([frame],{type:'image/jpeg'}))
  paintView(r)
  if(last)URL.revokeObjectURL(last)
  ready=true
 }
 while(!ready){
  requireRun(r)
  await sample()
  if(!ready)await taskDelay(280)
 }
 async function refresh(){
  if(activeRun!==r)return
  try{await sample();setTimeout(refresh,250)}
  catch(e){if(activeRun===r)finishRun(r,'failed',String(e.message||e))}
 }
 setTimeout(refresh,250)
}
