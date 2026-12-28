({action, selector, value, origin, path}) => {
  if (location.origin !== origin || (path && location.pathname !== path)) return 'moved'
  let target
  try { target=document.querySelector(selector) } catch { return 'invalid_selector' }
  if (!target) return 'not_found'
  if (target.matches(':disabled,[aria-disabled="true"]') || !target.getClientRects().length)
    return 'unavailable'
  const fill = action === 'fill'
  if (fill && (!(target instanceof HTMLTextAreaElement ||
    target instanceof HTMLInputElement && ['text','search','email','tel','url','number'].includes(target.type))
    || target.readOnly)) return 'not_editable'

  target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
  const rect=target.getBoundingClientRect()
  const ring=document.createElement('div')
  ring.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;border:3px solid #ff9200;border-radius:10px;box-sizing:border-box'
  Object.assign(ring.style,{left:rect.left-7+'px',top:rect.top-7+'px',
    width:rect.width+14+'px',height:rect.height+14+'px'})
  const label=document.createElement('div')
  const name=(target.getAttribute('aria-label')||target.innerText||selector).trim().slice(0,16)
  label.textContent=({highlight:'正在定位',fill:'正在填写',click:'正在点击'})[action]+'「'+name+'」'
  label.style.cssText='position:fixed;background:#19191c;color:white;font:15px system-ui;padding:9px 14px;border-radius:8px;white-space:nowrap'
  if(action==='click'){
    const cursor=document.createElement('div')
    cursor.style.cssText='position:absolute;right:18%;bottom:-14px;width:20px;height:25px;background:#ff9200;clip-path:polygon(0 0,100% 55%,61% 61%,49% 100%);filter:drop-shadow(0 1px 2px #fff)'
    ring.append(cursor)
  }
  ring.append(label)
  document.documentElement.append(ring)
  label.style.left=Math.max(5,Math.min(innerWidth-label.offsetWidth-6,rect.right-label.offsetWidth-28))+'px'
  label.style.top=(rect.bottom+60<innerHeight?rect.bottom+15:Math.max(5,rect.top-55))+'px'
  setTimeout(()=>ring.remove(),1350)
  if(fill){
    const proto=target instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto,'value').set.call(target,value)
    target.dispatchEvent(new Event('input',{bubbles:true}))
    target.dispatchEvent(new Event('change',{bubbles:true}))
    if(target.value!==value)return 'not_editable'
  }else if(action==='click') target.click()
  return 'ok'
}
