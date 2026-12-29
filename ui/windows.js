// Keep the picker local to the PiP. Only a confirmed window replaces the source.
let pickerFromSource=false,nativeActive=false,windowList=[],windowChoice=0,listing=0,selecting=false
const nativeCall=(op,key)=>invoke('native_window',{op,key})
function windowCards(){
 if(selecting)return
 const filter=el('windowSearch').value.trim().toLowerCase()
 const visible=windowList.filter(w=>(w.app+' '+w.title).toLowerCase().includes(filter))
 if(!visible.some(w=>w.id===windowChoice))windowChoice=0
 el('confirmWindow').disabled=!windowChoice||selecting
 el('windowNotice').textContent=visible.length?'仅共享选中的窗口，不含声音。':'没有匹配的窗口，可使用系统选择器。'
 const root=el('windowItems')
 root.replaceChildren()
 for(const w of visible){
  const card=document.createElement('button'),title=document.createElement('b'),caption=document.createElement('span')
  card.setAttribute('aria-pressed',String(windowChoice===w.id))
  title.textContent=w.app
  caption.textContent=w.title||'应用窗口'
  card.title=w.title||w.app
  card.append(w.preview,title,caption)
  card.onclick=()=>{
   windowChoice=w.id
   for(const item of root.children)item.setAttribute('aria-pressed',String(item===card))
   el('confirmWindow').disabled=false
  }
  card.ondblclick=()=>selectNative(w.id)
  root.append(card)
 }
}
async function refreshWindows(){
 const generation=++listing
 windowList=[]
 windowChoice=0
 el('windowItems').replaceChildren()
 expandSection('searchToggle','windowSearch',false)
 el('windowSearch').value=''
 el('confirmWindow').disabled=true
 el('windowNotice').textContent='正在获取可共享的窗口…'
 try{
  const result=await nativeCall('list')
  if(generation!==listing||!el('windowPicker').open||selecting)return
  if(result.system){
   el('windowNotice').textContent='使用 macOS 选择器确认一个窗口。无需授予整个屏幕的录制权限。'
   return selectNative()
  }
  windowList=result.items.map(w=>{
   const preview=document.createElement('img')
   preview.alt=''
   return {...w,preview}
  })
  windowCards()
  // Bound native snapshot requests and discard previews when the chooser closes.
  for(const w of windowList){
   if(generation!==listing||selecting)return
   const result=await nativeCall('thumbnail',w.id).catch(()=>null)
   if(generation===listing&&result?.image)w.preview.src='data:image/jpeg;base64,'+result.image
  }
 }catch(e){if(generation===listing)error('windowNotice',e)}
}
async function selectNative(key){
 if(opening||selecting||running||recording||captureBusy||sharing)return
 selecting=true
 opening=true
 connection++
 buttons()
 el('windowItems').inert=true
 el('refreshWindows').disabled=el('systemPicker').disabled=el('confirmWindow').disabled=true
 if(!key)el('windowNotice').textContent='在 macOS 中选择一个窗口，或点取消返回。'
 try{
  const result=await nativeCall(key?'select':'pick',key)
  if(!result.selected){
   el('windowNotice').textContent='已取消，可重新选择窗口。'
   return
  }
  if(granted)await disconnectAgent()
  if(book)leaveBook()
  nativeActive=true
  pendingMode=pickerFromSource&&el('intent').value==='video'?'video':'view'
  pickerFromSource=false
  el('windowPicker').close()
  targetKey=''
  opened=true
  page=null
  clearFrame('正在连接应用窗口…')
 }catch(e){error('windowNotice',e)}
 finally{
  selecting=false
  opening=false
  el('windowItems').inert=false
  el('refreshWindows').disabled=el('systemPicker').disabled=false
  el('confirmWindow').disabled=!windowChoice
  buttons()
 }
}
function chooseWindow(){
 if(opening||recording||captureBusy||sharing||running||el('windowPicker').open)return
 if(book&&!el('source').open&&!allowBookSwitch())return
 if(document.querySelector('dialog[open]:not(#source)'))return
 opened=true
 pickerFromSource=el('source').open
 if(pickerFromSource)el('source').close()
 el('windowPicker').showModal()
 return refreshWindows()
}
el('desktop').onclick=el('switchWindow').onclick=chooseWindow
el('refreshWindows').onclick=refreshWindows
el('windowSearch').oninput=windowCards
el('searchToggle').onclick=()=>{
 expandSection('searchToggle','windowSearch',el('windowSearch').hidden)
 if(!el('windowSearch').hidden)el('windowSearch').focus()
 else if(el('windowSearch').value){el('windowSearch').value='';windowCards()}
}
el('systemPicker').onclick=()=>selectNative()
el('confirmWindow').onclick=()=>{if(windowChoice)return selectNative(windowChoice)}

el('windowPicker').onclose=()=>{
 if(selecting)nativeCall('cancel').catch(()=>{})
 if(pickerFromSource)el('source').showModal()
 pickerFromSource=false
 listing++
 windowList=[]
 windowChoice=0
 el('windowItems').replaceChildren()
 nativeCall('forget').catch(()=>{})
}
async function currentSource(){
 if(nativeActive){
  const status=await nativeCall('status')
  if(status.desktop)return status
  nativeActive=false
 }
 return invoke('browser_location')
}
