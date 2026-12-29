// Run with Playwright and an installed Chrome. Only uses local mock IPC and test data.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const path=require('node:path')

;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:616,height:518}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(3500)
  const at=id=>page.locator('#'+id)
  const click=id=>at(id).click()
  const visible=id=>at(id).isVisible()
  const snap=async name=>{
   if(process.env.ECHO_SCREENSHOTS)await page.screenshot({path:path.join(process.env.ECHO_SCREENSHOTS,name+'.png')})
  }
  await page.addInitScript(()=>{
   window.__TAURI__={core:{invoke:async(name,args)=>{
    if(name==='browser_location'||name==='stop_chrome')return null
    if(name==='native_window'){
     if(args.op==='list')return {items:[{app:'WPS',title:'测试表格',id:7}]}
     if(args.op==='select')return {selected:true}
     if(args.op==='status')return {desktop:true,live:true,origin:'window:5',title:'测试表格',name:'WPS'}
     return {}
    }
    if(name==='native_frame'){
     const canvas=document.createElement('canvas')
     canvas.width=300
     canvas.height=200
     const context=canvas.getContext('2d')
     context.fillStyle='#fff'
     context.fillRect(0,0,300,200)
     return (await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'))).arrayBuffer()
    }
    if(name==='native_control')return {controls:[{action:'click',label:'放大',id:'zoom'},{action:'fill',label:'查找',id:'find'}]}
    if(name==='sheet_demo')return 'demo'
    if(name==='sheet_open')return {
     'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="1" Target="worksheets/test.xml"/></Relationships>',
     'xl/workbook.xml':'<workbook xmlns:r="ref"><sheet name="明细" r:id="1"/></workbook>',
     'xl/worksheets/test.xml':'<worksheet><sheetData><row r="1"><c r="A1"><v>3</v></c><c r="B1"><f>A1+2</f></c></row></sheetData></worksheet>'
    }
    throw Error('Unexpected IPC '+name)
   }}}
  })
  await page.goto(pathToFileURL(path.resolve(__dirname,'../../ui/execution.html')).href+'?configure=true')
  await at('source').waitFor()
  assert.equal(await page.locator('input:visible, textarea:visible, select:visible').count(),0)
  await snap('source')
  await click('startupLabel')
  assert.ok(await visible('intent'))
  await click('startupLabel')
  assert.ok(!await visible('intent'))
  await click('browserOptions')
  assert.ok(!await visible('url'))
  await click('native')
  assert.ok(await visible('url'))
  await click('sourceBack')
  await click('sourceBack')
  await click('workbook')
  assert.equal(await page.locator('dialog[open]').count(),1)
  await page.keyboard.press('Escape')
  await click('workbook')
  assert.ok(!await visible('sheetList'))
  await click('demoBook')
  await click('openBook')
  await at('cell-A1').waitFor()
  assert.equal(await page.locator('#grid input').count(),0)
  await snap('sheet')
  await click('cell-B1')
  assert.equal(await page.locator('#grid input').count(),0)
  await click('cell-A1')
  await page.locator('#grid input').fill('12')
  await page.keyboard.press('Escape')
  assert.equal(await at('cell-A1').innerText(),'3')
  await click('record')
  await click('stepsOnly')
  await click('cell-A1')
  await page.locator('#grid input').fill('48')
  await page.keyboard.press('Enter')
  assert.equal(await at('cell-A1').innerText(),'48')
  assert.equal(await page.locator('#grid input').count(),0)
  await click('record')
  await at('review').waitFor()
  assert.equal(await at('reviewPlan').innerText(),'fill #A1 | {{input1}}')
  assert.ok(!await visible('programSteps'))
  await click('editReview')
  assert.ok(await visible('programSteps'))
  await page.keyboard.press('Escape')
  await click('moreToggle')
  assert.ok(await visible('settings'))
  await page.keyboard.press('Escape')
  assert.ok(!await visible('settings'))
  await click('moreToggle')
  await click('settings')
  assert.ok(await visible('steps')&&!await visible('library'))
  await page.keyboard.press('Escape')
  await page.reload()
  await click('desktop')
  assert.equal(await page.locator('dialog[open]').count(),1)
  await page.keyboard.press('Escape')
  await click('desktop')
  assert.ok(!await visible('windowSearch'))
  await click('searchToggle')
  assert.ok(await visible('windowSearch'))
  await click('searchToggle')
  assert.ok(!await visible('windowSearch'))
  await page.locator('#windowItems button').first().click()
  await click('confirmWindow')
  await at('controls').waitFor()
  await snap('window')
  assert.ok(!await visible('changePage')&&!await visible('settings'))
  await click('controls')
  await at('controlChoice').waitFor()
  assert.ok(!await visible('controlValue')&&!await visible('runControl'))
  await at('controlChoice').selectOption('find')
  assert.ok(await visible('controlValue'))
  await at('controlValue').fill('测试')
  await click('runControl')
  assert.ok(!await visible('controlValue'))
  await click('selectControls')
  assert.equal(await page.locator('#controlRows input:visible').count(),2)
  await page.locator('#controlRows input').first().check()
  await click('grantControls')
  assert.equal(await at('agentPlan').innerText(),'点击 · 放大')
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:505,height:395})
  await click('moreToggle')
  await snap('small')
  await click('changePage')
  assert.ok(await visible('source')&&!await visible('library'))
  assert.deepEqual(errors,[])
  console.log('PiP layout, menus, on-demand fields, sheet editing, recording review and control selection passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
