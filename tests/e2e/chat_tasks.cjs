// Playwright with actual worker, workbook XML, and test-only desktop command adapters.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {unzipSync,strFromU8}=require('fflate')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const samples=require('../../src/examples.json')
const file=path.resolve(__dirname,'../fixtures/echo-sales.xlsx')
const parts={}
for(const [item,bytes] of Object.entries(unzipSync(readFileSync(file)))){
 if(!item.startsWith('xl/'))continue
 if(item.endsWith('.xml')||item.endsWith('.rels'))parts[item]=strFromU8(bytes)
}
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:1350,height:812}})
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.setDefaultTimeout(7000)
  const get=s=>page.locator(s)
  const act=a=>get('[data-a="'+a+'"]:visible').first().click()
  const command=async value=>{
   await get('#prompt').fill(value)
   await get('#prompt').press('Enter')
   await get('#taskForm').waitFor()
  }
  const snap=name=>process.env.ECHO_SCREENSHOTS?page.screenshot({path:path.join(process.env.ECHO_SCREENSHOTS,'task-'+name+'.png')}):null
  const state=async text=>get('#runState').getByText(text,{exact:true}).waitFor()
  await page.addInitScript(({samples,parts})=>{
   window.calls=[]
   const board={revision:1,online:true,logs:[],tasks:samples.map((s,k)=>({id:k+1,k,p:s[1],s:4,approved:true,time:Date.now()}))}
   window.echoAPI=async(n,a)=>{
    calls.push([n,a])
    if(n==='bootstrap')return {samples,admin:false}
    if(n==='snapshot')return a.revision?{}:{board}
    if(n==='sheet_demo')return 'demo'
    if(n==='sheet_open')return parts
    if(n==='sheet_export')return 'test.xlsx'
    if(n==='native_window'){
     if(a.op==='list')return {items:[{app:'Test',title:'订单',id:7}]}
     if(a.op==='select')return {selected:true}
     if(a.op==='status')return {origin:'window:1',live:true}
     return {}
    }
    if(n==='native_frame'||n==='browser_frame')return new Uint8Array([1])
    if(n==='native_control')return a.action==='inspect'?{controls:[{id:'plus',label:'放大',action:'click'}]}:{ok:true}
    if(n==='recordings')return {files:[{program:{name:'已录制操作',scope:'https://example.test/',steps:'fill #name | {{input1}}\nclick #apply'}}]}
    if(n==='pair_chrome')return 'local'
    if(n==='browser_location')return {origin:'chrome://local/1',site:'https://example.test/',extension:true,live:true}
    if(n==='browser_action'||n==='stop_chrome')return null
    throw Error('Unexpected IPC '+n)
   }
  },{samples,parts})
  await page.goto(pathToFileURL(path.resolve(__dirname,'../../ui/index.html')).href)
  await get('#prompt').pressSequentially('/task')
  await get('.chooser [data-a="execution"]').waitFor()
  await get('#prompt').press('Enter')
  await act('cancelForm')
  await command('/task 销售日报')
  assert.ok(!await get('#taskDock').isVisible())
  assert.equal(await get('#taskTitle').inputValue(),'销售日报')
  assert.ok(!await page.evaluate(()=>calls.some(([n])=>['open_execution_window','sheet_open','sheet_demo'].includes(n))))
  await snap('form')
  await act('startTask')
  await state('执行中')
  await act('pauseRun')
  await state('已暂停')
  const count=await get('.run-entry').count()
  await page.waitForTimeout(800)
  assert.equal(await get('.run-entry').count(),count)
  await act('pauseRun')
  await state('已完成')
  assert.match(await get('.task-reply').innerText(),/3 条销售明细，销售额合计 ¥6,664.00/)
  await snap('result')
  await act('hideRun')
  await act('search')
  await get('#taskSearch').fill('tesk')
  await get('#taskSearch').press('Enter')
  await get('#taskKind').selectOption('sheet')
  await get('#taskValue').fill('48')
  await act('startTask')
  await get('.marked').waitFor()
  assert.match(await get('.task-reply').last().innerText(),/执行中/)
  assert.match(await get('.task-reply').last().innerText(),/定位 C2/)
  await page.setViewportSize({width:900,height:650})
  await snap('compact')
  await state('已完成')
  await get('#runActions [data-a^="exportRun"]').click()
  assert.match(await page.evaluate(()=>calls.find(([n])=>n==='sheet_export')[1].xml),/<v>48<\/v>/)
  await act('hideRun')
  await command('/task')
  await get('#taskKind').selectOption('window')
  await get('#taskWindow').selectOption('7')
  await act('startTask')
  await get('#runControlChoice').selectOption('plus')
  assert.ok(!await page.evaluate(()=>calls.some(([n,a])=>n==='native_control'&&a.action==='click')))
  await act('confirmRunControl')
  await state('已完成')
  assert.equal(await page.evaluate(()=>calls.filter(([n,a])=>n==='native_control'&&a.action==='click').length),1)
  await act('hideRun')
  await command('task')
  await get('#taskKind').selectOption('chrome')
  await get('#taskProgram').selectOption('0')
  await get('[data-task-param]').fill('private')
  await act('startTask')
  await state('已完成')
  assert.equal(await page.evaluate(()=>calls.filter(([n])=>n==='browser_action').length),2)
  assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('private')))
  await command('/task')
  assert.ok(!await get('#taskDock').isVisible())
  await get('#taskKind').selectOption('sheet')
  await get('#taskValue').fill('75')
  await act('startTask')
  await get('.marked').waitFor()
  await act('takeRun')
  await state('已接管')
  await act('manualCell:C2')
  await get('#manualCellValue').fill('81')
  await get('#manualCellValue').press('Enter')
  assert.equal(await get('.marked').innerText(),'81')
  await act('hideRun')
  await command('tesk')
  await get('#taskKind').selectOption('sheet')
  await get('#taskCell').fill('E2')
  await get('#taskValue').fill('50')
  await act('startTask')
  await state('失败')
  assert.match(await get('#runLog').innerText(),/不可填写/)
  await act('hideRun')
  await command('/task')
  await act('startTask')
  await act('stopRun')
  await state('已停止')
  await page.reload()
  await act('history')
  assert.equal(await get('.doc [data-a^="viewRun"]').count(),7)
  await act('tab:records')
  await get('.doc [data-a^="viewRun"]').first().click()
  await state('已停止')
  assert.deepEqual(errors,[])
  console.log('Chat task form, worker, report, workbook, native consent, Chrome playback, pause, stop, takeover and archive passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
