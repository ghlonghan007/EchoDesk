// Only the chosen workbook lives in the PiP. The agent sees addresses and input
// names, never the underlying XML. Changes stay in memory until export.
let book=null, choice=null, pickingBook=false
const sheetRef=/^([A-Z])([1-9]\d{0,2})$/
const validCell=ref=>sheetRef.test(ref)&&Number(ref.slice(1))<=500
const xmlList=(root,name)=>Array.from(root.getElementsByTagNameNS('*',name))
function parseXML(text){
 const doc=new DOMParser().parseFromString(text,'application/xml')
 if(doc.getElementsByTagName('parsererror').length)throw Error('无法解析工作表 XML')
 return doc
}
function sheetChoices(parts){
 const rels=new Map(xmlList(parseXML(parts['xl/_rels/workbook.xml.rels']),'Relationship')
  .map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]))
 return xmlList(parseXML(parts['xl/workbook.xml']),'sheet')
 .filter(s=>!['hidden','veryHidden'].includes(s.getAttribute('state')))
 .map(s=>{
  const path=rels.get(s.getAttribute('r:id')||Array.from(s.attributes).find(a=>a.localName==='id')?.value)
  return {name:s.getAttribute('name'),key:path?.startsWith('/')?path.slice(1):'xl/'+path}
 }).filter(s=>s.key.startsWith('xl/worksheets/')&&parts[s.key])
}
function rangeBounds(ref){
 const match=/^([A-Z]{1,3})([1-9]\d{0,6}):([A-Z]{1,3})([1-9]\d{0,6})$/.exec(ref)
 if(!match)throw Error('无法识别受保护的单元格范围')
 return [columnNumber(match[1]),+match[2],columnNumber(match[3]),+match[4]]
}
function readSheet(source,tab){
 const xml=parseXML(source.parts[tab.key]),body=xmlList(xml,'sheetData')[0]
 if(!body||xmlList(xml,'sheetProtection').length)throw Error('不支持受保护或无数据区的工作表')
 const text=element=>xmlList(element,'t').map(t=>t.textContent).join('')
 const shared=source.parts['xl/sharedStrings.xml']
 const strings=shared?xmlList(parseXML(shared),'si').map(text):[]
 const cells=new Map(),locked=new Set()
 for(const c of xmlList(body,'c')){
  const ref=c.getAttribute('r')
  if(!validCell(ref))continue
  const type=c.getAttribute('t'),formula=xmlList(c,'f')[0],v=xmlList(c,'v')[0]?.textContent||''
  const value=formula?'='+formula.textContent:type==='inlineStr'?text(c):type==='s'?strings[+v]??'':v
  if(formula||['e','b','d'].includes(type)||/[\r\n]/.test(value))locked.add(ref)
  cells.set(ref,{value,node:c})
 }
 // Keep merged and array formula ranges read-only, including blank cells.
 const ranges=[...xmlList(xml,'mergeCell'),...xmlList(body,'f').filter(f=>f.getAttribute('t')==='array')]
 if(ranges.length>5000)throw Error('工作表包含过多合并或数组单元格')
 let budget=200000
 for(const range of ranges){
  const ref=range.getAttribute('ref')
  if(/^[A-Z]{1,3}[1-9]\d*$/.test(ref)){if(validCell(ref))locked.add(ref);continue}
  const [left,top,right,bottom]=rangeBounds(ref)
  for(let col=left;col<=Math.min(26,right);col++){
   for(let row=top;row<=Math.min(500,bottom);row++){
    if(--budget<0)throw Error('工作表结构过于复杂')
    locked.add(String.fromCharCode(64+col)+row)
   }
  }
 }
 // Never reveal hidden rows/columns in the PiP, screenshots or workbook recordings.
 const hidden=node=>['1','true'].includes(node.getAttribute('hidden'))
 const hiddenRows=new Set(xmlList(body,'row').filter(hidden).map(row=>Number(row.getAttribute('r'))))
 const hiddenCols=new Set()
 for(const node of xmlList(xml,'col').filter(hidden)){
  for(let col=Math.max(1,+node.getAttribute('min'));col<=Math.min(26,+node.getAttribute('max'));col++)hiddenCols.add(col)
 }
 for(let col=1;col<=26;col++)for(let row=1;row<=500;row++){
  if(!hiddenRows.has(row)&&!hiddenCols.has(col))continue
  const ref=String.fromCharCode(64+col)+row
  cells.delete(ref);locked.add(ref)
 }
 return {...tab,data:source.data,file:source.file,xml,body,cells,locked,changes:new Map(),offset:0}
}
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
   const ref=col+row,input=document.createElement('input')
   input.setAttribute('aria-label',ref)
   input.id='cell-'+ref
   input.value=displayCell(ref)
   input.maxLength=1024
   input.autocomplete='off'
   input.spellcheck=false
   input.readOnly=book.locked.has(ref)
   input.classList.toggle('edited',book.changes.has(ref))
   input.onfocus=()=>{el('cellInfo').textContent=ref+(input.readOnly?' · 只读':'')}
   input.onchange=()=>{
    if(input.readOnly||running||granted){input.value=displayCell(ref);return}
    writeCell(ref,input.value)
    if(recording?.steps){
     const r=recording
     if(r.lines.length<30)r.lines.push('fill #'+ref+' | {{input'+(r.lines.length+1)+'}}')
     else r.skipped++
     badge()
    }
   }
   input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();input.blur();el('cell-'+col+(row+1))?.focus()}}
   tr.insertCell().append(input)
  }
 }
 el('grid').replaceChildren(table)
 el('grid').scrollTop=0
 el('rowRange').textContent=(book.offset+1)+'–'+(book.offset+50)
 el('prevRows').disabled=book.offset===0
 el('nextRows').disabled=book.offset===450
}
function writeCell(ref,value){
 if(typeof value!=='string'||/[\x00-\x1F]/.test(value))throw Error('不支持控制字符或多行输入')
 if(!validCell(ref)||book.locked.has(ref))throw Error('无法填写 '+ref+'，请检查单元格是否可编辑')
 if(value===(book.cells.get(ref)?.value??''))book.changes.delete(ref)
 else book.changes.set(ref,value)
 const input=el('cell-'+ref)
 if(input){input.value=value;input.classList.toggle('edited',book.changes.has(ref))}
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
function columnNumber(ref){
 let n=0
 for(const c of ref.match(/^[A-Z]+/)?.[0]||'')n=n*26+c.charCodeAt(0)-64
 return n
}
function decimal(value){
 return /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)&&value.replace(/\D/g,'').length<=15
}
function patchedXML(sheet){
 // Clone for export so undoing a previously exported edit restores the original.
 const doc=sheet.xml.cloneNode(true),data=xmlList(doc,'sheetData')[0]
 const create=name=>doc.createElementNS(data.namespaceURI,name)
 const rows=new Map(xmlList(data,'row').map(n=>[Number(n.getAttribute('r')),n]))
 for(const [ref,value] of sheet.changes){
  const index=Number(ref.slice(1))
  let row=rows.get(index)
  if(!row){
   row=create('row');row.setAttribute('r',index)
   data.insertBefore(row,Array.from(data.children).find(n=>Number(n.getAttribute('r'))>index)||null)
   rows.set(index,row)
  }
  row.removeAttribute('spans')
  let cell=Array.from(row.children).find(n=>n.getAttribute('r')===ref)
  if(!cell){
   cell=create('c');cell.setAttribute('r',ref)
   row.insertBefore(cell,Array.from(row.children).find(n=>n.localName!=='c'||columnNumber(n.getAttribute('r'))>columnNumber(ref))||null)
  }
  cell.replaceChildren()
  cell.removeAttribute('t')
  if(!value)continue
  if(/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(value))throw Error(ref+' 包含无效字符')
  if(decimal(value)){
   const v=create('v');v.textContent=value;cell.append(v)
  }else{
   // Treat leading =, +, @ and similar user input as literal text.
   cell.setAttribute('t','inlineStr')
   const is=create('is'),t=create('t')
   t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve')
   t.textContent=value;is.append(t);cell.append(is)
  }
 }
 if(sheet.changes.size){
  xmlList(doc,'dimension')[0]?.remove()
  for(const f of xmlList(data,'f'))xmlList(f.parentNode,'v')[0]?.remove()
 }
 return new XMLSerializer().serializeToString(doc)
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
 el('bookName').textContent='请选择本机工作簿，最大 5 MB。'
 el('sheetList').replaceChildren()
 el('sheetList').disabled=el('openBook').disabled=true
 error('bookError','')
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
  list.disabled=el('openBook').disabled=false
 }catch(e){error('bookError',e)}
 finally{pickingBook=false;el('pickBook').disabled=el('demoBook').disabled=false}
}
el('chooseBook').onclose=()=>{choice=null;el('bookFile').value=''}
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
  el('chooseBook').close()
  el('source').close()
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
