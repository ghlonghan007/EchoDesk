// Runs on the audio rendering thread, including while the preview is in the background.
class MonoPCM extends AudioWorkletProcessor {
  constructor(){
    super()
    this.data=new Int16Array(3200)
    this.n=0
    this.port.onmessage=()=>{this.send();this.port.postMessage(null)}
  }
  send(){
    if(this.n)this.port.postMessage(this.data.slice(0,this.n).buffer)
    this.n=0
  }
  process(inputs){
    const samples=inputs[0][0]
    if(samples)for(const v of samples){
      this.data[this.n++]=Math.max(-32768,Math.min(32767,Math.round(v*32768)))
      if(this.n===this.data.length)this.send()
    }
    return true
  }
}
registerProcessor('mono-pcm',MonoPCM)
