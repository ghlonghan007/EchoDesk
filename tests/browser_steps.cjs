const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname, '../ui/execution.js'), 'utf8')
const parser = source.slice(source.indexOf('function parseSteps('), source.indexOf('\nconst delay='))
const parseSteps = Function(`${parser}; return parseSteps`)()
assert.deepEqual(parseSteps('highlight #title\nfill #message | 示例内容\nclick #submit\nwait 300'), [
 {action:'highlight',selector:'#title',label:'highlight #title'},
 {action:'fill',selector:'#message',value:'示例内容',label:'fill #message | 示例内容'},
 {action:'click',selector:'#submit',label:'click #submit'},
 {action:'wait',ms:300,label:'wait 300'}
])
for (const input of ['', 'click', 'fill #x', 'wait -1', 'wait 10001', 'wait 2.5', 'invalid #x', Array(31).fill('highlight body').join('\n')]) {
 assert.throws(()=>parseSteps(input), Error, input)
}
console.log('Browser workflow parsing verified')
