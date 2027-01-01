// One temporary model conversation per chat tab. A summary never enters the task index.
const chatSessions=new Map()
let chatSequence=1
const chatTab=key=>profileFor(key)?.messages==='chat'||key==='new'||/^chat\d+-\d+$/.test(key)
function currentChat(){
 if(!chatSessions.has(active)){
  chatSessions.set(active,{owner:active,turns:[],summary:null,through:0,mutedUntil:0,loading:false,error:''})
 }
 return chatSessions.get(active)
}
function chatCommands(){
 if(draft!=='/'||!modelUI.settings?.model)return ''
 return nav('model:compactCommand','collapse','压缩当前会话',false,'<small>/compact</small>')+
  nav('model:memoryCommand','log','提炼长期记忆',false,'<small>/memory</small>')
}
function newChatTab(){
 if(!chatSessions.get('new')?.turns.length)return jump('new')
 jump('chat'+(++chatSequence)+'-'+Date.now())
}
const recentTurns=s=>s.turns.filter(t=>t.id>s.through&&t.answer)
const awaitingReply=s=>s.turns.some(t=>!t.answer&&!t.error)
const charCount=text=>Array.from(text).length
function sessionInfo(s){
 const recent=recentTurns(s)
 let markup=''
 if(s.summary){
  markup='<details class="session-summary"><summary>已压缩 '+s.count+' 轮对话 · 查看摘要</summary>'+
   '<p class="mem-text">'+esc(s.summary)+'</p><button class="link" data-a="model:fromSummary">提炼到长期记忆</button></details>'
 }
 if(s.loading)return markup+'<div class="session-tip" role="status">正在压缩当前会话…</div>'
 if(awaitingReply(s))return markup
 const long=recent.some(t=>t.long)
 if(!s.error&&(recent.length<s.mutedUntil||(!long&&recent.length<5)))return markup
 const info=s.error|| (recent.length>5?'较早的对话已移出上下文，可压缩后继续。':
  long?'长回复只会带入前 2000 字，可先压缩。':'已满 5 轮，继续聊天时较早的内容会移出上下文。')
 return markup+'<div class="session-tip" role="status"><span class="grow">'+esc(info)+'</span>'+
  '<button class="link" data-a="model:compact" title="/compact">'+(s.error?'重试压缩':'压缩会话')+'</button>'+
  '<button class="link" data-a="model:later">稍后</button></div>'
}
function batches(turns){
 const result=[]
 let batch=[],size=0
 for(const {question,answer} of turns){
  const length=charCount(question)+charCount(answer)
  if(batch.length===100||size+length>12500){result.push(batch);batch=[];size=0}
  batch.push({question,answer})
  size+=length
 }
 if(batch.length)result.push(batch)
 return result
}
function compactChat(command=false){
 const s=currentChat()
 if(!modelUI.settings?.model)return notify('请先在工作区选项中配置模型服务')
 if(s.loading||awaitingReply(s))return notify('请等待本轮处理结束')
 const turns=recentTurns(s)
 if(!turns.length)return notify('当前会话没有新的对话可压缩')
 if(command)draft=''
 s.loading=true;s.error=''
 render();scrollToTask()
 // Run asynchronously so other sessions and task controls stay available.
 summarize(s,turns)
}
async function summarize(s,turns){
 const live=()=>chatSessions.get(s.owner)===s
 let summary=s.summary
 try{
  for(const history of batches(turns)){
   if(!live())return
   const result=await modelCall({op:'compact',history,summary})
   if(!result.text?.trim())throw Error('模型未返回摘要')
   summary=result.text
  }
  if(!live())return
  // Commit only after every batch succeeds. A retry starts at the same turn.
  s.summary=summary
  s.through=turns.at(-1).id
  s.count=(s.count||0)+turns.length
  s.mutedUntil=0
 }catch(error){s.error='压缩失败，原上下文已保留。'+String(error)}
 finally{
  s.loading=false
  if(live()&&active===s.owner){render();scrollToTask()}
 }
}
