const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const listeners = new Map()
const location = { origin: 'https://example.test', pathname: '/demo' }
const target = {
  addEventListener: (type, fn) => listeners.set(type, fn),
  removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type) },
  querySelectorAll: () => [{}]
}
class Element {
  constructor(id, type='text') { this.id=id;this.type=type;this.value='sensitive text' }
  getAttribute(k) { return this[k] }
  matches() { return this.type === 'text' }
  closest() { return this }
}
let timeout
const record = vm.runInNewContext(fs.readFileSync(__dirname+'/../src/record.js','utf8'),{
  document:target, window:target, location, Element,
  setTimeout:fn=>{timeout=fn}, clearTimeout:()=>{timeout=null}
})
const call = (mode,sample=false)=>record({mode,sample,origin:location.origin,path:'/demo'})
const send = (type,target,isTrusted=true)=>listeners.get(type)({type,target,isTrusted})
call('start')
send('change',new Element('city'))
send('change',new Element('name','password'))
send('change',new Element('otp'))
send('change',new Element('验证码'))
send('click',new Element('save'),false)
send('click',new Element('search'))
assert.deepEqual(JSON.parse(call('poll')), {steps:['fill #city | {{input1}}','click #search'],skipped:0})
assert.deepEqual(JSON.parse(call('poll')).steps,[])
for(let i=0;i<30;i++) send('click',new Element('more'))
const tail = JSON.parse(call('stop'))
assert.equal(tail.steps.length,28)
assert.equal(tail.skipped,2)
assert.equal(listeners.size,0)
call('start',true)
send('change',Object.assign(new Element('region'),{value:'华东区'}))
assert.deepEqual(JSON.parse(call('poll')).steps,['fill #region | 华东区'])
timeout()
assert.equal(listeners.size,0)
assert.equal(call('poll'),'expired')
location.pathname='/new'
assert.equal(call('start'),'moved')
console.log('Recorder filtering, placeholders, trusted events, limits and cleanup passed')
