// Test only. Feed the exact PCM accepted by the embedded agent to both models.
// The bounded buffer stays in RAM. No DOM state or messages go to the models.
const {spawn}=require('node:child_process')
const path=require('node:path')
const root=path.resolve(__dirname,'..')
const buffers=new Map()
const pending=[]
exports.push=(room,bytes)=>{
 if(!buffers.has(room))buffers.set(room,[])
 const frames=buffers.get(room)
 if(frames.length<60)frames.push(Buffer.from(bytes))
}
exports.measure=id=>{
 const pcm=Buffer.concat(buffers.get(id)||[])
 buffers.delete(id)
 const task=new Promise(resolve=>{
  const proc=spawn(path.join(root,'target/live/venv/bin/python'),['-B',path.join(__dirname,'live_pair.py'),id],{stdio:['pipe','inherit','inherit'],timeout:60000})
  proc.on('error',()=>resolve(false))
  proc.stdin.on('error',()=>resolve(false))
  proc.once('close',code=>resolve(code===0))
  proc.stdin.end(pcm)
 })
 pending.push(task)
}
exports.finish=async()=> (await Promise.all(pending)).every(Boolean)
