Object.assign(paths,{
 home:'M3 11 12 3l9 8v10h-6v-7H9v7H3z',branch:'M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6M18 9a3 3 0 1 1 0-6 3 3 0 1 1 0 6M18 9c0 7-9 3-9 9',
 more:'M5 12h.2M12 12h.2M19 12h.2',back:'M4 12h16M4 12l7-7M4 12l7 7',next:'M4 12h16M20 12l-7-7m7 7-7 7',
 right:'M9 6l6 6-6 6',pages:'M9 3h8l4 4v11H9zM16 3v5h5M5 7H3v15h13v-1',
 checklist:'M3 6l2 2 4-5M3 15l2 2 4-5M12 6h9M12 15h9',collapse:'M6 8l6-5 6 5M6 16l6 5 6-5',
 box:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10',reply:'M9 5l-6 6 6 6M3 11h11q7 0 7 9',server:'M3 3h18v7H3zM3 14h18v7H3zM7 6h1m-1 11h1',
 clock:'M5 6a9 9 0 1 1-1 10M3 3v6h6m3-2v5l3 2',pulse:'M2 12h5l3-9 4 18 3-9h5',bell:'M3 17h18l-2-4V9a7 7 0 0 0-14 0v4zM10 21h4',
 split:'M2 4h20v16H2zM12 4v16',moon:'M19 15a9 9 0 0 1-10-11 9 9 0 1 0 11 11Z',term:'M2 4h20v16H2zM6 9l3 3-3 3m6 0h5',up:'M12 20V4m-6 6 6-6 6 6'
})
const ib=(a,ic,title,sel=false,size=15)=>`<button class="ib ${sel?'active':''}" title="${esc(title)}" aria-label="${esc(title)}" data-a="${a}">${I(ic,size)}</button>`
const glyph=`<span class="glyph">${I('box',11)}</span>`
const pets=[
 '<path fill="#dc7b43" d="M4 21L6 6l9 6q5-2 10 0l8-6 2 17q3 13-16 14Q0 37 4 21Z"/><path fill="#ffdeb6" d="M6 27q4-7 13-3 13-5 15 6-13 10-28 0"/>',
 '<path fill="#d4a540" d="M2 18L7 11l6-4 5 3 5-5 4 7 7 2-1 7 5 6-7 4-1 7H7L4 31 0 29 3 24Z"/><ellipse fill="#ffe6a2" cx="19" cy="23" rx="14" ry="12"/>',
 '<path fill="#3d506b" d="M2 36Q0 4 19 5q17 0 17 31"/><path fill="#faf3e2" d="M6 36q0-29 13-20 13-9 13 20"/>',
 '<path fill="#398777" d="M0 35q0-17 9-19-4-11 7-11l8 4q13 4 11 16l-7 4 7 7"/><path fill="#ffe9b9" d="M5 37q2-25 16-23 16-1 13 12l-10 3 4 8"/>'
]
function pet(n){return `<svg viewBox="0 0 38 38" class="pet" aria-hidden="true"><rect width="38" height="38" fill="${['#b5dbf5','#c0dfff','#aed7f4','#b7e2d7'][n]}"/><g stroke="#38322f" stroke-width="1.2" stroke-linejoin="round">${pets[n]}</g><g fill="#262727"><ellipse cx="14" cy="21" rx="1.4" ry="2"/><ellipse cx="25" cy="21" rx="1.4" ry="2"/></g><path d="M17 24q2 3 4 0" fill="none" stroke="#3b3331" stroke-width="1.4" stroke-linecap="round"/><path d="M8 25h3m17 0h3" stroke="#e78f7c" stroke-width="2" stroke-linecap="round"/></svg>`}
const bots=['项目助理','文件整理员','调研助手','会议助手']
let left=true,right=false,panel=0,openFolders=new Set(['reports']),searchFiles=false,fileQuery='',tabs=['new'],active='',trail=[],point=-1,drafts={},auto=true
const getTask=id=>tasks.find(t=>t.id===Number(id))
const botIndex=t=>[0,1,2,0,3][t.k]
const token=t=>String(t.id)
const isLive=k=>isLiveChat(k)||k==='liveRoom'
const isFile=k=>k.startsWith('doc')||k==='readme'||['history','plaza','agents','records'].includes(k)
function selectTab(key,remember=true){
 key=String(key)
 if(active){drafts[active]=[draft,mode,auto]}
 if(!tabs.includes(key))tabs.push(key)
 active=key
 if(remember&&trail[point]!==key){trail=trail.slice(0,point+1);point=trail.push(key)-1}
 const t=getTask(key.replace('doc',''))
 if(t)cur=t.id;else if(chatTab(key)||isLive(key))cur=null
 ;[draft,mode,auto]=drafts[key]||['',t?.m||0,true]
}
function tabName(key){
 if(profileFor(key))return esc(profileFor(key).name)
 if(chatTab(key))return key==='new'?'Echo Chat':'Echo Chat · '+key.slice(4).split('-')[0]
 if(isLive(key))return key==='live'?'直播副驾':'直播间'
 if(key==='readme')return 'README.md'
 if(key==='history')return 'Tasks'
 if(key==='plaza')return 'Agent 广场'
 if(key==='agents')return 'Agent'
 if(key==='records')return '执行记录'
 const t=getTask(key.replace('doc',''));return t?(key.startsWith('doc')?t.doc+'.md':t.title):'任务'
}
function tabBar(){
 return `<div class="top tabs" data-tauri-drag-region>${!left?ib('left','panel','展开左侧边栏'):''}<div class="tablist">${tabs.map(k=>`<div class="tab ${k===active?'selected':''}" data-tab="${k}" draggable="true"><button class="label" title="${tabName(k)}" data-a="tab:${k}">${isLive(k)?I(isLiveChat(k)?'pulse':'play',14):chatTab(k)?I('spark',14):isFile(k)?I(k==='history'?'list':'file',14):glyph}<span class="cut">${tabName(k)}</span></button>${ib('closeTab:'+k,'x','关闭 '+tabName(k),false,13)}</div>`).join('')}</div>${ib('new','plus','新标签页 ⌘T',false,17)}<div class="grow" data-tauri-drag-region></div>${mem.enabled&&!right&&!activeRun&&!isLive(active)&&hasComponent(active,'memory')?ib('panel:4','clock','会话与记忆',false,16):''}${ib('more','more','工作区选项',false,18)}${right||dockRun||isLive(active)||(profileFor(active)&&!agentPanes(active).length)?'':ib('right','panel','展开右侧边栏')}</div>`
}
function leftPane(){
 return `<aside class="left col"><div class="top" data-tauri-drag-region><span class="product" data-tauri-drag-region>Echo</span>${ib('left','panel','收起左侧边栏 ⌘B')}<div class="grow"></div></div>
 <button class="lookup" data-a="search">${I('search',16)}搜索任务<span class="grow"></span><small>⌘ K</small></button>
 <div class="side-nav"><div class="row-heading">工作空间</div>
 ${nav('tab:plaza','grid','Agent 广场',active==='plaza')}
 ${nav('tab:agents','skill','Agent',active==='agents')}
 ${nav('liveAgent','pulse','直播副驾',isLive(active)&&liveKey()==='live')}
 ${agentSideLinks()}
 ${nav('history','checklist','Tasks',active==='history')}
 ${nav('tab:records','clock','执行记录',active==='records')}
 </div><div class="grow"></div><div class="side-note">输入 /task 新建任务</div><div class="resizer" data-resize="left"></div></aside>`
}
function fileLine(t){return `<div class="change"><div class="bar"><span>1 个已生成的文件　<span class="added">+${saveText(t).trim().split('\n').length}</span></span>${ib('download:'+t.id,'download','下载文档',false,14)}</div>
 <button class="fileline" data-a="doc:${t.id}">${I('file',15)}<span class="cut">${t.doc}.md</span><small>${folderFor(t)}/</small><span class="added">+${saveText(t).trim().split('\n').length}</span>${I('right',14)}</button></div>`}
function bodyText(t){
 if(t.k!==0)return doc(t)
 return `<p>已整理本周的项目进展。三个项目共完成 <b>12 项任务</b>，还有两项需要跟进。</p>
 <table><thead><tr><th>项目</th><th>已完成</th><th>本周进展</th></tr></thead><tbody><tr><td>Echo 客户端</td><td>5 项</td><td>多会话切换、流式输出</td></tr><tr><td>管理后台</td><td>4 项</td><td>任务列表、审批记录</td></tr><tr><td>云端服务</td><td>3 项</td><td>任务调度、断点恢复</td></tr></tbody></table>
 <p><b>延期风险：</b>文件预览还在等格式适配，云盘联调需要管理员开通测试目录。</p>
 <p><b>下周计划：</b>周一确认预览格式，周三完成云盘联调，周五演示完整流程。</p>`
}
function thread(t){
 const message=t.s>=3?bodyText(t):`<p>${t.stop?'任务已停止。':blocked(t)?'本机已离线，重新连接后会继续执行。':steps(t)[t.s][0]+'…'}</p>`
 const notice=wait(t)?`周报或文档已生成，上传到团队云盘前需要管理员批准。<button class="link" data-a="review:${t.id}">前往审批</button>`.replace('周报或文档',t.doc):t.rejected?'本次上传已被拒绝，文档保存在工作区。':done(t)&&t.m===0?'已模拟上传到团队云盘 / 项目组 · 版本 1':t.approved?'正在模拟上传…':blocked(t)?'<button class="link" data-a="toggle">重新连接</button>':''
 return `<div class="thread-inner"><div class="request">${esc(t.p)}</div><div class="row byline">${ib('reuse','reply','重新编辑指令',false,13)} ${t.time}</div>
 <button class="activity" data-a="panel:3">${I('term',14)} 已执行 ${t.s} 个步骤　·　${state(t)[0]} ${I('right',12)}</button>
 <div class="message">${message}${notice?`<p class="notice">${notice}</p>`:''}</div>
 <div class="tools row">${t.s>=3?ib('copy','copy','复制文档',false,14):''}${ib('reuse','reply','编辑请求',false,14)}${ib('replay','reset','重播任务',false,14)}${ib('top','up','回到顶部',false,14)}${run(t)||blocked(t)?button('stop','stop','停止任务','btn','停止'):''}<span>${t.time}</span></div>
 ${t.s>=3?fileLine(t):''}</div>`
}
function samplesList(){return taskEntry()+chatCommands()+samples.map((s,i)=>nav('fill:'+i,icons[s[2]],s[0],false,`<small>${modes[s[2]]}</small>`)).join('')}
function compose(){
 const custom=profileFor(active)
 const options=custom?(menu==='mode'?nav('model:settings','server','模型服务'):taskEntry()+commandHints(custom)):menu==='task'?taskEntry():menu==='mode'?nav('mode:auto','spark','Auto · 自动选择',auto)+modes.map((n,i)=>nav('mode:'+i,icons[i],n+'执行',!auto&&i===mode)).join('')+modelOptions():samplesList()
 return `<div class="compose">${menu?`<div class="chooser ${menu==='mode'?'at-end':''}"><div class="row-heading">${menu==='mode'?'示例执行方式':'示例技能'}</div>${options}</div>`:''}
 <div class="inputbox"><textarea aria-label="任务描述" id="prompt" maxlength="500" placeholder="输入消息，或用 /task 新建任务">${esc(draft)}</textarea>
 <div class="bar"><div class="row">${ib('examples','plus','添加示例任务',false,17)}${ib('permissions','shield','权限和审批')}</div>
 <div class="row"><button class="pick" data-a="mode">${glyph} ${custom?esc(modelUI.settings?.model||'配置模型'):chatModeLabel()} ${I('down',12)}</button>${ib('skills','skill','技能库')}<button aria-label="发送任务" data-a="submit" class="send" ${draft.trim()?'':'disabled'}>${I('send',18)}</button></div></div></div>
 <div class="metafoot">${custom?commandHints(custom):`<button data-a="panel:1">${I('server',13)} MacBook Air</button><button data-a="panel:0">${I('folder',13)} ${projectName()}</button><button data-a="history">${I('branch',13)}<span class="cut">${branchName()}</span></button>`}</div></div>`
}
function projectName(){return [1,3].includes(current()?.k)?'data-tools':'echo-agent'}
function branchName(){return ['main','main','research','quarterly-report','docs/meetings'][current()?.k??0]}
const folderFor=t=>['reports','downloads','research','reports','meetings'][t.k]
function documentPane(){
 const t=current()
 if(active==='plaza')return `<section class="doc scroll"><article><h1>Agent 广场</h1><h3>本机 Agent</h3>${nav('liveAgent','pulse','直播副驾 · 聊天与实时采集')}${agentSideLinks()}<p class="meta">按组织和部门发现可用 Agent · 以下为演示数据</p><h3>项目组</h3>${[0,2].map(n=>nav('open:'+tasks.find(t=>botIndex(t)===n).id,'skill',bots[n])).join('')}<h3>运营组</h3>${[1,3].map(n=>nav('open:'+tasks.find(t=>botIndex(t)===n).id,'skill',bots[n])).join('')}</article></section>`
 if(active==='agents')return `<section class="doc scroll"><article>${agentCatalog()}<button class="btn primary" data-a="execution">新建任务</button><p class="meta">工作区中的演示 Agent</p>${bots.map((name,n)=>nav('open:'+tasks.find(t=>botIndex(t)===n).id,'skill',name)).join('')}</article></section>`
 if(active==='records')return recordsPane()
 if(active==='history')return `<section class="doc scroll"><article><div class="bar"><h1>Tasks</h1><button class="btn" data-a="execution">新建任务</button></div>${taskHistory()}<h3>演示任务</h3><div class="meta">共 ${tasks.length} 条 · ${count()} 条待审批</div>${tasks.map(x=>`<button class="lineitem" data-a="open:${x.id}">${I(icons[x.m],15)}<span class="grow cut">${x.title} <small>#${x.id} · ${x.time}</small></span>${status(x)}</button>`).join('')}</article></section>`
 if(active==='readme')return `<section class="doc scroll"><article><h1>Echo 工作区</h1><p>这是本机演示工作区。输入 /task 创建任务，确认开始后在右侧查看实时画面和日志。点击顶部工作区选项可打开独立小窗录制程序。</p><h3>常用快捷键</h3><p>⌘ K　搜索任务<br>⌘ T　打开新会话<br>⌘ B　切换左栏<br>⌘ ⇧ E　打开文件树<br>⌘ ⇧ G　查看文件变化</p><h3>演示范围</h3><p>项目与文件树使用示例数据，不会扫描真实仓库。Rust 会保存任务记录，导出文档时才会向下载目录写入文件。云端、模型和审批为模拟。</p></article></section>`
 return `<section class="doc scroll"><article><div class="bar"><small>${folderFor(t)} / ${t.doc}.md</small>${button('download:'+t.id,'download','下载文档','btn','下载')}</div><h1>${t.doc}</h1>${t.s>=3?doc(t):'<p>正在等待任务生成文档。</p>'}<br><button class="link" data-a="open:${t.id}">返回任务</button></article></section>`
}
function center(){
 if(isLive(active))return `<main class="center col">${tabBar()}<section id="liveHost"></section></main>`
 const t=current()
 const messages=chatTasks()
 const profile=profileFor(active)
 const empty=`<div class="blank">${pet(0)}<h2>${profile?esc(profile.name):'Echo Chat'}</h2><p>${profile?esc(profile.instructions||'开始新对话'):'输入 /task 发起任务'}</p>${taskEntry()}</div>`
 return `<main class="center col">${tabBar()}${isFile(active)?documentPane():`<section class="pane"><div class="pane-tools">${hasComponent(active,'execution')?ib('panel:3','checklist','执行详情',false,15):''}${ib('more','more','更多操作',false,16)}</div><div class="thread scroll">${t?thread(t):messages?'':empty}${messages}</div>${t?`<div class="scrollmap"><button data-a="top" aria-label="回到请求"></button><button data-a="bottom" aria-label="转到最新结果"></button></div>`:''}${compose()}</section>`}</main>`
}
function files(){
 const list=tasks.filter(t=>t.s>=3&&([1,3].includes(t.k)===(projectName()==='data-tools')))
 const groups=[...new Set(list.map(folderFor))].sort()
 const q=searchFiles?fileQuery.toLowerCase():''
 const rows=groups.map(folder=>{
   const matches=list.filter(t=>folderFor(t)===folder&&(folder+t.doc+'.md').toLowerCase().includes(q))
   if(!matches.length)return ''
   const expanded=openFolders.has(folder)||!!q
   return `<button class="entry" data-a="folder:${folder}" aria-expanded="${expanded}">${I(expanded?'down':'right',12)}${I('folder',14)}${folder}</button>${expanded?`<div class="filechild">${matches.map(x=>`<button class="entry leaf ${active==='doc'+x.id?'active':''}" data-a="doc:${x.id}">${I('file',13)}<span class="cut">${x.doc}.md${matches.filter(y=>y.k===x.k).length>1?' · '+x.id:''}</span><span class="flag">A</span></button>`).join('')}</div>`:''}`
 }).join('')+('readme.md'.includes(q)?`<button class="entry leaf ${active==='readme'?'active':''}" data-a="tab:readme">${I('file',13)} README.md</button>`:'')
 return `<div class="treehead row"><b class="grow">${projectName()}</b>${ib('findFile','search','搜索文件',searchFiles,13)}${ib('foldFiles','collapse','全部折叠',false,14)}${ib('refresh','reset','刷新文件列表',false,13)}${ib('more','more','工作区选项')}</div><div class="tree scroll">${searchFiles?`<input id="fileSearch" class="search" value="${esc(fileQuery)}" placeholder="搜索文件…" aria-label="搜索文件">`:''}<div class="treerows">${rows||'<div class="hint">没有匹配的文件</div>'}</div></div>`
}
function agents(){
 return `<div class="treehead row"><b class="grow">智能体</b>${ib('skills','plus','添加任务')}</div><div class="scroll tree">${nav('liveAgent','pulse','直播副驾',isLive(active))}${bots.map((b,n)=>{const t=tasks.find(x=>botIndex(x)===n);return `<button class="lineitem" data-a="open:${t.id}">${pet(n)}<span class="grow">${b}<small>${modes[t.m]}执行</small></span>${status(t)}</button>`}).join('')}<div class="env"><h3>运行环境</h3>${machines()}</div></div>`
}
function changes(){
 const list=tasks.filter(t=>t.s>=3&&([1,3].includes(t.k)===(projectName()==='data-tools')))
 return `<div class="treehead row"><b class="grow">文件变化</b>${I('branch',13)} ${branchName()}</div><div class="scroll tree"><div class="row-heading">已生成 · ${list.length} 个文件</div>${list.map(x=>`<button class="lineitem" data-a="doc:${x.id}">${I('file',15)}<span class="cut grow">${x.doc}.md<small>${folderFor(x)}/ · #${x.id}</small></span><span class="added">+${saveText(x).trim().split('\n').length}</span></button>`).join('')}<div class="hint">这里仅展示演示任务生成的文档。</div></div>`
}
function rightPane(){
 if(isLive(active))return '<aside class="right" hidden></aside>'
 if(profileFor(active)){
  const panes=agentPanes(active),selected=panes.find(c=>c.pane===panel)||panes[0]
  if(!selected)return '<aside class="right" hidden></aside>'
  return `<aside class="right col" data-source="${selected.source}"><div class="resizer" data-resize="right"></div><div class="top" data-tauri-drag-region>${panes.map(c=>ib('panel:'+c.pane,c.icon,c.title,c===selected,16)).join('')}<span class="grow"></span>${ib('right','panel','收起右侧边栏')}</div>${right?selected.render():''}</aside>`
 }
 return `<aside class="right col"><div class="resizer" data-resize="right"></div><div class="top" data-tauri-drag-region>${[['pages','资源管理器 ⌘⇧E'],['grid','智能体'],['branch','文件变化 ⌘⇧G'],['checklist','执行详情'],...(mem.enabled?[['clock','会话与记忆']]:[])].map(([ic,label],i)=>ib('panel:'+i,ic,label,panel===i,16)).join('')}<span class="grow" data-tauri-drag-region></span>${ib('right','panel','收起右侧边栏',false,16)}</div>${[files,agents,changes,()=>`<div class="scroll">${details(current())}</div>`,memoryPane][panel]()}</aside>`
}
function footer(){
 const t=current()
 return `<footer><button data-a="panel:3">${I('pulse',14)} ${t?state(t)[0]:'就绪'} ${t?`<span class="pbar">${steps(t).map((_,i)=>`<i class="${i>=t.s?'todo':''}"></i>`).join('')}</span>${t.s}/${end(t)} 步`:''}</button><button data-a="toggle" title="模拟本机上下线"><span class="dot ${online?'':'offline'}"></span>本地 ${online?'在线':'离线'}</button><button data-a="panel:1">${I('cloud',14)}云端模拟</button><span class="grow"></span>${ib('history','list','任务历史')}${ib('skills','skill','技能库')}<button data-a="admin">${I('shield',14)} 管理后台 ${mark()}</button></footer>`
}
function administration(){
 return `<div class="admin-frame"><aside><h3>Echo　管理后台</h3>${nav('all','grid','任务总览',filter==='all'||filter==='done')}${nav('wait','shield','审批中心',filter==='wait',mark())}${nav('devices','desk','设备管理',filter==='devices')}${nav('logs','log','操作日志',filter==='logs')}<div class="grow"></div>${nav('reset','reset','重置演示')}</aside>${backend()}</div>`
}
function render(){
 if(active==='records'&&!admin){
  right=false
  if(dockRun&&!activeRun)hideRun(false)
 }else if(playback)closePlayback()
 const prev=document.activeElement, focus=prev?.id,pos=prev?.selectionStart
 const scrolls=['.thread','.doc','.right .scroll','.admin'].map(sel=>[sel,$(sel)?.scrollTop||0])
 const q=$('.admin .search')?.value
 if(admin)$('#app').innerHTML=administration()
 else{
   const valid=k=>isLive(k)||chatTab(k)||['history','readme','plaza','agents','records'].includes(k)||getTask(k.replace('doc',''))
   if(!active)selectTab('new')
   tabs=tabs.filter(valid)
   if(!valid(active)){
     trail=trail.filter(valid);point=trail.length-1
     selectTab(cur??'new')
   }
   $('#app').innerHTML=`<div class="workspace ${left?'':'no-left'} ${right?'':'no-right'}">${leftPane()}${center()}${rightPane()}</div>${footer()}`
   if(active==='records'&&playback)paintPlayback(true)
   const tab=$('.tab.selected')
   if(tab)tab.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 window.echoLiveAgent?.mount(admin?'':active,tabs)
 for(const [sel,y] of scrolls){const el=$(sel);if(el)el.scrollTop=y}
 if(q&&$('.admin .search')){const f=$('.admin .search');f.value=q;find(f);if(prev?.matches('.admin .search'))f.focus()}
 if(focus&&/^(prompt|fileSearch|memQuery|task[A-Za-z0-9]+)$/.test(focus)&&$('#'+focus)&&!modal.open){const el=$('#'+focus);el.focus({preventScroll:true});if(pos!=null)el.setSelectionRange(pos,pos)}
}
function find(f){
 const box=f.closest('.sheet,.modalbody'),items=[...box.querySelectorAll('.item')]
 const q=f.value.trim().toLowerCase();let n=0
 for(const el of items){const show=(el.textContent+' '+(el.dataset.query||'')).toLowerCase().includes(q);el.classList.toggle('hide',!show);if(show)n++}
 box.querySelector('.task-empty').classList.toggle('hide',!!n)
}
// Only reorder tabs within this window. External drops are ignored.
let draggedTab
document.addEventListener('dragstart',e=>{
 const el=e.target.closest('[data-tab]')
 if(!el)return
 draggedTab=el.dataset.tab
 e.dataTransfer.effectAllowed='move'
 e.dataTransfer.setData('text/plain',tabName(draggedTab))
})
document.addEventListener('dragover',e=>{
 if(!draggedTab)return
 const over=e.target.closest('[data-tab]')
 if(!over)return
 e.preventDefault()
 document.querySelectorAll('.tab.drop').forEach(el=>el.classList.remove('drop'))
 if(over.dataset.tab!==draggedTab)over.classList.add('drop')
})
document.addEventListener('drop',e=>{
 const over=e.target.closest('[data-tab]')
 if(!draggedTab||!over)return
 e.preventDefault()
 const from=tabs.indexOf(draggedTab),to=tabs.indexOf(over.dataset.tab)
 if(from>=0&&to>=0)tabs.splice(to,0,tabs.splice(from,1)[0])
 draggedTab=null
 render()
})
document.addEventListener('dragend',()=>{
 draggedTab=null
 document.querySelectorAll('.tab.drop').forEach(el=>el.classList.remove('drop'))
})
function jump(k,remember=true){
 const liveOwner=tabs.find(isLiveChat)
 if(isLiveChat(k)&&liveOwner&&liveOwner!==k)return notify('请先关闭当前直播间和副驾标签，避免串用浏览器')
 if(k!==active&&profileFor(active)){right=false;panel=0}
 if(k!==active&&profileFor(k)?.messages==='chat'){
  if(dockRun&&!activeRun)hideRun(false)
  const panes=agentPanes(k)
  panel=panes[0]?.pane??0
  right=!!panes.length&&!dockRun
  if(right&&innerWidth<1010)left=false
 }

 if(isLive(k)){
  right=false
  if(dockRun&&!activeRun)hideRun(false)
  if(k==='liveRoom'&&!liveOwner)tabs.push('live')
 }
 selectTab(k,remember)
 if(profileFor(k)&&panel===4&&right)openMemory()
 else render()
 const el=$('.thread,.doc');if(el)el.scrollTop=0
 if(chatTab(k))$('#prompt')?.focus()
}
function resetUI(){
 chatSessions.clear()
 menu=draft='';cur=tasks[0].id;mode=0;auto=true;active='';tabs=['new'];trail=[];point=-1;drafts={};panel=0;filter='all';render()
}
function sizePane(key,value){
 const limit=key==='left'?Math.min(400,innerWidth-(right?$('.right').offsetWidth:0)-380):Math.min(560,innerWidth-(left?$('.left').offsetWidth:0)-380)
 document.documentElement.style.setProperty('--'+key,Math.max(210,Math.min(value,limit))+'px')
}
document.addEventListener('pointerdown',e=>{
 const key=e.target.dataset.resize
 if(!key)return
 e.preventDefault()
 e.target.classList.add('resizing')
 const move=ev=>{
   sizePane(key,key==='left'?ev.clientX:innerWidth-ev.clientX)
 }
 function finish(){e.target.classList.remove('resizing');window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',finish);window.removeEventListener('blur',finish)}
 window.addEventListener('pointermove',move);window.addEventListener('pointerup',finish);window.addEventListener('blur',finish)
})
window.addEventListener('resize',()=>{
 if(admin||!$('.workspace'))return
 if(innerWidth<1010&&left&&right){right=false;render()}
 if(left&&right&&$('.center').offsetWidth<365){document.documentElement.style.removeProperty('--left');document.documentElement.style.removeProperty('--right')}
})
document.addEventListener('input',e=>{
 const f=e.target
 if(f.id==='prompt'){
   draft=f.value;$('.send').disabled=!draft.trim()
   if(draft==='/'||draft==='@'){menu='examples';render()}
   else if(/^\/?t(?:[ae](?:s(?:k)?)?)?$/i.test(draft)){
    if(menu!=='task'){menu='task';render()}
   }
   else if(menu){menu='';$('.chooser')?.remove()}
 }else if(f.id==='fileSearch'){fileQuery=f.value;render()}
 else if(f.matches('.search'))find(f)
})
document.addEventListener('keydown',e=>{
 if(e.isComposing)return
 if(modal.open){
   if(e.key==='Enter'&&e.target.id==='taskSearch'){const b=modal.querySelector('.item:not(.hide) button');if(b){e.preventDefault();b.click()}}
   return
 }
 if(e.key==='Escape'){
   if(menu){menu='';render()}else if(searchFiles){searchFiles=false;fileQuery='';render()}
   return
 }
 if(admin)return
 if(e.metaKey){
   const key=e.key.toLowerCase(),action=({'k':'search','b':'left','t':'new','[':'back',']':'forward'})[key]||(e.shiftKey?({e:'panel:0',g:'panel:2'})[key]:'')
   if(action){e.preventDefault();act(action)}
 }
 if(e.key==='Enter'&&!e.shiftKey&&e.target.id==='prompt'){e.preventDefault();act('submit')}
})
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-a]')
 if(btn)act(btn.dataset.a)
 else if(menu){menu='';render()}
 else if(e.target===modal){const q=modal.getBoundingClientRect();if(e.clientX<q.left||e.clientX>q.right||e.clientY<q.top||e.clientY>q.bottom)modal.close()}
})
async function act(action){
 if(writing)return
 writing=true
 try{await perform(action)}catch(e){notify(String(e))}finally{writing=false}
}
async function perform(action){
 const [a,id]=action.split(':'),i=Number(id),old=menu,t=['review','approve','reject','detail','doc','open','download'].includes(a)&&id?getTask(i):current()
 if(modal.open)modal.close()
 menu='';$('.chooser')?.remove()
 switch(a){
 case 'shortcut':{
   const component=panelCommand(profileFor(active),id)
   if(component)return perform('panel:'+component.pane)
   return
 }
 case 'createAgent':return agentEditor()
 case 'editAgent':return agentEditor(id,true)
 case 'cloneAgent':return agentEditor(id)
 case 'liveAgent':return jump('live')
 case 'execution':{
   if(activeRun)return showTaskForm()
   const command=draft.trim().match(taskCommand)
   if(command||/^\/?t[ae]?s?$/i.test(draft.trim())||draft==='/')draft=''
   return showTaskForm(command?.[1]||'')
 }
 case 'cancelForm':if(taskForm?.content.kind==='window')invoke('native_window',{op:'forget'}).catch(()=>{});taskForm=null;render();return
 case 'startTask':return startTask()
 case 'viewRun':
   if(active!=='records'||activeRun)return showRun(id)
   return perform('reviewRun:'+id)
 case 'reviewRun':{
   if(activeRun)return notify('任务结束后可回放')
   const run=availableRecords().find(r=>r.id===id)
   if(run){selectPlayback(run);jump('records')}
   return
 }
 case 'forgetFrames':return forgetFrames(id)
 case 'pauseRun':return pauseRun()
 case 'stopRun':return finishRun(activeRun,'stopped','已停止后续步骤。已提交的操作无法撤回。')
 case 'takeRun':return finishRun(activeRun,'taken',activeRun?.kind==='sheet'?'已接管，自动填写已停止。':'已接管，自动操作已停止。')
 case 'confirmRunControl':return confirmRunControl()
 case 'manualCell':return editRunCell(id)
 case 'exportRun':return exportRun(id)
 case 'hideRun':return hideRun()
 case 'standalone':
   if(activeRun||taskClosing)return notify('请先结束当前任务')
   await invoke('open_execution_window',{id:t?.id??null,configure:true});return
 case 'dismiss':return
 case 'left':left=!left;if(innerWidth<1010&&left)right=false;break
 case 'mem':return memoryAction(id,Number(action.split(':')[2]))
 case 'right':if(dockRun||isLive(active)||(profileFor(active)&&!agentPanes(active).length))return;right=!right;if(innerWidth<1010&&right)left=false;if(right&&panel===4)return profileFor(active)?openMemory():loadMemory();break
 case 'panel':if(isLive(active)||profileFor(active)&&!agentPanes(active).some(c=>c.pane===i))return notify('该 Agent 未启用此组件');if(activeRun)return notify('任务执行时请查看右侧日志');if(dockRun)hideRun();panel=i;right=true;if(innerWidth<1010)left=false;if(i===4)return openMemory();break
 case 'folder':openFolders.has(id)?openFolders.delete(id):openFolders.add(id);break
 case 'foldFiles':openFolders.clear();searchFiles=false;fileQuery='';break
 case 'refresh':revision=0;notify('正在同步本地任务');break
 case 'findFile':searchFiles=!searchFiles;fileQuery='';render();$('#fileSearch')?.focus();return
 case 'tab':return jump(id)
 case 'doc':return jump('doc'+i)
 case 'open':if(admin)return switchTo(false,i);return jump(String(i))
 case 'history':return jump('history')
 case 'back':if(point>0)return jump(trail[--point],false);return
 case 'forward':if(point<trail.length-1)return jump(trail[++point],false);return
 case 'closeTab':{
   if(isLiveChat(id)&&window.echoLiveAgent?.hasSession()){
    popup('关闭直播副驾','<p>关闭最后一个标签会停止采集并清空本场记录。需要保留时请先导出。</p><div class="bar"><button class="btn" data-a="dismiss">取消</button><button class="btn primary" data-a="discardLive:'+id+'">停止并关闭</button></div>')
    return
   }
 }
 case 'discardLive':{
   if(isLiveChat(id)&&tabs.includes('liveRoom')){
    tabs.splice(tabs.indexOf('liveRoom'),1)
    if(active==='liveRoom')active=id
   }
   chatSessions.delete(id)
   delete drafts[id]
   const idx=tabs.indexOf(id);tabs.splice(idx,1)
   if(active===id)return jump(id==='liveRoom'&&tabs.some(isLiveChat)?liveKey():tabs[Math.max(0,idx-1)]||'new')
   break
 }
 case 'new':return newChatTab()
 case 'top':$('.thread').scrollTop=0;return
 case 'bottom':$('.thread').scrollTop=$('.thread').scrollHeight;return
 case 'reuse':draft=t.p;render();$('#prompt').focus();return
 case 'search':
   popup('搜索会话和文件','<input id="taskSearch" class="search" placeholder="搜索 task、Agent 或任务"><div class="item" data-query="task tesk /task 任务">'+taskEntry()+'</div>'+taskRuns.map(r=>'<div class="item">'+nav('viewRun:'+r.id,'bolt',r.title)+'</div>').join('')+tasks.map(x=>`<div class="item" data-query="${esc(bots[botIndex(x)]+' '+x.doc+'.md '+x.p+' '+([1,3].includes(x.k)?'data-tools':'echo-agent'))}">${nav('open:'+x.id,icons[x.m],x.title,false,status(x))}</div>`).join('')+'<div class="task-empty hide">没有匹配的任务</div>')
   $('#taskSearch').focus();return
 case 'model':return modelAction(id,action.split(':')[2])
 case 'more':popup('工作区选项',nav('new','plus','新建会话')+nav('execution','checklist','新建任务')+nav('standalone','desk','独立小窗与录制')+(modelUI.settings?nav('model:settings','server','模型服务'):'')+nav('search','search','搜索任务')+nav('history','clock','所有任务')+nav('skills','skill','技能库')+nav('admin','shield','管理后台',false,mark())+nav('tab:readme','file','使用说明')+nav('reset','reset','重置演示'));return
 case 'skills':popup('技能库',samplesList());return
 case 'permissions':popup('权限和审批','<p>当前为本机演示。不会扫描真实项目或连接云盘。模拟上传前需要在浏览器管理后台批准单次写入。</p><div class="modalfoot row"><button class="btn primary" data-a="admin">管理后台</button></div>');return
 case 'mode':case 'examples':
   if(id){
    auto=id==='auto'
    if(!auto)mode=i
    if(modelUI.settings?.model)modelUI.route=auto?'auto':'keywords'
   }else menu=old===a?'':a
   break
 case 'fill':if(modelUI.settings?.model)modelUI.route='keywords';selectTab('new');draft=samples[i][1];auto=false;mode=samples[i][2];render();$('#prompt').focus();return
 case 'submit':{
   const p=draft.trim()
   if(taskCommand.test(p))return perform('execution')
   if(profileFor(active)){
    if(!p)return
    const component=panelCommand(profileFor(active),p)
    if(component){draft='';return perform('panel:'+component.pane)}
    if(component===null)return
    if(p==='/compact')return compactChat(true)
    if(p==='/memory'){draft='';return perform('panel:4')}
    if(!modelUI.settings?.model)return modelUI.settings?modelSettings():notify('请先配置模型服务')
    return sendChat(p)
   }
   let k=[/周报|项目进展|日报/,/下载|文件夹|归类/,/竞品|产品动态|同类产品/,/销售|季度/,/会议|待办/].findIndex(r=>r.test(p))
   if(routeChat(p,k))return
   if(!p||k<0){popup('选择演示场景','<p>当前为本机演示。请选择以下任一技能载入示例指令。</p>'+samplesList());return}
   if(!auto&&mode!==samples[k][2]){popup('确认执行方式',`<p>这条演示任务需要${modes[samples[k][2]]}执行。切换到 Auto 后会保留指令。</p><div class="modalfoot row"><button class="btn" data-a="dismiss">取消</button><button class="btn primary" data-a="mode:auto">切换到 Auto</button></div>`);return}
   await change({action:'start',k,p});draft='';auto=true;return jump(token(tasks[0]))
 }
 case 'toggle':await change({action:'toggle'});notify(online?'已恢复本机连接':'本机模拟离线，云端任务仍会继续');break
 case 'stop':await change({action:'stop',id:t.id});break
 case 'replay':await change({action:'replay',id:t.id});return jump(token(t))
 case 'copy':try{await navigator.clipboard.writeText(saveText(t));notify('已复制文档内容')}catch{popup('复制文档','<textarea>'+esc(saveText(t))+'</textarea>')}return
 case 'download':{const name=await invoke('export_document',{id:t.id});notify('已保存至下载目录 · '+name);return}
 case 'desktop':return switchTo(false)
 case 'admin':return switchTo(true)
 case 'all':case 'wait':case 'done':case 'devices':case 'logs':filter=a;if($('.admin .search'))$('.admin .search').value='';break
 case 'review':if(!admin)return switchTo(true,t.id);cur=t.id;if(wait(t))review(t);return
 case 'approve':case 'reject':
   if(!wait(t)||reviewing?.id!==t.id)return
   await change({action:'review',id:t.id,attempt:reviewing.attempt,approve:a==='approve'})
   notify(a==='approve'?'已批准，云端正在模拟上传':'已拒绝上传，草稿已保留');break
 case 'detail':popup(t.title,`<div class="row">${status(t)} ${modes[t.m]}模式 · #${t.id}</div><div class="kv">${esc(t.p)}</div>${logs.filter(x=>x[3]===t.id).slice(0,5).map(x=>'<div class="meta">'+esc(x[0])+'　'+esc(x[2])+'</div>').join('')}<div class="modalfoot row"><button class="btn primary" data-a="open:${t.id}">在客户端查看</button></div>`);return
 case 'reset':popup('重置演示？','<p>这将清除本机的演示任务和审批记录，恢复初始示例。</p><div class="row modalfoot"><button class="btn" data-a="dismiss">取消</button><button class="btn primary" data-a="confirm">重置演示</button></div>');return
 case 'confirm':await change({action:'reset'});return resetUI()
 }
 render()
}
window.openEchoLive=()=>act('liveAgent')
init().catch(err=>{document.getElementById('app').textContent='Echo 启动失败 · '+String(err)})
