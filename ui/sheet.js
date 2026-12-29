// Only the chosen workbook lives in the PiP. The agent sees addresses and input
// names, never the underlying XML. Changes stay in memory until export.
let book=null, choice=null, pickingBook=false
function displayCell(ref){
 return book.changes.get(ref)??book.cells.get(ref)?.value??''
}
function gridPage(offset){
 book.offset=Math.max(0,Math.min(450,offset))
 const cols='ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
 const table=document.createElement('table'),head=table.createTHead().insertRow(),body=table.createTBody()
 for(const col of ['',...cols]){
  const th=document.createElement('th');th.textContent=col;head.append(th)
 }
 for(let row=book.offset+1;row<=book.offset+50;row++){
  const tr=body.insertRow(),th=document.createElement('th')
  th.textContent=row;tr.append(th)
  for(const col of cols){
   const ref=col+row,cell=tr.insertCell()
   cell.id='cell-'+ref
   cell.tabIndex=0
   cell.textContent=displayCell(ref)
   cell.setAttribute('aria-label',ref)
   cell.setAttribute('aria-readonly',String(book.locked.has(ref)))
   cell.classList.toggle('edited',book.changes.has(ref))
   cell.onfocus=()=>{el('cellInfo').textContent=ref+(book.locked.has(ref)?' · 只读':'')}
   cell.onclick=()=>editCell(cell,ref)
   cell.onkeydown=e=>{
    if(e.target!==cell||e.ctrlKey||e.metaKey||e.altKey)return
    if(e.key==='Enter'||e.key==='F2'){
     e.preventDefault()
     editCell(cell,ref)
    }else if(e.key.length===1&&!book.locked.has(ref)){
     e.preventDefault()
     editCell(cell,ref,e.key)
    }
   }
  }
 }
 el('grid').replaceChildren(table)
 el('grid').scrollTop=0
 el('rowRange').textContent=(book.offset+1)+'–'+(book.offset+50)
 el('prevRows').disabled=book.offset===0
 el('nextRows').disabled=book.offset===450
}
function editCell(cell,ref,initial){
 if(!book||book.locked.has(ref)||running||granted||cell.firstElementChild)return
 const sheet=book,input=document.createElement('input')
 input.value=initial??displayCell(ref)
 input.setAttribute('aria-label','编辑 '+ref)
 input.maxLength=1024
 input.autocomplete='off'
 input.spellcheck=false
 let cancel=false
 input.onblur=()=>{
  if(book!==sheet)return
  const changed=input.value!==displayCell(ref)
  cell.textContent=displayCell(ref)
  if(cancel||!changed||running||granted)return
  try{writeCell(ref,input.value)}
  catch(e){state('无法填写',e.message,'error');return}
  if(recording?.steps){
   const r=recording
   if(r.lines.length<30)r.lines.push('fill #'+ref+' | {{input'+(r.lines.length+1)+'}}')
   else r.skipped++
   badge()
  }
 }
 input.onkeydown=e=>{
  if(e.isComposing||!['Enter','Escape','Tab'].includes(e.key))return
  e.preventDefault()
  cancel=e.key==='Escape'
  const next=e.key==='Tab'?cell.parentElement.cells[cell.cellIndex+(e.shiftKey?-1:1)]:
   e.key==='Enter'?el('cell-'+ref[0]+(Number(ref.slice(1))+1)):cell
  input.blur()
  const target=next?.tagName==='TD'?next:cell
  target.focus()
 }
 cell.replaceChildren(input)
 input.focus()
 if(initial===undefined)input.select()
}
function writeCell(ref,value){
 if(typeof value!=='string'||/[\x00-\x1F]/.test(value))throw Error('不支持控制字符或多行输入')
 if(!validCell(ref)||book.locked.has(ref))throw Error('无法填写 '+ref+'，请检查单元格是否可编辑')
 if(value===(book.cells.get(ref)?.value??''))book.changes.delete(ref)
 else book.changes.set(ref,value)
 const cell=el('cell-'+ref)
 if(cell){cell.textContent=value;cell.classList.toggle('edited',book.changes.has(ref))}
 el('cellInfo').textContent=ref+' · 已修改 '+book.changes.size+' 格'
}
function checkSheetStep(step){
 if(step.action==='wait')return
 if(!['fill','highlight'].includes(step.action)||!step.selector.startsWith('#')||!validCell(step.selector.slice(1)))
  throw Error('表格仅支持 fill #A1 | 文本、highlight #A1 和 wait 毫秒')
 if(step.action==='fill'&&book.locked.has(step.selector.slice(1)))throw Error(step.selector+' 为只读单元格')
}
function sheetAction(step){
 checkSheetStep(step)
 const ref=step.selector.slice(1),offset=Math.floor((Number(ref.slice(1))-1)/50)*50
 if(book.offset!==offset)gridPage(offset)
 const input=el('cell-'+ref)
 input.scrollIntoView({block:'nearest',inline:'nearest'})
 input.classList.add('playing')
 setTimeout(()=>input.classList.remove('playing'),1300)
 if(step.action==='fill')writeCell(ref,step.value)
}
el('exportBook').onclick=async()=>{
 if(!book||running||recording||granted)return
 try{
  const target=book,saved=new Map(book.changes)
  const name=await invoke('sheet_export',{data:book.data,key:book.key,xml:patchedXML(book)})
  if(book!==target)return
  book.saved=saved
  state('副本已导出','下载文件夹 / '+name)
 }catch(e){state('导出失败',String(e),'error')}
}
el('prevRows').onclick=()=>gridPage(book.offset-50)
el('nextRows').onclick=()=>gridPage(book.offset+50)
el('workbook').onclick=()=>{
 choice=null
 el('bookName').textContent='选择本机工作簿，最大 5 MB。'
 el('sheetChoice').hidden=el('openBook').hidden=true
 el('sheetList').replaceChildren()
 el('sheetList').disabled=el('openBook').disabled=true
 error('bookError','')
 el('source').close()
 el('chooseBook').returnValue=''
 el('chooseBook').showModal()
}
el('pickBook').onclick=()=>{el('bookFile').value='';el('bookFile').click()}
el('bookFile').onchange=()=>chooseFile(el('bookFile').files[0])
el('demoBook').onclick=()=>chooseFile(null)
async function chooseFile(file){
 if(pickingBook||file===undefined)return
 pickingBook=true
 choice=null
 error('bookError','')
 const list=el('sheetList')
 list.replaceChildren()
 el('sheetChoice').hidden=el('openBook').hidden=true
 list.disabled=el('openBook').disabled=el('pickBook').disabled=el('demoBook').disabled=true
 try{
  if(file&&(!/\.xlsx$/i.test(file.name)||file.size>5*1024*1024))throw Error('请选择不超过 5 MB 的 .xlsx')
  const data=file?await new Promise((resolve,reject)=>{
   const reader=new FileReader()
   reader.onload=()=>resolve(reader.result.split(',')[1])
   reader.onerror=()=>reject(Error('无法读取工作簿'))
   reader.readAsDataURL(file)
  }):await invoke('sheet_demo')
  const parts=await invoke('sheet_open',{data}),tabs=sheetChoices(parts)
  if(!tabs.length)throw Error('找不到可用的工作表')
  for(const tab of tabs)list.add(new Option(tab.name,tab.key))
  choice={file:file?.name||'销售示例.xlsx',data,parts,tabs}
  el('bookName').textContent=choice.file
  el('sheetChoice').hidden=tabs.length===1
  el('openBook').hidden=false
  list.disabled=el('openBook').disabled=false
 }catch(e){error('bookError',e)}
 finally{pickingBook=false;el('pickBook').disabled=el('demoBook').disabled=false}
}
el('chooseBook').onclose=()=>{
 choice=null
 el('bookFile').value=''
 if(el('chooseBook').returnValue!=='opened')el('source').showModal()
}
el('openBook').onclick=async()=>{
 if(!choice||opening||running||recording||sharing)return
 opening=true
 connection++
 try{
  const chosen=readSheet(choice,choice.tabs[el('sheetList').selectedIndex])
  if(granted)await disconnectAgent()
  if(nativeActive){await nativeCall('reset');nativeActive=false}
  await invoke('stop_chrome')
  book=chosen
  page={sheet:true,origin:'sheet:'+connection,path:'',revision:connection}
  targetKey=page.origin
  clearFrame('')
  lastFrame='sheet'
  el('empty').hidden=true
  el('bookPanel').hidden=false
  el('browserAddress').textContent='Excel  /  '+book.file
  el('activeTab').textContent=book.name
  el('cellInfo').textContent='点击编辑 · 回车确认'
  gridPage(0)
  resetPlan()
  pendingMode=el('intent').value
  el('chooseBook').close('opened')
 }catch(e){error('bookError',e)}
 finally{opening=false;buttons()}
}
function leaveBook(){
 book=null
 el('bookPanel').hidden=true
 el('grid').replaceChildren()
}
async function sheetPreview(){
 await studioPreview()
 if(recording?.video&&!captureBusy&&!document.querySelector('dialog[open]')){
  try{await invoke('sheet_frame',{origin:page.origin})}
  catch(e){state('录屏中断',String(e),'error');await finishCapture(true)}
 }
}
