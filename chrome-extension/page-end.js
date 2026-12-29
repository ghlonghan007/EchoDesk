// Packaged inside a closure with the desktop action and recorder functions.
// This runs only in the extension's isolated world in the top document.
const href=location.href, key=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
let valid=true
const stop=()=>{
  valid=false
  window[Symbol.for('echo.pip.recorder')]?.drain('stop')
}
addEventListener('pagehide',stop,{once:true})
addEventListener('hashchange',stop,{once:true})
addEventListener('popstate',stop,{once:true})
globalThis.echoTabStep=(id,args)=>{
  if(id!==key||!valid||location.href!==href){if(id===key)stop();return 'moved'}
  if(!args)return 'ok'
  if(args.action==='release'){stop();return 'ok'}
  const input={...args,origin:location.origin,path:location.pathname,sample:false}
  if(args.action==='record'&&['start','poll','stop'].includes(args.mode))return record(input)
  if(!['highlight','fill','click'].includes(args.action))return 'error'
  return perform(input)
}
return {key,href,site:location.origin+location.pathname}
