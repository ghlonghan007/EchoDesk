// Opt-in isolated profile test. Compare rendered comments in memory, log counts only.
const assert=require('node:assert/strict')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
module.exports=async(win,wc,id,app)=>{
 const desk=code=>win.webContents.executeJavaScript(code,true)
 const source=code=>wc.executeJavaScriptInIsolatedWorld(501,[{code}],true)
 const timeout=setTimeout(()=>app.exit(2),95000)
 let code=1
 try{
  // Exercise the normal fallback path by denying capture only in this test profile.
  const denyTab=process.argv.includes('--verify-fallback')
  if(denyTab)win.webContents.session.setDisplayMediaRequestHandler((_,grant)=>grant(null))
  await sleep(4800)
  await desk(`$('address').value='${id}';$('nav').requestSubmit()`)
  for(let i=0;i<30;i++){
   if(await desk("!!room&&!$('start').disabled")&&await source("!!document.querySelector('.webcast-chatroom___list')"))break
   await sleep(900)
  }
  console.log('Room',wc.getTitle(),await desk("room"))
  assert.equal(await desk("room"),id)
  console.log('page',await source(`[innerWidth,innerHeight,document.visibilityState,document.hasFocus(),document.querySelector('.webcast-chatroom___list')?.innerText.length]`))
  if(process.argv.includes('--verify-refine')){
   assert(await desk("!$('quality').hidden"))
   await desk("$('refine').click()")
  }
  await desk("$('start').click()")
  await setupReference(source)
  await source('sample();window.scan=setInterval(sample,120);true')
  await sleep(2300)
  const muted=await source(`!!document.querySelector('.douyin-player-muted')`)
  console.log('muted at entry',muted,await desk("$('voice').innerText"))
  if(muted)await source(`[...document.querySelectorAll('button,div,span')].find(n=>n.innerText==='点击打开声音')?.click();true`)
  let mid=0
  for(let i=0;i<18;i++){
    if(i%5===0)console.log('indices',await source(`[...document.querySelectorAll('.webcast-chatroom___list [data-index]')].map(el=>el.dataset.index).join(',')`))
    if(i===8){
     if(!win.isAlwaysOnTop())await desk("$('pin').onclick()")
     console.log('Pin after action',win.isAlwaysOnTop())
     mid=await desk("agent.comments")
    }
    if(i===12)win.setSize(1030,780)
    if(i%5===0)console.log(i,await desk(`[running,$('voice').innerText,$('speech').innerText.length,agent.comments,$('topic').innerText,$('status').innerText]`))
    await sleep(950)
  }
  const pinned=win.isAlwaysOnTop()
  const audible=await desk("$('voice').innerText==='本地转录中'")
  console.log('Rendered rows',JSON.stringify(await source('samples')))
  const reference=await source('clearInterval(scan);sample();Array.from(ref.values())')
  await desk("$('start').click()")
  for(let i=0;i<15&&await desk('running||closing');i++)await sleep(350)
  const result=await desk(`({ended:!running&&!closing,lines:agent.log.filter(r=>r[1]==='弹幕').map(r=>r[2]),chars:agent.log.filter(r=>r[1]==='转录').map(r=>r[2]).join('').length,count:agent.log.length,topic:$('topic').innerText,voice:$('voice').innerText})`)
  await sleep(1800)
  const stopped=await desk("agent.log.length")===result.count&&result.ended
  const tally=new Map()
  for(const t of reference)tally.set(t,(tally.get(t)||0)+1)
  const expected=reference.length
  let matched=0
  for(const text of result.lines){
   if(tally.get(text)>0){matched++;tally.set(text,tally.get(text)-1)}
  }
  const spurious=result.lines.filter(s=>/欢迎来到直播间|严禁未成年|网络诈骗/.test(s)).length
  const summary={denyTab,audible,chars:result.chars,messages:result.lines.length,expected,matched,mid,pinned,topic:result.topic,stopped,spurious}
  console.log('VERIFICATION',JSON.stringify(summary))
  assert(audible&&stopped&&pinned&&!spurious)
  assert(result.chars>4&&matched>0&&matched===result.lines.length)
  const speakers=await desk("Array.from(document.querySelectorAll('button.speaker:not(:disabled)')).map(b=>b.dataset.voice)")
  console.log('Speaker labels on final segments', speakers)
  assert(speakers.length>0)
  await desk(`document.querySelector('button.speaker:not(:disabled)').click();$('alias').value='主播';$('rename').requestSubmit()`)
  assert(await desk("agent.exportText().includes('主播　')"))
  const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'echo-live-export-'))
  const file=path.join(tmp,'test.txt')
  try{
   const download=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Export timed out')),6000)
    win.webContents.session.once('will-download',(_,item)=>{
     item.setSavePath(file)
     item.once('done',(_,state)=>{clearTimeout(timer);resolve(state)})
    })
   })
   await desk("$('save').click()")
   assert.equal(await download,'completed')
   const exported=fs.readFileSync(file,'utf8')
   assert(exported.includes('主播　')&&exported.includes('弹幕　')&&exported.includes('已读'))
  }finally{fs.rmSync(tmp,{recursive:true,force:true})}
  console.log('PASS · speaker rename and downloaded transcript file')
  await desk("$('report').click()")
  assert(await desk("$('hint').innerText.includes('已读')"))
  await desk("$('ask').value='商品漏酒了怎么办';$('manual').requestSubmit()")
  assert.equal(await desk("$('topic').innerText"),'售后转人工')
  await desk("$('start').click()")
  await sleep(1300)
  assert(await desk("running&&!agent.log.some(r=>r[1]==='手动')&&agent.names.size===0"))
  await desk("$('rooms').click()")
  await sleep(2000)
  assert(await desk('!running&&!closing'))
  console.log('PASS · review, escalation, session isolation, stop on navigation')
  code=0
 }catch(e){console.error(e.message.slice(0,240))}
 finally{clearTimeout(timeout);app.exit(code)}
}

async function setupReference(source){
  // Inspect the rendered text of every settled comment row in a separate world.
  // A row can have a badge on a separate line, so compare its message, not its badge.
  await source(`(()=>{
   const ref=window.ref=new Map()
   const samples=window.samples={changes:0,shifted:0,keys:[],distinct:0}
   const seen=new Set()
   let before=[],offset=0
   window.sample=()=>{
    const list=document.querySelector('.webcast-chatroom___list')
    if(!list)return
    const rows=Array.from(list.querySelectorAll('[data-index]'))
    if(rows.length&&!samples.keys.length)samples.keys=rows[0].getAttributeNames()
    const now=rows.map(row=>[row.dataset.index,row.innerText])
    if(JSON.stringify(now)!==JSON.stringify(before)){
     samples.changes++
     const deltas=new Map()
     for(const [i,line] of now){
      const matches=before.filter(([j,t])=>line===t)
      if(matches.length===1&&line.trim()){
       const delta=Number(matches[0][0])-Number(i)
       deltas.set(delta,(deltas.get(delta)||0)+1)
      }
      if(before.some(([j,t])=>i!==j&&t===line)&&!before.some(([j,t])=>i===j&&t===line))samples.shifted++
     }
     const common=Array.from(deltas).sort((a,b)=>b[1]-a[1])[0]
     if(common&&common[1]>=3&&Number.isFinite(common[0]))offset+=common[0]
     before=now
    }
    for(const row of rows){
      const parts=row.innerText.split(String.fromCharCode(10))
      for(const part of parts){
        const match=part.trim().match(/^.{1,50}?[：:](.+)$/u)
        if(!match||/欢迎来到直播间|抖音严禁|严禁违法违规|^系统消息|^平台提醒/.test(part))continue
        const body=match[1].trim().replace(/[0-9]{7,}/g,'[已隐藏]').slice(0,180)
        seen.add(part.trim())
        samples.distinct=seen.size
        ref.set(Number(row.dataset.index)+offset,body)
      }
    }
   }
   return true
  })()`)
}
module.exports.setupReference=setupReference
