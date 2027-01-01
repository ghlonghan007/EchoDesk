// Opt-in random live-room smoke test. Keep speech and chat text in memory only.
const {randomInt}=require('node:crypto')
const {setupReference}=require('./verify.cjs')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
module.exports=async(win,wc,count,app,pair)=>{
 const desk=code=>win.webContents.executeJavaScript(code,true)
 const source=code=>wc.executeJavaScriptInIsolatedWorld(501,[{code}],true)
 const guard=setTimeout(()=>app.exit(2),(pair?90000:30000)+count*35000)
 const results=[]
 try{
  let ids=[]
  for(let i=0;i<14;i++){
   await sleep(1000)
   const rooms=await source(`Array.from(document.links).filter(a=>a.hostname==='live.douyin.com'&&a.offsetWidth>0).map(a=>a.pathname.split('/')[1])`)
   ids=[...new Set(rooms.filter(v=>/^\d{5,18}$/.test(v)))]
   if(ids.length>=count*2)break
  }
  for(let i=ids.length-1;i>0;i--){
   const j=randomInt(i+1)
   ;[ids[i],ids[j]]=[ids[j],ids[i]]
  }
  console.log('Lobby',ids.length,'sample',ids.slice(0,count).join(','))
  if(!ids.length)throw Error('No rendered live links')
  for(const id of ids.slice(0,count)){
   const row={id}
   try{
    await desk(`$('address').value='${id}';$('nav').requestSubmit()`)
    for(let i=0;i<26;i++){
     await sleep(500)
     if(!wc.isLoadingMainFrame()&&await desk('room')===id&&await source("!!document.querySelector('.webcast-chatroom___list,video')"))break
    }
    row.title=wc.getTitle().split('的抖音直播间')[0].slice(0,35)
    if(await desk('room')!==id||wc.isLoadingMainFrame())throw Error('room unavailable')
    await desk("$('start').click()")
    await setupReference(source)
    await sleep(1800)
    if(!await desk('running'))throw Error('start failed')
    row.muted=await source("!!document.querySelector('.douyin-player-muted')")
    if(row.muted)await source(`[...document.querySelectorAll('button,div,span')].find(n=>n.innerText==='点击打开声音')?.click();true`)
    await source('sample();window.scan=setInterval(sample,120);true')
    row.audible=0
    for(let i=0;i<12;i++){
     await sleep(1000)
     row.voice=await desk("$('voice').innerText")
     if(row.voice==='本地转录中')row.audible++
    }
    const ref=await source('clearInterval(scan);sample();Array.from(ref.values())')
    row.chat=await desk("$('chatState').innerText")
    if(!await desk('running'))throw Error('room changed')
    await desk("act('stop')")
    for(let i=0;i<20&&await desk('running||closing');i++)await sleep(250)
    const report=await desk(`({ended:!running&&!closing,lines:agent.log.filter(r=>r[1]==='弹幕').map(r=>r[2]),chars:agent.log.filter(r=>r[1]==='转录').map(r=>r[2]).join('').length})`)
    Object.assign(row,{ended:report.ended,chars:report.chars,read:report.lines.length,observed:ref.length,matched:0})
    for(const line of report.lines){
     const idx=ref.indexOf(line)
     if(idx>=0){ref.splice(idx,1);row.matched++}
    }
   }catch(err){row.failure=err.message.slice(0,70)}
   finally{
    if(await desk('running'))await desk("act('stop')")
    for(let i=0;i<20&&await desk('running||closing');i++)await sleep(250)
    pair?.measure(id)
    results.push(row);console.log('SAMPLE',JSON.stringify(row))
   }
  }
  const complete=results.length===count&&results.every(r=>r.ended&&r.audible)
  if(pair){
   const measured=await pair.finish()
   app.exit(complete&&measured?0:1)
  }else app.exit(complete&&results.every(r=>r.chars)?0:1)
 }catch(e){console.error(e.message.slice(0,120));app.exit(2)}
 finally{clearTimeout(guard)}
}
