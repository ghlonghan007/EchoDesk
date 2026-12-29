// Handles are valid only for the current inspection of one live window.
let controlSession=null
const liveWindow=()=>!!(page?.desktop&&page.live&&!page.ended&&lastFrame&&!opening)
const currentControls=s=>!!s&&controlSession===s&&s.origin===page?.origin&&liveWindow()
const approvedControls=()=>controlSession?.items.filter(c=>controlSession.selected.has(c.id))||[]
const controlVerb=c=>c.action==='click'?'点击':'填写'
function controlNotice(message,problem=false){
 el('controlNotice').textContent=message
 el('controlNotice').classList.toggle('problem',problem)
}
async function releaseControls(){
 const s=controlSession
 if(!s)return
 controlSession=null
 el('controlPanel').close()
 el('controlRows').replaceChildren()
 el('controlValue').value=''
 el('controlChoice').replaceChildren()
 await invoke('native_control',{origin:s.origin,action:'release'}).catch(()=>{})
}
function controlButtons(s){
 const item=s.items.find(c=>c.id===el('controlChoice').value)
 const fill=item?.action==='fill'
 el('controlRows').inert=s.busy
 el('controlRows').hidden=!s.selecting
 el('manualControl').hidden=s.selecting||!s.items.length
 el('controlChoice').disabled=s.busy
 el('refreshControls').disabled=s.busy
 el('controlValue').hidden=!fill||s.selecting
 el('controlValue').disabled=s.busy
 el('runControl').hidden=!item||s.selecting
 el('runControl').disabled=s.busy||fill&&!el('controlValue').value
 el('runControl').textContent=fill?'确认填写':'点击'
 el('selectControls').hidden=!s.items.length
 el('selectControls').disabled=s.busy
 el('selectControls').textContent=s.selecting?'返回':'授权 Agent'
 el('grantControls').hidden=!s.selecting
 el('grantControls').disabled=s.busy||!s.selected.size
 el('grantControls').textContent=s.selected.size?'下一步 · '+s.selected.size:'下一步'
}
function controlRow(s,item){
 const label=document.createElement('label'),box=document.createElement('input')
 box.type='checkbox'
 box.onchange=()=>{
  if(box.checked)s.selected.add(item.id)
  else s.selected.delete(item.id)
  controlButtons(s)
 }
 label.append(box,controlVerb(item)+' · '+item.label)
 return label
}
el('selectControls').onclick=()=>{
 const s=controlSession
 if(!currentControls(s)||s.busy)return
 s.selecting=!s.selecting
 s.selected.clear()
 el('controlValue').value=''
 el('controlChoice').value=''
 el('controlRows').replaceChildren(...(s.selecting?s.items.map(c=>controlRow(s,c)):[]))
 controlNotice(s.selecting?'仅勾选允许 Agent 操作的控件。':'选择控件后可在原应用中执行。')
 controlButtons(s)
}
el('controlChoice').onchange=()=>{
 const s=controlSession
 if(!currentControls(s)||s.busy)return
 el('controlValue').value=''
 controlButtons(s)
 controlNotice('操作可能提交数据或激活窗口。')
 if(!el('controlValue').hidden)el('controlValue').focus()
}
el('controlValue').oninput=()=>{if(controlSession)controlButtons(controlSession)}
el('controlValue').onkeydown=e=>{
 if(e.key==='Enter'&&!e.isComposing&&!el('runControl').disabled)el('runControl').click()
}
el('runControl').onclick=async()=>{
 const s=controlSession
 if(!currentControls(s)||s.busy||s.selecting||granted)return
 const item=s.items.find(c=>c.id===el('controlChoice').value)
 if(!item)return
 const value=item.action==='fill'?el('controlValue').value:null
 if(value==='')return
 s.busy=true
 controlButtons(s)
 controlNotice('正在'+controlVerb(item)+'「'+item.label+'」')
 try{
  await invoke('native_control',{origin:s.origin,action:item.action,id:item.id,value})
  if(currentControls(s))controlNotice('已'+controlVerb(item)+'「'+item.label+'」，请核对窗口。')
 }catch(e){
  if(currentControls(s)){
   s.items=[]
   controlNotice(String(e),true)
  }
 }finally{
  s.busy=false
  if(currentControls(s)){
   el('controlValue').value=''
   el('controlChoice').value=''
   controlButtons(s)
  }
 }
}
async function inspectControls(){
 if(!liveWindow()||granted||controlSession?.busy)return
 const s=controlSession={origin:page.origin,items:[],selected:new Set(),busy:true,selecting:false}
 el('controlTarget').textContent=page.title||page.name
 el('controlValue').value=''
 el('controlChoice').replaceChildren()
 el('controlRows').replaceChildren()
 controlButtons(s)
 controlNotice('正在检查当前窗口的辅助功能控件…')
 if(!el('controlPanel').open)el('controlPanel').showModal()
 try{
  const result=await invoke('native_control',{origin:s.origin,action:'inspect'})
  if(!currentControls(s))return
  s.items=result.controls
  for(const c of [{id:'',label:'选择控件'},...s.items]){
   const option=document.createElement('option')
   option.value=c.id
   option.textContent=c.label
   el('controlChoice').append(option)
  }
  el('controlChoice').value=''
  controlNotice(s.items.length?'选择控件后可在原应用中执行。':'未找到可操作的具名按钮或输入框。可继续预览或录屏。')
 }catch(e){if(currentControls(s))controlNotice(String(e),true)}
 finally{s.busy=false;if(currentControls(s))controlButtons(s)}
}
el('controls').onclick=el('refreshControls').onclick=inspectControls
el('controlPanel').onclose=()=>{
 if(!el('controlPanel').open&&!controlSession?.confirming)releaseControls()
}
el('grantControls').onclick=()=>{
 const s=controlSession
 if(!currentControls(s)||s.busy||!s.selecting||!s.selected.size)return
 s.confirming=true
 el('controlPanel').close()
 showGrant()
}
el('agent').onclose=()=>{
 if(!granted&&controlSession?.confirming&&!el('agent').open)releaseControls()
}
async function dispatchControl(request){
 const s=controlSession
 const item=approvedControls().find(c=>c.id===request.id&&request.name==='echo_'+c.action)
 if(!currentControls(s)||request.origin!==s.origin||!item||s.busy)throw Error('窗口授权已变化')
 s.busy=true
 progress={phase:'running',step:0,total:1}
 const description=controlVerb(item)+'「'+item.label+'」'
 state('MCP 执行中',description)
 try{
  await invoke('native_control',{origin:s.origin,action:item.action,id:item.id,value:request.value})
  if(currentControls(s)&&granted){
   progress={phase:'completed',step:1,total:1}
   state('MCP 已连接','已'+description+' · 请核对结果')
  }
 }catch(e){
  if(currentControls(s)&&granted){
   progress={phase:'failed',step:0,total:1}
   await disconnectAgent()
   state('操作未确认',String(e)+' 已断开 MCP。','error')
  }
 }finally{s.busy=false}
}
