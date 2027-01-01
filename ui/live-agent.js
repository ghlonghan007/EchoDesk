// Single-room local agent. Untrusted text never becomes a browser command.
class LiveAgent {
 constructor(room){
  this.room=room;this.started=Date.now()
  this.log=[];this.queue=[];this.totals=new Map();this.handled=0;this.comments=0;this.current=null;this.names=new Map()
 }
 name(id){return this.names.get(id)||(id?'说话人 '+id:'未分辨')}
 exportText(){
  return this.report()+'\n\n'+this.log.map(([time,kind,text,speaker])=>
   [time,kind==='转录'?this.name(speaker):kind,text].join('　')).join('\n')
 }
 record(kind,text,speaker){
  this.log.push([this.clock(),kind,text,speaker])
  if(this.log.length>5000)this.log.shift()
 }
 clock(){
  const seconds=Math.floor(((this.end||Date.now())-this.started)/1000)
  return [Math.floor(seconds/60),seconds%60].map(v=>String(v).padStart(2,'0')).join(':')
 }
 ingest(kind,text,speaker){
  this.record(kind,text,speaker)
  const item={...matchTopic(text),kind,text,time:this.clock()}
  if(kind==='弹幕'){
   this.comments++
   this.totals.set(item.title,1+(this.totals.get(item.title)||0))
  }
  if(kind==='转录'){
   if(item.title!=='话术风险')return
   item.title='主播用语提醒'
   item.hint='请先核对刚才的原话。'+item.hint
  }
  if(!item.priority&&kind!=='手动')return item
  const same=this.queue.find(q=>signature(q.text)===signature(text)&&q.kind===kind)
  if(same){same.repeats=(same.repeats||1)+1;return same}
  this.queue.push(item)
  this.queue.sort((a,b)=>b.priority-a.priority)
  if(this.queue.length>100)this.queue.pop()
  if(!this.current||item.priority>this.current.priority||kind==='手动')this.current=item
  return item
 }
 resolve(){
  if(!this.current)return
  this.record('已处理',this.current.title+' · '+this.current.text)
  this.queue=this.queue.filter(q=>q!==this.current)
  this.current=this.queue[0]||null;this.handled++
 }
 report(){
  const ranking=[...this.totals].filter(([k])=>k!=='普通互动').sort((a,b)=>b[1]-a[1])
  const top=ranking[0]?.[0]
  const advice={'确认配送':'提前准备截单时间和配送范围。','本场权益':'下一场开播先讲清链接、优惠条件和有效期。','包装展示':'补拍开箱视频，展示完整包装清单。','售后转人工':'优先核对售后工单，避免反复收到同类投诉。','商品信息':'补一张规格对照表。','查验来源':'提前准备可核验的查验步骤。','采购咨询':'准备数量、日期和交付范围的跟进清单。'}
  return ['本场 '+this.clock()+' · 已读 '+this.comments+' 条弹幕 · 已处理 '+this.handled+' 项',
    ranking.slice(0,4).map(([k,n])=>k+' '+n+' 次').join('、')||'尚无可归类的问题',
    '待处理 '+this.queue.length+' 项。'+(advice[top]||'优先核对高风险内容及待答问题。')].join('\n')
 }
}
