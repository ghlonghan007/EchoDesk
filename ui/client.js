const paths={
globe:'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M2 12h20M12 2q-9 10 0 20q9-10 0-20',desk:'M4 3h16q2 0 2 2v11H2V5q0-2 2-2M8 21h8m-4-5v5',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
plus:'M5 12h14M12 5v14',search:'M20.7 20.7 16 16M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
skill:'M9 4 12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',chat:'M8 20l-5 1 1-5a9 9 0 1 1 4 4M8 11h.1m3.9 0h.1m3.8 0h.1',
reset:'M3 10a9 9 0 1 1 2 8M3 4v6h6',cloud:'M6 18a5 5 0 1 1 .2-10 6.5 6.5 0 0 1 12.5 2.2A4 4 0 0 1 18 18z',
hybrid:'M8 7h8m-8 10h8M8 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M16 4l3 3-3 3M8 14l-3 3 3 3',
panel:'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2M15 3v18',menu:'M3 6h18M3 12h18M3 18h18',
file:'M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h5',eye:'M2 12Q12-4 22 12 12 28 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
shield:'M12 2q4 3 9 3v6q0 7-9 11-9-4-9-11V5q5 0 9-3M8.5 12l2.5 2.5 5-5',
check:'M5 12l4 4L19 6',x:'M6 6l12 12M6 18 18 6',time:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
copy:'M9 8h10q2 0 2 2v10q0 1-2 1H9q-1 0-1-2V10q0-2 1-2M15 5V3H3v12h2',
send:'M12 20V4m-7 7 7-7 7 7',down:'M6 9l6 6 6-6',play:'M7 4l12 8-12 8z',stop:'M6 6h12v12H6z',
list:'M9 5h12M9 12h12M9 19h12M3 5h1m-1 7h1m-1 7h1',bolt:'M14 2 4 14h7l-1 8 10-13h-7z',log:'M4 3h16v18H4zM8 8h8M8 12h8M8 16h5',folder:'M2 5h8l2 3h10v12H2z',download:'M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5',spark:'M10 3q0 9-8 9 8 0 8 9 0-9 8-9-8 0-8-9M19 2v6m-3-3h6'
}
const I=(n,s=18)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[n]}"/></svg>`
const $=s=>document.querySelector(s),esc=x=>String(x).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),modal=$('#modal')
const modes=['混合','本地','云端'],icons=['hybrid','desk','cloud']
let samples,tasks=[],cur,admin,online,filter='all',menu='',mode=0,draft='',logs=[],revision=0,loading=false,writing=false,reviewing
const invoke=(name,payload={})=>window.echoAPI?window.echoAPI(name,payload):window.__TAURI__.core.invoke(name,payload)
const clock=ms=>new Date(ms).toLocaleTimeString('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit'})
function accept(board){
 if(board.revision<revision)return false
 revision=board.revision
 online=board.online
 logs=board.logs.map(([time,name,msg,id])=>[clock(time),name,msg,id,time])
 tasks=board.tasks.map(t=>{
    const [title,,m,doc,sum,sections]=samples[t.k]
    return {...t,title,m,doc,sum,sections,time:clock(t.time)}
 })
 if(cur===undefined || (cur!==null&&!current())) {cur=tasks[0].id;mode=current().m}
 if(reviewing && modal.open) {
   const item=tasks.find(x=>x.id===reviewing.id)
   if(!item||item.attempt!==reviewing.attempt||!wait(item)){modal.close();notify('审批状态已更新')}
 }
 return true
}
async function sync(){
 if(loading||writing)return
 loading=true
 try{
  const result=await invoke('snapshot',{revision})
  if(!result?.board||writing||!accept(result.board))return
  if(result.focus && tasks.some(x=>x.id===result.focus)){
    cur=result.focus; if(!admin)selectTab(cur); mode=current().m;filter='all';menu=''
    if(modal.open)modal.close()
    if(admin&&wait(current()))review(current())
  }
  render()
 }finally{loading=false}
}
async function change(request){
 const board=await invoke('change',{request})
 accept(board)
}
function switchTo(admin,id=null){return invoke('switch_window',{admin,id})}
async function init(){
 const boot=await invoke('bootstrap')
 admin=boot.admin; samples=boot.samples
 if(!admin&&boot.modelService&&typeof modelUI!=='undefined')modelUI.settings=boot.modelService
 if(!admin&&typeof loadProfiles==='function')loadProfiles(boot.taskProfile)
 if(!admin&&typeof restoreTaskRuns==="function")restoreTaskRuns(boot.taskProfile)
 await sync()
 if(!admin&&boot.agentMemory&&typeof initMemory==='function'){initMemory();render()}
 let lost=false
 setInterval(async()=>{
  try{await sync();if(lost){lost=false;notify('已重新连接本机服务')}}
  catch(e){if(!lost){lost=true;notify('本机服务已断开，请重新启动 Echo')}}
 },700)
}
const steps=t=>{let local=[['读取本地项目资料','扫描下载目录','读取本地更新日志','读取本地销售表','读取本地会议记录'][t.k],['提取任务进展','按文件类型分类','提取关键更新','核对销售数据','提取负责人和日期'][t.k]],cloud=['汇总云端项目记录','汇总云盘文件','读取产品更新日志','核对云端销售记录','汇总云端会议纪要'][t.k]
return t.m===0?[...local.map(x=>[x,1]),['生成'+t.doc,2],['上传至团队云盘',2]]:[[t.m===1?local[0]:cloud,t.m],[local[1],t.m],['生成'+t.doc,t.m]]}
const current=()=>tasks.find(t=>t.id===cur),end=t=>steps(t).length,wait=t=>t.m===0&&t.s===3&&!t.approved&&!t.rejected&&!t.stop,done=t=>t.s===end(t),blocked=t=>!online&&steps(t)[t.s]?.[1]===1&&!t.stop,run=t=>!done(t)&&!wait(t)&&!t.rejected&&!t.stop&&!blocked(t)
const state=t=>t.rejected?['已拒绝','red']:t.stop?['已停止','']:done(t)?['已完成','green']:wait(t)?['待审批','amber']:blocked(t)?['等待上线','amber']:['执行中','purple']
const status=t=>`<span class="status ${state(t)[1]}">${state(t)[0]}</span>`
let toastTimer
function notify(str){clearTimeout(toastTimer);$('#toast').textContent=str;$('#toast').classList.remove('hide');toastTimer=setTimeout(()=>$('#toast').classList.add('hide'),2400)}
const button=(action,icon,title,cls='icon',label='')=>`<button class="${cls}" data-a="${action}" title="${title}" aria-label="${title}">${icon?I(icon):''}${label}</button>`
const nav=(key,ic,name,sel=false,tail='')=>`<button data-a="${key}" class="nav ${sel?'active':''}">${I(ic)}<span class="grow ellipsis">${esc(name)}</span>${tail}</button>`
const count=()=>tasks.filter(wait).length,mark=()=>count()?`<span class="count">${count()}</span>`:''
function machines(){return `<div class="machine row"><div class="badge">${I('desk',19)}</div><div class="grow"><strong>MacBook Air</strong><small><i class="dot ${online?'':'offline'}"></i>本地 · ${online?'在线':'离线'}</small></div><button role="switch" aria-checked="${online}" aria-label="模拟本机上下线" title="模拟本机${online?'离线':'上线'}" data-a="toggle" class="toggle ${online?'on':''}"></button></div><div class="machine row"><div class="badge">${I('cloud',20)}</div><div><strong>Echo Cloud</strong><small><i class="dot"></i>云端 · 在线</small></div></div><p class="tip">${online?'关闭本机连接，已交给云端的任务仍会继续执行。':'本地步骤已暂停。重新连接后，未完成的本地任务将自动继续。'}</p>`}
function details(t){return `<aside class="details"><div class="bar"><h2>执行详情</h2>${t?button('replay','reset','重播任务','replay','重播'):''}</div>
${t?`<div class="progress"><div class="bar">${status(t)}<small>${t.s} / ${end(t)} 步已完成</small></div><div class="meter">${steps(t).map((x,i)=>`<i class="${i<t.s?'done':''}"></i>`).join('')}</div></div><div>${steps(t).map(([name,m],i)=>`<div class="step ${i>t.s?'pending':''}"><span class="check ${i<t.s?'done':i===t.s&&!run(t)?'wait':''}">${i<t.s?I('check',15):i>t.s?'':run(t)?'<span class="spin">'+I('reset',14)+'</span>':I(t.stop||t.rejected?'x':'time',15)}</span><div><strong>${name}</strong><small>${I(icons[m],15)} ${m===1?'本地':'云端'} Agent ${i===t.s?' · '+state(t)[0]:''}</small></div></div>`).join('')}</div>`:'<p class="meta">提交任务后，在这里查看每一步的进展。</p>'}
<div class="env"><h3>运行环境</h3>${machines()}</div></aside>`}
function backend(){
const filters={all:()=>true,wait,done,run},list=tasks.filter(filters[filter]||filters.all)
return `<div class="admin"><div class="page"><div class="bar"><div class="row">${button('left','menu','打开侧栏','icon mobile')}<h1>${({devices:'设备管理',logs:'操作日志',wait:'审批中心'})[filter]||'任务总览'}</h1></div>${button('desktop','desk','返回客户端','btn','返回客户端')}</div>
${filter==='devices'?`<div class="sheet device-sheet">${machines()}</div>`:filter==='logs'?`<div class="sheet">${logs.map(([time,name,act])=>`<div class="log row"><small>${time}</small><div><b>${esc(name)}</b><div class="meta">${esc(act)}</div></div></div>`).join('')}</div>`:`
<div class="stats">${[['all','全部任务'],['wait','待审批'],['done','已完成']].map(([k,n])=>`<button class="stat ${k===filter?'active':''}" data-a="${k}"><span class="row">${I(k==='all'?'grid':k==='wait'?'shield':'check',17)}${n}</span><b class="${k==='wait'?'amber':''}">${tasks.filter(filters[k]).length}</b></button>`).join('')}</div>
<div class="sheet"><div class="bar"><h3>任务列表</h3><input class="search" placeholder="搜索任务" aria-label="搜索任务"></div><div class="record head"><span>任务名称</span><span>执行方式</span><span>状态</span><span class="end">操作</span></div>${list.map(t=>`<button class="record item" data-a="${wait(t)?'review':'detail'}:${t.id}"><span class="ellipsis"><b>${t.title}</b><small>#${t.id} · ${t.time}</small></span><span class="row">${I(icons[t.m],16)}${modes[t.m]}执行</span>${status(t)}<b class="purple end">${wait(t)?'审批':'详情'}</b></button>`).join('')}<div class="task-empty ${list.length?'hide':''}">${filter==='wait'?'暂无待审批任务':'没有匹配的任务'}</div></div>`}
<p class="meta">由 Echo 本机服务同步 · 云端执行与团队云盘为模拟。</p></div></div>`}
function popup(name,content){if(name!=='审批上传请求')reviewing=null;modal.innerHTML=`<div class="modalhead bar"><h2>${name}</h2>${button('dismiss','x','关闭')}</div><div class="modalbody">${content}</div>`;if(!modal.open)modal.showModal();modal.scrollTop=0}
const doc=t=>'<p>'+t.sum+'</p>'+t.sections.map(s=>{let [a,b]=s.split('|');return '<h3>'+a+'</h3><p>'+b+'</p>'}).join('')
function review(t){reviewing={id:t.id,attempt:t.attempt};popup('审批上传请求',`<div class="row"><span class="badge">${I('shield')}</span><h2>${t.title}</h2>${status(t)}</div><div class="kv">${[['申请人','龙汉 · Echo Cloud'],['目标目录','团队云盘 / 项目组'],['上传文件',t.doc+'.md'],['权限范围','仅允许写入一次，不含分享权限']].map(([k,v])=>`<div class="row"><span class="meta">${k}</span>${v}</div>`).join('')}</div><details><summary  class="purple">查看待上传的内容</summary>${doc(t)}</details><div class="modalfoot row"><button data-a="reject:${t.id}" class="btn red">拒绝上传</button><button data-a="approve:${t.id}" class="btn primary">批准本次上传</button></div>`)}
function saveText(t){return '# '+t.doc+'\n\n'+t.sum+'\n\n'+t.sections.map(x=>'## '+x.replace('|','\n\n')).join('\n\n')+'\n\n*Echo 演示数据*'}
