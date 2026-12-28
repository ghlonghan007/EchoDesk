// Only this demo document opts into automation. The controller checks its
// capture handle before routing a command, including after any tab navigation.
if (navigator.mediaDevices.setCaptureHandleConfig) {
  const handle=crypto.randomUUID()
  navigator.mediaDevices.setCaptureHandleConfig({handle,exposeOrigin:true,permittedOrigins:[location.origin]})
  const channel=new BroadcastChannel('echo-'+handle)
  channel.onmessage=({data})=>{
    if(!data?.args || !['click','fill','highlight'].includes(data.args.action))return
    let result='error'
    try{result=perform({...data.args,origin:location.origin})}catch{}
    channel.postMessage({id:data.id,result})
  }
  window.addEventListener('pagehide',()=>channel.close(),{once:true})
}
