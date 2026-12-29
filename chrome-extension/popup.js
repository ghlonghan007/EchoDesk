const form = document.querySelector('form')
const site = document.querySelector('#site')
const stopButton = document.querySelector('#stop')
const error = document.querySelector('#error')
const send = (op, data={}) => chrome.runtime.sendMessage({to:'worker', op, ...data})
async function init(){
  const session = await send('status')
  if(session?.site){
    site.textContent = '正在连接 ' + session.site
    stopButton.hidden = false
    stopButton.onclick = async () => { await send('stop'); window.close() }
    return
  }
  const [tab] = await chrome.tabs.query({active:true,currentWindow:true})
  if(!/^https?:\/\//.test(tab?.url||'')){
    site.textContent = '请在普通 HTTP 或 HTTPS 网页上打开扩展。'
    return
  }
  const url = new URL(tab.url)
  site.textContent = url.origin + url.pathname
  form.hidden = false
  form.onsubmit = async e => {
    e.preventDefault()
    const button = form.querySelector('button')
    button.disabled = true
    try{
      const code = form.querySelector('input').value.trim()
      const result = await send('start',{tabId:tab.id, expected:tab.url, code})
      if(!result?.ok)throw Error(result?.error||'连接失败，请重新配对')
      window.close()
    }catch(e){ error.textContent=e.message }
    finally{button.disabled=false}
  }
}
init().catch(()=>{error.textContent='无法获取标签页，请重新打开扩展'})
