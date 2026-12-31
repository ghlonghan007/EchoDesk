// This is a display-only trace. Only known, non-sensitive summaries cross the
// history boundary. Never serialize the worker request, response or exception.
function callInput(r,tool,args){
 switch(tool){
  case 'openSheet':return r.config.source?'本地工作簿副本':'内置销售示例'
  case 'salesRows':return 'C 列数量、D 列单价'
  case 'report':return '销售明细 · 数量 × 单价'
  case 'locate':case 'verify':return r.config.cell
  case 'write':return r.config.cell+' · 内容已隐藏'
  case 'connectWindow':return '选定窗口'
  case 'inspect':return '当前窗口的可操作控件'
  case 'control':return '一次授权操作'
  case 'pair':return '选定的 Chrome 标签页'
  case 'browser':return '程序第 '+(args.index+1)+' 步 · '+r.steps[args.index].label
 }
 return '参数已隐藏'
}
function callOutput(r,tool,result){
 switch(tool){
  case 'openSheet':return '已打开工作副本'
  case 'salesRows':return '已读取 '+result.length+' 条明细'
  case 'report':return '合计 ¥'+r.amount
  case 'locate':return '已定位单元格'
  case 'write':return '已填写副本'
  case 'verify':return '副本核对通过'
  case 'connectWindow':return '已收到窗口画面'
  case 'inspect':return '找到 '+r.controls.length+' 个控件'
  case 'control':return '已确认'+(result==='click'?'点击':'填写')+'，应用已响应'
  case 'pair':return '已配对并校验页面'
  case 'browser':return '该步骤已完成'
 }
 return '已完成'
}
function beginToolCall(r,step,tool,args){
 const call=step.call={tool,input:callInput(r,tool,args),start:Date.now(),from:r.events.length-1}
 persistRuns()
 paintActions(r)
 return call
}
function endToolCall(r,call,state,output){
 if(!call||call.state)return
 call.state=state
 call.output=output
 if(state!=='interrupted')call.ms=Math.max(0,Date.now()-call.start)
 call.until=r.events.length-1
}
function interruptToolCall(r,state){
 const pending=r.events.findLast(e=>e.call&&!e.call.state)
 if(pending)endToolCall(r,pending.call,state,'未收到完成回执')
}
function flowTime(ms){
 if(ms<1000)return ms+' ms'
 return (ms/1000).toFixed(1)+' 秒'
}
// Setup messages and the final answer stay outside the fold. Preserve
// confirmations and pauses between calls in their original order.
function flowEntry(r,event,i){
 return !r.demo&&event.text!==r.result&&(event.call||i>=2)
}
function agentFlow(r,replay=null,index=r.events.length-1){
 const entries=[]
 let count=0
 const expanded=(replay||r).expandedCalls
 for(let i=0;i<=index;i++){
  const event=r.events[i],call=event.call
  if(!flowEntry(r,event,i))continue
  if(!call||call.from>index){
   const content=I('pulse',12)+esc(event.text)
   entries.push(replay?'<button class="flow-note '+(i===index?'current':'')+'" data-seek="'+i+'">'+content+'</button>':'<div class="flow-note">'+content+'</div>')
   continue
  }
  count++
  const state=call.until<=index?call.state:'running'
  const done=state!=='running'
  const status=taskStates[state]||'执行中'
  const elapsed=state==='completed'?flowTime(call.ms):status
  const open=expanded?.has(String(i))||false
  const icon=state==='completed'?'check':state==='failed'?'x':'pulse'
  const seek=replay?'<button class="call-seek" data-seek="'+i+'" title="定位到此步" aria-label="定位到'+esc(event.text)+'">'+I('play',13)+'</button>':''
  entries.push('<div class="call-item'+(replay&&i===index?' current':'')+(state==='failed'?' failed':'')+'">'+
   '<div class="row"><button class="call-toggle" data-fold="'+i+'" aria-expanded="'+open+'">'+
   I(icon,13)+'<span class="grow">'+esc(event.text)+'</span><small>'+esc(elapsed)+'</small>'+I('right',12)+'</button>'+seek+'</div>'+
   '<div class="call-info" '+(open?'':'hidden')+'><div class="bar"><code>'+esc(call.tool)+'</code><small>#'+esc(event.callId)+'</small></div>'+
   '<dl><dt>状态</dt><dd>'+esc(status)+'</dd><dt>时间</dt><dd>'+taskTime(call.start)+(done&&call.ms!=null?' · '+flowTime(call.ms):'')+'</dd>'+
   '<dt>参数</dt><dd>'+esc(call.input)+'</dd>'+
   (done?'<dt>返回</dt><dd>'+esc(call.output)+'</dd>':'')+'</dl></div></div>')
 }
 if(!entries.length)return ''
 const open=expanded?.has('all')||false
 return '<div class="agent-flow" data-run="'+r.id+'"><button class="flow-toggle" data-fold="all" aria-expanded="'+open+'">'+
  I('branch',14)+'<span>执行过程</span><small>'+(count?count+' 次工具调用':entries.length+' 条记录')+'</small>'+I('right',13)+'</button>'+
  '<div class="flow-items" '+(open?'':'hidden')+'>'+entries.join('')+'</div></div>'
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-fold]')
 if(!btn)return
 const flow=btn.closest('.agent-flow')
 const owner=flow.closest('#reviewMessages')?playback:taskRuns.find(r=>r.id===flow.dataset.run)
 if(!owner)return
 const key=btn.dataset.fold
 const expanded=owner.expandedCalls??=new Set()
 const panel=key==='all'?flow.querySelector('.flow-items'):btn.closest('.call-item').querySelector('.call-info')
 panel.hidden=!panel.hidden
 btn.setAttribute('aria-expanded',String(!panel.hidden))
 if(panel.hidden)expanded.delete(key)
 else expanded.add(key)
})
