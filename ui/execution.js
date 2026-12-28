const invoke=(name,payload={})=>window.__TAURI__.core.invoke(name,payload)
let id=Number(new URLSearchParams(location.search).get('id'))
const el=id=>document.getElementById(id)
let busy=false
async function refresh(){
 try{
  const {board,samples}=await invoke('monitor_snapshot')
  const t=board.tasks.find(t=>t.id===id)
  if(!t){el('step').textContent=el('message').textContent='';el('bar').style.width='0%';el('title').textContent=id?'任务已被移除':'未选择演示任务';el('stop').disabled=true;el('replay').disabled=true;return}
  const [title,,mode]=samples[t.k],total=mode===0?4:3
  const waiting=mode===0&&t.s===3&&!t.approved&&!t.rejected&&!t.stop
  const finished=t.s>=total,offline=!board.online&&(mode===1||(mode===0&&t.s<2))
  const state=t.stop?'已停止':t.rejected?'已拒绝':finished?'已完成':waiting?'等待审批':offline?'等待本机上线':'执行中'
  const local=[['读取本地项目资料','提取任务进展'],['扫描下载目录','按文件类型分类'],['读取本地更新日志','提取关键更新'],['读取本地销售表','核对销售数据'],['读取本地会议记录','提取负责人和日期']][t.k]
  const cloud=['汇总云端项目记录','汇总云盘文件','读取产品更新日志','核对云端销售记录','汇总云端会议纪要'][t.k]
  const names=mode===0?[...local,'生成'+samples[t.k][3],'上传至团队云盘']:[mode===1?local[0]:cloud,local[1],'生成'+samples[t.k][3]]
  el('title').textContent=title;el('bar').style.width=(100*Math.min(t.s,total)/total)+'%'
  el('step').textContent=`${t.s} / ${total} 步已完成 · ${state}${t.s<total?' · '+names[t.s]:''}`
  el('message').textContent=waiting?'请在管理后台处理审批。':offline?'恢复本机连接后继续。':finished?'任务已完成。':t.stop?'任务已停止。':t.rejected?'审批已拒绝。':'与主窗口同步更新。'
  el('stop').disabled=busy||finished||waiting||t.stop||t.rejected;el('replay').disabled=busy
 }catch(e){el('message').textContent=String(e);el('stop').disabled=true;el('replay').disabled=true}
}
async function action(action){if(busy)return;busy=true;try{await invoke('change',{request:{action,id}})}catch(e){el('message').textContent=String(e)}finally{busy=false;await refresh()}}
el('stop').addEventListener('click',()=>action('stop'));el('replay').addEventListener('click',()=>action('replay'))
function parseSteps(text){
 const lines=text.split('\n').map(x=>x.trim()).filter(Boolean)
 if(!lines.length||lines.length>30)throw new Error('请输入 1 至 30 个步骤')
 return lines.map((line,i)=>{
  const match=line.match(/^(highlight|click|fill|wait)\s+(.+)$/i)
  if(!match)throw new Error(`第 ${i+1} 行格式无效`)
  const action=match[1].toLowerCase(),rest=match[2]
  if(action==='wait'){const ms=Number(rest);if(!Number.isInteger(ms)||ms<0||ms>10000)throw new Error(`第 ${i+1} 行等待时间应为 0–10000 毫秒`);return {action,ms,label:line}}
  if(action==='fill'){const split=rest.indexOf('|');if(split<0)throw new Error(`第 ${i+1} 行需要用 | 分隔选择器和文本`);const selector=rest.slice(0,split).trim();if(!selector)throw new Error(`第 ${i+1} 行缺少选择器`);return {action,selector,value:rest.slice(split+1).trim(),label:line}}
  return {action,selector:rest,label:line}
 })
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))

window.selectTask=(task,configure,windows)=>{id=task;if(el('editor').open)refresh();if(windows)chooseWindow();else if(configure&&!running&&!recording)showSource()}
setInterval(()=>{if(el('editor').open&&!el('demoPanel').hidden&&!busy)refresh()},900)
const sampleSteps='fill #region | 华东区\nclick #search\nclick #export'
let page=null, plan='', custom=false, running=false, paused=false, cancelled=false, sharing=false
let opening=false,connection=0
let targetKey='', opened=false, lastFrame='', switching=false
function state(label,message,phase='live'){
 document.body.dataset.phase=phase
 el('state').textContent=label
 el('browserStep').textContent=el('browserStep').title=message
}
function buttons(){
 const desktop=!!page?.desktop,cast=!!page?.chrome,watch=desktop||cast&&!page.sample
 el('start').hidden=running||watch
 el('endCast').hidden=!watch||page.ended
 el('stopSample').hidden=!cast||!page.sample
 el('endCast').disabled=el('stopSample').disabled=opening
 el('takeText').textContent=watch?'回到 Chrome':'接管'
 el('pickTab').hidden=!!page&&!page.ended
 el('sample').hidden=!!page&&!page.ended
 el('takeover').hidden=!!page?.ended
 el('share').hidden=!!book||cast&&!page.live
 el('exportBook').hidden=!book
 el('exportBook').disabled=!!recording||running||granted
 el('grid').inert=running||granted
 if(book)el('takeover').hidden=!running&&!granted
 el('switchWindow').hidden=!desktop||page.ended
 el('switchWindow').disabled=opening||!!recording||captureBusy
 el('emptyWindow').hidden=!!page&&!page.ended
 el('settings').hidden=el('grant').hidden=desktop
 if(desktop){
  el('share').hidden=el('takeover').hidden=true
  el('sample').hidden=el('pickTab').hidden=true
 }
 const stopLabel=desktop?'停止共享':'停止投屏'
 if(el('endCast').textContent!==stopLabel)el('endCast').textContent=stopLabel
 el('start').disabled=!page||!lastFrame
 el('pause').hidden=!running
 const pauseLabel=paused?'继续':'暂停'
 if(el('pause').textContent!==pauseLabel)el('pause').textContent=pauseLabel
 el('takeover').disabled=!page
 el('share').disabled=!sharing&&(!page||!lastFrame)
 const shareLabel=sharing?'停止共享':cast?'只读观看页':'共享画面'
 if(el('share').textContent!==shareLabel)el('share').textContent=shareLabel
 el('share').classList.toggle('live',sharing)
 el('settings').disabled=running||watch
 el('changePage').disabled=running||sharing||opening||!!recording||captureBusy
 studioButtons()
}
function resetPlan(){
 loaded=null
 custom=false
 plan=page?.sample?sampleSteps:'highlight body'
 if(page?.sheet){
  plan='highlight #A1'
  el('job').textContent='Excel · '+book.name
  el('browserBar').style.width='0%'
  el('start').textContent='开始执行'
  state('工作簿已打开','开始录制后编辑单元格，按回车确认')
  return
 }
 if(page?.desktop){
  el('browserBar').style.width='0%'
  el('job').textContent=page.title||page.name||'应用窗口'
  if(page.ended)state('已停止共享',page.message,'idle')
  else if(page.live)state('正在共享窗口','在原应用中操作 · 可录制画面')
  else state('等待窗口',page.message,'idle')
  return
 }
 if(page?.chrome&&!page.sample){
  el('browserBar').style.width='0%'
  el('job').textContent=page.live?'Chrome 标签页 · 只读':'Chrome 画中画'
  if(page.ended)state('已结束','可重新选择来源','idle')
  else if(page.live)state('正在投屏','在 Chrome 原标签页中操作')
  else state('等待选择','请在 Chrome 中确认标签页','idle')
  return
 }
 el('job').textContent=!page?'画中画':page.sample?'华东区销售日报':'浏览器自动化'
 el('browserBar').style.width='0%'
 el('start').textContent='开始执行'
 if(page)state('浏览器已连接',page.sample?'共 3 步　筛选华东区并生成订单明细':'点击右上角 ••• 编辑步骤')
}
function clearFrame(message){
 if(lastFrame&&lastFrame!=='sheet')URL.revokeObjectURL(lastFrame)
 lastFrame=''
 el('preview').removeAttribute('src')
 el('preview').hidden=true
 el('empty').hidden=false
 el('hint').textContent=message
}
async function navigate(url,kind='new'){
 if(opening||running||recording||captureBusy)return
 if(granted)await disconnectAgent()
 opening=true
 connection++
 buttons()
 try{
  if(kind==='echo')await invoke('open_browser_window',{url})
  else await invoke('open_chrome',{url:kind==='tabs'?'':url,existing:kind==='tabs'})
  nativeActive=false
  if(book)leaveBook()
  pendingMode=el('source').open?el('intent').value:'view'
  el('source').close()
  targetKey=''
  opened=true
  clearFrame('正在加载网页…')
 }catch(e){
  el('urlError').textContent=el('hint').textContent=String(e)
  state('连接失败','可切换到 Echo 浏览器','error')
 }finally{opening=false;buttons()}
}
async function preview(){
 try{
  if(opening)return
  if(book){await sheetPreview();return}
  const session=connection
  const next=await currentSource()
  if(opening||session!==connection)return
  const key=next?next.origin+(next.path||'')+(next.sample?'/sales':'')+(next.live?'/live':'')+(next.ended?'/end':'')+'@'+(next.revision||0):'closed'
  page=next
  if(!switching)sharing=!!page?.sharing
  if(key!==targetKey){
   if(running)cancelled=true
   if(granted)await disconnectAgent()
   if(recording&&!(page?.desktop&&!page.ended&&recording.origin===page.origin))await finishCapture(!page?.ended)
   if(page?.ended)pendingMode='view'
   if(el('parameters').open)el('parameters').close()
   if(el('capture').open)el('capture').close()
   if(el('review').open)el('saveLoad').disabled=scope()!==draftScope
   if(el('agent').open)el('agent').close()
   if(el('editor').open)el('editor').close()
   targetKey=key
   clearFrame(page?'正在加载画面…':'未连接共享来源')
   resetPlan()
   el('browserAddress').textContent='选择共享来源'
   if(!page)state('未连接','切换来源或重新打开','idle')
  }
  if(!page){
   if(!opened){opened=true;showSource()}
   return
  }
  opened=true
  const address=page.desktop?'共享窗口  /  '+page.name:page.chrome?(page.sample?'Chrome  /  销售明细 · 华东 ERP':'Chrome  /  标签页投屏'):page.origin+page.path
  if(el('browserAddress').textContent!==address)el('browserAddress').textContent=address
  if(page.desktop&&!page.live){
   clearFrame(page.message)
   if(recording&&(page.interrupted||Date.now()-recording.start>1800000))await finishCapture(true)
   return
  }
  if(page.chrome&&!page.live){
   clearFrame(page.ended?'投屏已结束':'在 Chrome 的「Echo · 选择 Chrome 标签页」中点选标签页，确认共享。投屏期间请保留控制页。')
   return
  }
  const frame=await invoke(page.desktop?'native_frame':'browser_frame',{origin:page.origin,revision:page.revision})
  if(key!==targetKey||opening||session!==connection)return
  const url=URL.createObjectURL(new Blob([frame],{type:'image/jpeg'}))
  el('preview').src=url
  if(lastFrame&&lastFrame!=='sheet')URL.revokeObjectURL(lastFrame)
  lastFrame=url
  el('empty').hidden=true
  el('preview').hidden=false
  await studioPreview()
 }catch(e){if(book)state('表格错误',String(e),'error');else clearFrame(String(e))}
 finally{buttons();setTimeout(preview,page?195:530)}
}
el('stopSample').onclick=el('endCast').onclick=async()=>{
 cancelled=true
 try{
  if(page?.desktop){
   connection++
   await nativeCall('stop')
   clearFrame('共享已结束')
   if(recording)await finishCapture()
  }else{await invoke('stop_chrome');clearFrame('已停止投屏')}
 }
 catch(e){state('断开失败',String(e),'error')}
}
el('share').onclick=async()=>{
 if(switching)return
 switching=true
 try{await invoke('share_browser',{enabled:!sharing,origin:page?.origin||''});sharing=!sharing}
 catch(e){state('共享失败',String(e),'error')}
 finally{switching=false;buttons()}
}
el('changePage').onclick=()=>showSource()
el('sample').onclick=()=>navigate('')
el('existing').onclick=el('pickTab').onclick=()=>navigate('','tabs')
el('native').onclick=()=>navigate(el('url').value.trim(),'echo')
el('navigate').onclick=()=>navigate(el('url').value.trim())
el('url').onkeydown=e=>{if(e.key==='Enter')el(el('navigate').disabled?'native':'navigate').click()}
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close())
function tab(browser){
 el('browserPanel').hidden=!browser
 el('demoPanel').hidden=browser
 el('browserTab').classList.toggle('selected',browser)
 el('demoTab').classList.toggle('selected',!browser)
 if(!browser)refresh()
}
el('settings').onclick=()=>{
 el('browserTab').textContent=book?'表格自动化':'浏览器自动化'
 el('stepHelp').textContent=book?'fill #B2 | {{input1}}　 highlight #B2　 wait 500':'highlight 选择器　 click 选择器　 fill 选择器 | 文本　 wait 毫秒'
 el('steps').value=plan
 el('validation').textContent=''
 tab(true)
 el('editor').showModal()
}
el('demoTab').onclick=()=>tab(false)
el('browserTab').onclick=()=>tab(true)
el('resetSteps').onclick=()=>{resetPlan();el('editor').close()}
el('apply').onclick=()=>{
 try{
  const steps=parseSteps(el('steps').value)
  if(book)steps.forEach(checkSheetStep)
  if(el('steps').value===plan){el('editor').close();return}
  loaded=null
  plan=el('steps').value
  custom=true
  el('job').textContent=book?'Excel · '+book.name:'自定义浏览器任务'
  el('browserBar').style.width='0%'
  el('start').textContent='开始执行'
  state('就绪','共 '+steps.length+' 步')
  el('editor').close()
 }catch(e){el('validation').textContent=e.message}
}

async function waitReady(ms=0){
 while(!cancelled&&(paused||ms>0)){
  const chunk=paused?0:Math.min(100,ms)
  await delay(chunk||100)
  ms-=chunk
 }
 return !cancelled
}
el('start').onclick=()=>localRun()
async function runPlan(inputs={}){

 if(running||!page||!lastFrame)return
 const origin=page.origin,revision=page.revision,path=page.path||null,example=page.sample&&!custom,steps=parseSteps(plan)
 for(const step of steps){
  const key=inputKey(step)
  if(key)step.value=inputs[key]
 }
 progress={phase:'running',step:0,total:steps.length}
 running=true;paused=false;cancelled=false
 el('browserBar').style.width='0%'
 buttons()
 try{
  for(const [i,step] of steps.entries()){
   if(!await waitReady())return
   progress.step=i+1
   const label=example?['填写华东区','查询销售订单','生成销售明细'][i]:
       step.action==='wait'?'等待 '+step.ms+' 毫秒':({click:'点击',fill:'填写',highlight:'定位'})[step.action]+' '+step.selector
   state(book?'正在填写表格':page.chrome?'正在操作 Chrome':'正在操作独立浏览器','第 '+(i+1)+' / '+steps.length+' 步　'+label)
   if(step.action==='wait'){
    if(!await waitReady(step.ms))return
   }else if(book){sheetAction(step)}else{
    await invoke('browser_action',{origin,path,revision,action:step.action,selector:step.selector,value:step.value||''})
   }
   if(cancelled)return
   el('browserBar').style.width=100*(i+1)/steps.length+'%'
   if(!await waitReady(example?2400:1450))return
  }
  state('已完成',example?'明细已生成，接管后可下载 CSV':'已执行 '+steps.length+' 个步骤')
  progress.phase='completed'
  el('start').textContent='再次执行'
 }catch(e){progress.phase='failed';if(!cancelled)state('执行失败',String(e),'error')}
 finally{if(cancelled)progress.phase='stopped';running=false;paused=false;buttons()}
}
el('pause').onclick=()=>{
 paused=!paused
 progress.phase=paused?'paused':'running'
 el('state').textContent=paused?'已暂停':book?'正在填写表格':page?.chrome?'正在操作 Chrome':'正在操作独立浏览器'
 document.body.dataset.phase=paused?'paused':'live'
 buttons()
}
el('takeover').onclick=async()=>{
 cancelled=true
 if(granted)await disconnectAgent()
 if(book){state('已接管','可继续编辑或导出副本','idle');return}
 try{await invoke('focus_browser');if(page?.chrome&&!page.sample)return;state('已接管','自动化已停止，可在浏览器中操作','idle')}
 catch(e){state('接管失败',String(e),'error')}
}
