const relay = (op, data={}) => chrome.runtime.sendMessage({to:'stream',op,...data})
const hasStream = async () => (await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})).length > 0
let starting = false
async function start({tabId, expected, code}){
  if(starting)throw Error('连接中，请稍候')
  starting=true
  try{
    const match=/^(\d{4,5})\.([A-Za-z0-9_-]{43})$/.exec(code)
    if(!match || +match[1]>65535 || +match[1]<1024)throw Error('配对码格式不正确')
    if(!await hasStream()){
      await chrome.offscreen.createDocument({url:'stream.html',reasons:['USER_MEDIA'],justification:'在后台传输用户授权的单个标签页画面'})
    }
    if((await relay('status'))?.site)throw Error('请先断开上一页')
    const tab=await chrome.tabs.get(tabId)
    if(!tab.active||tab.url!==expected||!/^https?:\/\//.test(expected))throw Error('页面已切换，请重新打开扩展')
    const [page]=await chrome.scripting.executeScript({target:{tabId},files:['page.js']})
    if(!page?.documentId||!page.result?.key||page.result.href!==expected)throw Error('无法连接此页面')
    const streamId=await chrome.tabCapture.getMediaStreamId({targetTabId:tabId})
    const target={tabId,documentId:page.documentId,key:page.result.key}
    return await relay('start',{target,streamId,site:page.result.site,port:match[1],token:match[2]})
  }finally{starting=false}
}

async function dispatch(msg,sender){
  if(sender.url===chrome.runtime.getURL('stream.html') && msg.op==='step'){
    const {tabId,documentId,key}=msg.target
    const [row]=await chrome.scripting.executeScript({
      target:{tabId,documentIds:[documentId]},
      func:(key,args)=>globalThis.echoTabStep?.(key,args)??'moved',
      args:[key,msg.args||null]
    })
    return row?.documentId===documentId?row.result:'moved'
  }
  if(sender.url!==chrome.runtime.getURL('popup.html'))return null
  if(msg.op==='start')return start(msg)
  if(msg.op==='status'||msg.op==='stop')return await hasStream()?relay(msg.op):{}
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg.to!=='worker'||sender.id!==chrome.runtime.id)return
  dispatch(msg,sender).then(reply,err=>reply(msg.op==='step'?'moved':{error:err.message}))
  return true
})
