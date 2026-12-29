// Shared by the desktop task runner and the standalone PiP.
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
