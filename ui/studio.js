// Sources have two identities. A live key is unique to the current connection.
// Saved programs use a reusable site + path, or the bundled example across ports.
let recording=null, loaded=null, pendingMode='view', draftScope='', progress={phase:'ready',step:0}
let granted=false, syncing=false, grantKey='', grantConfig='', captureBusy=false
const isControllable=()=>!!page&&!page.desktop&&(!page.chrome||page.sample||page.extension&&page.live&&!!page.site&&!page.ended)&&!!lastFrame
const scope=()=>!page||page.desktop?'':page.sheet?'xlsx:'+book.name:page.sample?'echo:sales':page.chrome?(page.site||''):page.origin+page.path
const scopeName=s=>s.startsWith('xlsx:')?'Excel · '+s.slice(5):s==='echo:sales'?'华东 ERP · 销售示例':s
const inputKey=step=>step.action==='fill'&&step.value.match(/^\{\{(input\d+)\}\}$/)?.[1]
const clockText=ms=>new Date(ms).toLocaleString('zh-CN',{hour12:false})
const error=(name,err)=>{el(name).textContent=String(err)}

let sourceMode='home'
function sourceView(mode){
 sourceMode=mode
 const web=mode==='new'||mode==='echo'
 el('sourceTitle').textContent={home:'选择环境',browser:'浏览器',echo:'Echo 浏览器',new:'新开 Chrome 窗口'}[mode]
 el('sourceBack').hidden=mode==='home'
 el('environments').hidden=mode!=='home'
 el('browsers').hidden=mode!=='browser'
 el('webTarget').hidden=!web
 el('startup').hidden=mode!=='home'
 el('url').value=''
 sourceOptions()
 if(web)el('url').focus()
}
el('startupLabel').onclick=()=>expandSection('startupLabel','startupOptions',el('startupOptions').hidden)
el('browserOptions').onclick=()=>sourceView('browser')
el('sourceBack').onclick=()=>sourceView(sourceMode==='browser'?'home':'browser')
function sourceOptions(){
 const needsSteps=['steps','both','load'].includes(el('intent').value)
 el('desktop').hidden=el('desktop').disabled=el('existing').hidden=el('existing').disabled=needsSteps
 el('startupLabel').textContent='启动方式 · '+({view:'手动',both:'录制操作和画面',steps:'录制操作',video:'录制画面',load:'载入程序'})[el('intent').value]
 el('openWeb').disabled=needsSteps&&sourceMode==='new'&&!!el('url').value.trim()
 el('urlError').textContent=el('openWeb').disabled?'录制网页操作请使用 Echo 浏览器或 Chrome 后台操作。':''
}
el('intent').onchange=el('url').oninput=sourceOptions
function allowBookSwitch(){
 if(!book)return true
 const saved=book.saved||new Map()
 const dirty=saved.size!==book.changes.size||[...book.changes].some(([k,v])=>v!==saved.get(k))
 return !dirty||confirm('切换环境会放弃未导出的表格编辑。仍要切换吗？')
}
function showSource(){
 if(recording||running||opening||sharing||captureBusy||!allowBookSwitch())return
 el('intent').value='view'
 expandSection('startupLabel','startupOptions',false)
 sourceView('home')
 el('source').showModal()
}
function studioButtons(){
 const live=!!lastFrame&&!!page, active=!!recording
 el('record').disabled=captureBusy||(!active&&!live)
 el('record').classList.toggle('live',active)
 const text=active?'停止录制':'录制'
 if(el('record').textContent!==text)el('record').textContent=text
 el('recBadge').hidden=!active
 el('library').disabled=active||running||granted
 el('grant').classList.toggle('live',granted)
 el('grant').disabled=!granted&&(!isControllable()||running||active)
 el('grant').title=granted?'管理或断开当前授权':'向本机 Agent 提供此程序'
 if(active||granted)el('settings').disabled=true
 if(recording?.steps||granted||captureBusy)el('start').disabled=true
}
function badge(){
 const r=recording
 if(!r)return
 const t=Math.floor((Date.now()-r.start)/1000)
 const stamp=[Math.floor(t/60),t%60].map(v=>String(v).padStart(2,'0')).join(':')
 el('recBadge').textContent=(r.video?'录屏 ':'录制 ')+stamp+(r.steps?' · '+r.lines.length+' 步':'')
}
setInterval(badge,500)

async function studioPreview(){
 if(recording&&page.interrupted){await finishCapture(true);return}
 if(pendingMode!=='view'&&!opening){
  const mode=pendingMode
  pendingMode='view'
  if(mode==='load')return openLibrary()
  if(mode!=='video'&&!isControllable()){
   state('当前环境仅可录屏','请选 Echo 浏览器录制操作','error')
   return
  }
  await beginCapture(mode)
 }
 if(!book&&recording?.steps&&!captureBusy&&!recording.poll&&Date.now()-recording.checked>650){
  const r=recording
  r.poll=collect(r,'poll').catch(e=>{r.issue=String(e)}).finally(()=>{r.poll=null})
 }
 if(recording?.issue||recording&&Date.now()-recording.start>1800000)await finishCapture(true)
}
async function collect(r,mode){
 if(r.origin.startsWith('sheet:'))return
 const data=await invoke('collect_steps',{origin:r.origin,path:r.path,revision:r.revision,mode})
 if(!Array.isArray(data?.steps)||!data.steps.every(s=>typeof s==='string'&&!/[\r\n]/.test(s)))throw Error('录制回执无效')
 r.lines.push(...data.steps.slice(0,30-r.lines.length))
 r.skipped=data.skipped||0
 r.checked=Date.now()
 badge()
}
async function beginCapture(mode){
 if(recording||captureBusy||!lastFrame)return
 const r={origin:page.origin,revision:page.revision,path:page.path||'',scope:scope(),start:Date.now(),lines:[],
  video:mode!=='steps',steps:mode!=='video',checked:0,skipped:0}
 if(r.steps&&(!isControllable()||running||granted))return
 captureBusy=true
 buttons()
 try{
  if(r.steps)await collect(r,'start')
  if(page?.origin!==r.origin||r.revision!==page?.revision||r.scope!==scope())throw Error('环境已切换，请重新录制')
  if(r.video)await invoke('movie',{origin:r.origin,start:true})
  recording=r
  badge()
  el('capture').close()
  if(r.steps){
   if(book){state('正在录制表格','填写单元格并按回车，完成后停止录制');return}
   state('正在录制操作','切到目标网页演示操作，完成后停止录制')
   if(!page.extension)await invoke('focus_browser').catch(()=>{})
  }
 }catch(e){
  if(r.steps)await collect(r,'stop').catch(()=>{})
  error('recError',e)
  state('无法开始录制',String(e),'error')
 }finally{captureBusy=false;buttons()}
}
async function finishCapture(interrupted=false){
 const r=recording
 if(!r||captureBusy)return
 captureBusy=true
 buttons()
 let result=interrupted?'录制已中断':'录制结束'
 try{
  if(r.video){
   try{await invoke('movie',{origin:r.origin,start:false});result+=' · MP4 已保存'}
   catch(e){result+=' · '+e}
  }
  if(r.steps){
   await r.poll
   if(r.origin===page?.origin&&r.revision===page?.revision&&r.path===(page?.path||'')){
    try{await collect(r,'stop')}catch(e){r.issue=String(e)}
   }
   if(r.issue)result+=' · '+r.issue
   if(r.skipped)result+=' · 跳过 '+r.skipped+' 步'
   result+=' · '+r.lines.length+' 步'
   if(r.lines.length)review(r,result)
  }
  if(!running)state(result,r.lines.length?'检查并保存步骤后，可在录制库中载入':'可在录制库中查看已保存内容',interrupted?'error':'live')
 }finally{recording=null;captureBusy=false;buttons()}
}
el('record').onclick=()=>{
 if(recording)return finishCapture()
 const can=isControllable()&&!running&&!granted
 el('both').hidden=el('stepsOnly').hidden=el('both').disabled=el('stepsOnly').disabled=!can
 el('videoOnly').classList.toggle('primary',!can)
 el('videoOnly').textContent=can?'只录制画面':'开始录屏'
 el('recHelp').textContent=book?'按回车确认单元格修改。填写值会替换成参数，录屏会保存小窗可见内容。最多 30 步或 30 分钟。':(can?'操作录制只记录点击与已确认的表单变更，普通网页输入会变为参数。':'当前仅支持录屏。使用 Chrome 后台操作或 Echo 浏览器可录制操作。')+'录屏含网页可见内容，请避开敏感信息。最长 30 分钟，操作最多 30 步。'
 if(page?.desktop)el('recHelp').textContent='仅录制当前窗口的可见内容，不含声音。请避开敏感信息，最长 30 分钟。'
 error('recError','')
 el('capture').showModal()
}
for(const [id,mode] of [['both','both'],['stepsOnly','steps'],['videoOnly','video']])el(id).onclick=()=>beginCapture(mode)
function review(r,result){
 draftScope=r.scope
 el('programName').value=r.scope.startsWith('xlsx:')?'表格填写 '+clockText(r.start):(scopeName(r.scope)==='华东 ERP · 销售示例'?'销售明细':'网页操作')+' '+clockText(r.start)
 el('summary').textContent=result+' · '+scopeName(r.scope)
 el('programSteps').value=r.lines.join('\n')
 el('reviewTitle').textContent=el('programName').value
 el('reviewPlan').textContent=el('programSteps').value
 el('reviewFields').hidden=true
 el('editReview').hidden=el('reviewPreview').hidden=false
 el('saveLoad').disabled=scope()!==r.scope
 error('reviewError','')
 el('review').showModal()
}
function loadProgram(program){
 if(!isControllable()||program.scope!==scope())throw Error('请先切换至 '+scopeName(program.scope)+' 对应的可操作环境')
 const steps=parseSteps(program.steps)
 if(book)steps.forEach(checkSheetStep)
 loaded=program
 plan=program.steps
 custom=true
 el('job').textContent=program.name
 el('browserBar').style.width='0%'
 el('start').textContent='开始执行'
 state('程序已载入','共 '+steps.length+' 步 · 可直接运行或授权 MCP')
}
async function save(load){
 try{
  const program={name:el('programName').value.trim(),scope:draftScope,steps:el('programSteps').value.trim()}
  if(!program.name)throw Error('请输入程序名称')
  const steps=parseSteps(program.steps)
  if(book)steps.forEach(checkSheetStep)
  await invoke('save_program',{program})
  if(load)loadProgram(program)
  else state('已保存','在录制库中载入程序')
  el('review').close()
 }catch(e){error('reviewError',e)}
}
el('editReview').onclick=()=>{
 el('editReview').hidden=el('reviewPreview').hidden=true
 el('reviewFields').hidden=false
 el('programName').focus()
}
el('saveOnly').onclick=()=>save(false)
el('saveLoad').onclick=()=>save(true)
async function openLibrary(){
 el('shelf').showModal()
 error('fileError','')
 const list=el('files')
 list.replaceChildren()
 try{
  const {files,folder}=await invoke('recordings',{reveal:false})
  el('folder').textContent=folder
  if(!files.length)list.textContent='还没有录制。连接环境后，点「录制」开始。'
  for(const {time,program} of files){
   const item=document.createElement('button'),label=document.createElement('b'),meta=document.createElement('small')
   label.textContent=program?program.name:'MP4 · '+clockText(time)
   meta.textContent=program?program.steps.split('\n').length+' 步 · 载入':'播放'
   item.title=program?scopeName(program.scope):clockText(time)
   item.append(label,meta)
   item.onclick=async()=>{
    try{
     if(!program){await invoke('play_movie',{time});return}
     loadProgram(program)
     el('shelf').close()
     state('程序已载入','共 '+parseSteps(plan).length+' 步 · 可在「•••」中编辑')
    }catch(e){error('fileError',e)}
   }
   list.append(item)
  }
 }catch(e){error('fileError',e)}
}
el('library').onclick=openLibrary
el('reveal').onclick=()=>invoke('recordings',{reveal:true}).catch(e=>error('fileError',e))
function localRun(){
 if(granted||recording?.steps||!isControllable())return
 const keys=[...new Set(parseSteps(plan).map(inputKey).filter(Boolean))]
 if(!keys.length)return runPlan()
 const root=el('fields')
 root.replaceChildren()
 for(const key of keys){
  const label=document.createElement('label'),field=document.createElement('input')
  label.textContent=key
  field.name=key
  field.autocomplete='off'
  field.maxLength=1024
  label.append(field);root.append(label)
 }
 el('parameters').showModal()
}
el('runWithInputs').onclick=()=>{
 const inputs=Object.fromEntries([...el('fields').querySelectorAll('input')].map(f=>[f.name,f.value]))
 el('fields').replaceChildren()
 el('parameters').close()
 runPlan(inputs)
}

const browserGrantHelp=el('agentHelp').textContent
function showGrant(){
 const native=!!page?.desktop
 el('agentHelp').textContent=native?'本机同一用户的进程可在 15 分钟内查看并重复操作下列控件，可能修改或提交数据。不会提供输入框当前值。点「接管」可立即撤销后续操作。':book?'授权后，本机当前用户的 MCP 客户端可查看这些步骤并反复填写指定单元格。仅修改小窗内的工作副本。接管或断开后可手动导出，授权 15 分钟后失效。':browserGrantHelp
 const program=loaded?.name||el('job').textContent
 el('agentProgram').textContent=native?page.name+' · '+page.title:program+' · '+scopeName(scope())+(book?' · '+book.file:'')
 el('agentPlan').textContent=native?approvedControls().map(c=>controlVerb(c)+' · '+c.label).join('\n'):plan
 el('grant').textContent=granted?'管理授权':'授权 Agent'
 el('config').hidden=true
 el('config').value=grantConfig
 el('selectConfig').hidden=!granted
 el('authorize').textContent=granted?'立即断开':native?'允许操作所选控件':'允许执行此程序'
 el('showLibrary').hidden=granted||native
 el('agentHelp').hidden=granted
 error('agentError','')
 if(!el('agent').open)el('agent').showModal()
}
el('selectConfig').onclick=()=>{el('config').hidden=false;el('config').focus();el('config').select()}
el('grant').onclick=showGrant
el('showLibrary').onclick=()=>{el('agent').close();openLibrary()}
async function disconnectAgent(){
 granted=false
 if(running)cancelled=true
 grantConfig=''
 el('grant').textContent='授权 Agent'
 const release=releaseControls()
 if(page?.desktop)state('已断开 MCP','已恢复只读预览','idle')
 else if(el('state').textContent==='MCP 已连接')state('已断开 MCP','授权已撤销，可在本机运行程序','idle')
 await invoke('agent_access',{program:null}).catch(()=>{})
 await release
 el('agent').close()
 buttons()
}
el('authorize').onclick=async()=>{
 if(granted)return disconnectAgent()
 const s=controlSession,native=!!page?.desktop
 if(running||el('authorize').disabled)return
 if(native?(!currentControls(s)||!s.confirming||!s.selected.size):(!isControllable()||recording))return
 el('authorize').disabled=true
 try{
  let payload,total=1
  if(native){
   payload={native:{origin:s.origin,controls:approvedControls()}}
  }else{
   const program={name:loaded?.name||el('job').textContent,scope:scope(),steps:plan.trim()}
   const steps=parseSteps(program.steps)
   if(book)steps.forEach(checkSheetStep)
   total=steps.length
   payload={program}
  }
  grantKey=targetKey
  const config=await invoke('agent_access',payload)
  if(!el('agent').open||grantKey!==targetKey||(native&&!currentControls(s)))return await disconnectAgent()
  grantConfig=JSON.stringify(config,null,2)
  granted=true
  progress={phase:'ready',step:0,total}
  state('MCP 已连接',native?'已授权 '+s.selected.size+' 个窗口控件 · 15 分钟内有效':'已授权当前程序 · 15 分钟内有效')
  buttons()
  showGrant()
 }catch(e){error('agentError',e)}
 finally{el('authorize').disabled=false}
}
async function agentSync(){
 if(!granted||syncing)return
 syncing=true
 try{
  if(grantKey!==targetKey||!(isControllable()||currentControls(controlSession)))return await disconnectAgent()
  const request=await invoke('agent_sync',{status:progress})
  if(!granted||!request||targetKey!==grantKey)return
  if(page?.desktop)return await dispatchControl(request)
  if(request.name==='echo_run'&&!running){
   el('agent').close()
   runPlan(request.inputs||{})
  }
  if(request.name==='echo_pause'&&running&&!paused)el('pause').click()
  if(request.name==='echo_resume'&&running&&paused)el('pause').click()
  if(request.name==='echo_stop'&&running){cancelled=true;state('已停止','Agent 已停止后续步骤','idle')}
 }catch(e){
  await disconnectAgent()
  state('MCP 已断开',String(e),'idle')
 }finally{syncing=false}
}
setInterval(agentSync,350)
if(new URLSearchParams(location.search).get('windows')==='true')chooseWindow()
else if(new URLSearchParams(location.search).get('configure')==='true'){opened=true;showSource()}
preview()
