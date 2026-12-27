'use strict'
let connected=false,serviceUp=true
window.echoAPI=async function(cmd,data={}){
 const resp=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Echo-Local':'1'},body:JSON.stringify({cmd,...data})})
 if(!resp.ok)throw new Error((await resp.text()).slice(0,150))
 return resp.json()
}
const pages={all:'任务总览',wait:'审批中心',devices:'设备管理',logs:'操作日志'}
const offline='本机服务已停止。打开 Echo 客户端即可启动服务。'
const hashId=()=>Number(location.hash.match(/^#review=(\d+)$/)?.[1])||null
let pendingId=hashId()
function updateConnection(){
 const s=$('#connection')
 if(s){s.textContent=serviceUp?(connected?'客户端在线':'客户端未连接'):'服务已断开';s.classList.toggle('off',!connected||!serviceUp)}
 const b=$('[data-a="desktop"]')
 if(b){b.disabled=!connected;b.title=connected?'切换到 Echo 客户端':'请先打开 Echo 客户端'}
}
function draw(){
 const query=$('.search')?.value,focused=document.activeElement?.matches('.search'),y=$('.admin')?.scrollTop||0
 $('#app').innerHTML=`<div class="admin-frame"><aside>
 <div class="brand"><svg viewBox="0 0 30 30" width="27" height="27" fill="none" stroke="#17191a" stroke-linecap="round" stroke-width="3.2"><path d="M3 12v6m6-12v18m6-21v24m6-19v14m6-10v6"/></svg>Echo</div>
 <div class="label">管理后台</div>
 ${Object.entries(pages).map(([k,n],i)=>nav(k,['grid','shield','desk','log'][i],n,filter===k||(filter==='done'&&k==='all'),k==='wait'?mark():'')).join('')}
 <div class="grow"></div><div class="linkstate"><b id="connection"></b><small>${location.host}</small></div>
 </aside>${backend()}</div>`
 $('.admin').scrollTop=y
 if(query&&$('.search')){$('.search').value=query;search(query);if(focused)$('.search').focus()}
 updateConnection()
}
function search(q){
 let hits=0
 for(const el of document.querySelectorAll('.item')){
  const visible=el.textContent.toLowerCase().includes(q.toLowerCase().trim())
  el.classList.toggle('hide',!visible)
  if(visible)hits++
 }
 const empty=$('.task-empty')
 empty?.classList.toggle('hide',hits>0)
 if(empty)empty.textContent=q?'没有匹配的任务':filter==='wait'?'暂无待审批任务':'暂无任务'
}
function detail(t){
 popup(t.title,`<div class="row">${status(t)} ${modes[t.m]}执行 · #${t.id}</div><div class="kv">${esc(t.p)}</div>
 ${t.s>=3?'<details><summary>查看生成的文档</summary>'+doc(t)+'</details>':''}
 <h3>执行记录</h3>${logs.filter(x=>x[3]===t.id).slice(0,10).map(x=>'<div class="meta">'+esc(x[0])+'　'+esc(x[2])+'</div>').join('')||'<div class="meta">暂无记录</div>'}
 ${connected?`<div class="modalfoot row"><button class="btn primary" data-a="open:${t.id}">在客户端查看</button></div>`:''}`)
}
async function poll(){
 if(loading||writing)return
 loading=true
 try{
  if(!samples){samples=(await invoke('bootstrap')).samples;admin=true}
  const result=await invoke('snapshot',{revision})
  if(writing)return
  const wasDown=!serviceUp;serviceUp=true;connected=result.connected
  if(result.board&&accept(result.board))draw()
  else if(wasDown)draw()
  updateConnection()
  if(pendingId){
   const item=tasks.find(x=>x.id===pendingId);pendingId=null
   history.replaceState(null,'','/')
   if(item){if(wait(item))review(item);else detail(item)}
   else notify('未找到指定任务')
  }
 }catch(e){
  serviceUp=false;connected=false;updateConnection()
  if(!tasks.length)$('#app').textContent=offline
 }finally{loading=false}
}
document.addEventListener('input',e=>{if(e.target.matches('.search'))search(e.target.value)})
document.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-a]')
 if(!btn||writing)return
 const [a,id]=btn.dataset.a.split(':'),t=tasks.find(x=>x.id===Number(id))
 if(modal.open)modal.close()
 writing=true
 try{
   if(a==='dismiss')return
   if(a in pages||a==='done'){filter=a;if($('.search'))$('.search').value='';draw();return}
   if(!serviceUp)throw Error(offline)
   if(a==='review'&&t&&wait(t)){review(t);return}
   if(a==='detail'&&t){detail(t);return}
   if(a==='open'||a==='desktop'){await invoke('focus',{id:t?.id||0});notify('已通知桌面客户端');return}
   if(a==='approve'||a==='reject'){
    if(!t||!wait(t)||reviewing?.id!==t.id||reviewing.attempt!==t.attempt)throw Error('申请已更新，请重新查看')
    await change({action:'review',id:t.id,attempt:reviewing.attempt,approve:a==='approve'})
    reviewing=null;notify(a==='approve'?'已批准本次模拟上传':'已拒绝，文档保留在工作区')
   }else if(a==='toggle'){await change({action:'toggle'})}
   draw()
 }catch(e){notify(e.message||String(e))}
 finally{writing=false}
})
window.addEventListener('hashchange',()=>{pendingId=hashId();poll()})
poll();setInterval(poll,1000)
