// A short lease prevents capture surviving a closed PiP or a disconnected agent.
// Store field identities, never keystrokes, passwords or clipboard contents.
({mode, origin, path, sample}) => {
  const key = Symbol.for('echo.pip.recorder')
  if (location.origin !== origin || location.pathname !== path) return 'moved'
  if (mode !== 'start') return window[key]?.drain(mode) ?? 'expired'
  window[key]?.drain('stop')
  let queue=[], timer, count=0, fields=0, skipped=0
  function selector(node) {
    if (/^[a-zA-Z_][a-zA-Z0-9_-]{0,47}$/.test(node.id) && !/\d{6,}|[a-f0-9]{16,}/i.test(node.id) && document.querySelectorAll('#'+node.id).length===1)
      return '#'+node.id
    const parts=[]
    for(let el=node;el&&el!==document.documentElement;el=el.parentElement) {
      let pos=1
      for(let sib=el.previousElementSibling;sib;sib=sib.previousElementSibling)
        if(sib.localName===el.localName)pos++
      parts.unshift(CSS.escape(el.localName)+':nth-of-type('+pos+')')
      if(parts.length>15)return null
    }
    const css=parts.join(' > ')
    return css && css.length<=450 && document.querySelector(css)===node ? css : null
  }
  function capture(e) {
    if(location.origin!==origin||location.pathname!==path){close();return}
    if(!e.isTrusted||!(e.target instanceof Element))return
    const fill=e.type==='change'
    const target=fill?e.target:e.target.closest('a[href],button,[role=button],input[type=submit],input[type=button],input[type=checkbox],input[type=radio]')
    if(!target||target.disabled)return
    if(fill&&!target.matches('textarea,input:not([type]),input[type=text],input[type=search],input[type=number],input[type=email],input[type=url],input[type=tel]'))return
    const identity=['type','id','name','autocomplete','aria-label','placeholder'].map(x=>target.getAttribute(x)||'').join(' ')
    if(/pass(word|code)?|secret|token|one.time|otp|cc-|cvc|cvv|pin\b|credit|card|密码|口令|验证码|密钥|银行卡/i.test(identity))return
    const css=selector(target)
    if(!css||count>=30){skipped++;return}
    count++
    if(!fill){queue.push('click '+css);return}
    // Only fixed public values from the bundled demonstration may be retained.
    const value=sample&&css==='#region'&&['华东区','杭州','上海','宁波','南京','苏州'].includes(target.value)
        ?target.value:'{{input'+(++fields)+'}}'
    queue.push('fill '+css+' | '+value)
  }
  function close(){
    clearTimeout(timer)
    for(const type of ['click','change'])document.removeEventListener(type,capture,true)
    window.removeEventListener('pagehide',close)
    delete window[key]
  }
  function drain(op){
    clearTimeout(timer)
    const result=JSON.stringify({steps:queue,skipped})
    queue=[]
    if(op==='stop')close()
    else timer=setTimeout(close,12000)
    return result
  }
  for(const type of ['click','change'])document.addEventListener(type,capture,true)
  window.addEventListener('pagehide',close,{once:true})
  window[key]={drain}
  return drain(mode)
}
