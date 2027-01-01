// A fresh worker owns one run. It has no Tauri bridge. The host supplies narrow,
// acknowledged tools bound to the environment the user reviewed in the form.
function taskAgent(){
 let runId,threadId,paused=false,wake,pending,serial=0
 function emit(type,fields={}){
  self.postMessage({type,runId,threadId,timestamp:Date.now(),...fields})
 }
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
 async function checkpoint(){
  while(paused)await new Promise(resolve=>{wake=resolve})
 }
 async function step(stepName,tool,args={}){
  await checkpoint()
  const callId=++serial
  emit('STEP_STARTED',{stepName,callId})
  const result=await new Promise((resolve,reject)=>{
   pending={callId,resolve,reject}
   emit('CUSTOM',{name:'echo.tool',value:{tool,args,callId}})
  })
  await checkpoint()
  emit('STEP_FINISHED',{stepName,callId})
  await wait(550)
  return result
 }
 async function run(spec,context){
  // The deterministic runner reports context availability. Notes are never tool arguments.
  const loaded=context?{notes:context.notes.length,recent:context.recent.length,truncated:context.truncated}:null
  emit('RUN_STARTED',{loaded})
  let summary
  if(spec.kind==='report'||spec.kind==='sheet'){
   await step('打开工作簿副本','openSheet')
   if(spec.kind==='report'){
    const rows=await step('读取销售明细','salesRows')
    const total=rows.reduce((sum,row)=>sum+row.quantity*row.price,0)
    const amount=total.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
    await step('汇总销售额','report',{amount})
    summary='已汇总 '+rows.length+' 条销售明细，销售额合计 ¥'+amount+'。'
   }else{
    await step('定位 '+spec.cell,'locate')
    await step('填写 '+spec.cell,'write')
    await step('核对工作副本','verify')
    summary='已填写并核对 '+spec.cell+'，原文件未修改。'
   }
  }else if(spec.kind==='window'){
   await step('连接选定窗口','connectWindow')
   await step('检查可操作控件','inspect')
   await step('等待确认并操作控件','control')
   summary='应用已确认控件操作，请在原窗口核对结果。'
  }else if(spec.kind==='chrome'){
   await step('配对 Chrome 页面','pair')
   for(const [index,name] of spec.steps.entries())await step(name,'browser',{index})
   summary='已执行 '+spec.steps.length+' 个网页步骤，请在 Chrome 核对结果。'
  }else throw Error('未知任务类型')
  await checkpoint()
  emit('RUN_FINISHED',{result:{summary}})
 }
 self.onmessage=({data})=>{
  if(data.type==='start'&&!runId){
   runId=data.runId
   threadId=data.threadId
   run(data.spec,data.context).catch(e=>emit('RUN_ERROR',{message:e.message||'执行失败'}))
  }else if(data.type==='pause')paused=true
  else if(data.type==='resume'){paused=false;wake?.();wake=null}
  else if(data.type==='reply'&&pending?.callId===data.callId){
   const call=pending
   pending=null
   if(data.error)call.reject(Error(data.error))
   else call.resolve(data.result)
  }
 }
}
function createTaskAgent(){
 const url=URL.createObjectURL(new Blob(['('+taskAgent.toString()+')()'],{type:'text/javascript'}))
 try{return new Worker(url,{name:'Echo Task Agent'})}
 finally{URL.revokeObjectURL(url)}
}
