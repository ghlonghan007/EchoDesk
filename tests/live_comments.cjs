const fs=require('node:fs')
const vm=require('node:vm')
const assert=require('node:assert/strict')
const {join}=require('node:path')
const captured=[]
const env=vm.createContext({location:{origin:'https://live.douyin.com',pathname:'/101'},window:{addEventListener(){}},require:()=>({ipcRenderer:{on(){},send:(_,id,type,lines)=>captured.push(...lines)}})})
vm.runInContext(fs.readFileSync(join(__dirname,'../live/embedded/room.cjs'),'utf8')+`
const list={isConnected:true,items:[],querySelectorAll(){return this.items}}
session={list,initialized:true,path:location.origin+location.pathname,prev:[],seen:new Set()}
globalThis.submit=rows=>{list.items=rows.map(([index,innerText])=>({dataset:{index},innerText}));chat(session)}`,env)
env.submit([[1,'小***：什么价格'],[2,'观看者 来了'],[3,'欢迎来到直播间！抖音严禁未成年人直播']])
env.submit([[1,'小***：什么价格'],[2,'观看者 来了'],[3,'欢迎来到直播间！抖音严禁未成年人直播']])
env.submit([[4,'小***：什么价格'],[5,'小***：什么价格']])
env.submit([[1,'小***：什么价格'],[4,'小***：什么价格'],[5,'小***：什么价格']])
env.submit([[5,'小***：什么价格'],[6,'A：电话 13800000000']])
assert.deepEqual(captured,['什么价格','什么价格','什么价格','电话 [已隐藏]'])
console.log('PASS · redraw, repeated text, notices, arrivals and number masking')
// Once the site reaches its rolling list cap, new messages can shift
// previously rendered rows into other indices.
const before=captured.length
env.submit([[91,'甲：买过'],[92,'乙：何时发货'],[93,'丙：好的'],[94,'丁：还有吗']])
env.submit([[91,'乙：何时发货'],[92,'丙：好的'],[93,'丁：还有吗'],[94,'戊：怎么下单']])
env.submit([[91,'丙：好的'],[92,'丁：还有吗'],[93,'戊：怎么下单'],[94,'己：怎么下单']])
assert.deepEqual(captured.slice(before),['买过','何时发货','好的','还有吗','怎么下单','怎么下单'])
console.log('PASS · recycled indices preserve separate questions without replaying shifted rows')
