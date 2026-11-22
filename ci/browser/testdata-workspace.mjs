// Local fixtures exercise mode conversion, resizing and delayed manual saves.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const user = {id:id(1),displayName:'Owner',role:'admin',isActive:true}
const token = `header.${Buffer.from(JSON.stringify({sub:user.id,exp:1999999999})).toString('base64url')}.signature`
const bank = {id:id(2),slug:'main',displayName:'Main',isPrimary:true,isEnabled:true}
const revision = {id:id(3),revisionNo:1,typeCode:'traditional',typeConfig:{},timeLimitMs:1000,memoryLimitKb:262144,state:'draft',branches:[{branch:'Default',title:'Workspace',statementMode:'markdown',statement:'Fixture'}]}
let version=1, serial=20, holdUpload=true, failUpload=false, releaseUpload, releasePatch, holdPatch=true
const uploadGate=new Promise(resolve=>{releaseUpload=resolve}), patchGate=new Promise(resolve=>{releasePatch=resolve})
const patches=[], uploads=[], errors=[], contents=new Map()
let groups=[{name:'Default',scoringType:'sum',score:100,cases:[]}], subtaskMode=false, files=[]
const browser=await chromium.launch({headless:true})
try {
 const context=await browser.newContext({viewport:{width:1440,height:1000}})
 await context.addInitScript(token=>{localStorage.setItem('oj.accessToken',token);localStorage.setItem('oj.locale','zh-CN');localStorage.setItem('oj.theme','dark')},token)
 await context.route(/\/api\//,async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname.slice(4)
  if(!url.pathname.startsWith('/api/'))return route.continue()
  let data={items:[]},headers={}
  if(path==='/auth/me')data=user
  else if(path==='/auth/recaptcha-policy')data={deploymentEnabled:false,revision:{revisionNo:1,enabled:{fixture:false}},groups:['read'],catalog:[{operationId:'fixture',family:'read',method:'GET',path:'/problems/{slug}',captcha:{version:3,action:'read',defaultEnabled:false,availability:'enabled'}}]}
  else if(path==='/domains/0')data={id:'0',name:'HsOJ',kind:'root'}
  else if(path==='/domains/0/me')data={domainId:'0',userId:user.id,role:'owner',allowPermissions:[],denyPermissions:[]}
  else if(path==='/problems/catalog/banks')data={items:[bank]}
  else if(path==='/problems/catalog/types')data={items:[{code:'traditional',displayName:'Traditional',isEnabled:true}]}
  else if(path==='/problems/workspace-fixture/editor') {
   if(request.method()==='PATCH') {
    const body=request.postDataJSON();patches.push(body)
    if(holdPatch){holdPatch=false;await patchGate}
    assert.equal(body.expectedRevisions.testdata,version)
    if(body.testdata){groups=body.testdata.groups;subtaskMode=body.testdata.subtaskMode}
    data={version:++version,sectionVersions:{testdata:version},revisionId:id(version+100),updatedAt:new Date().toISOString()}
   } else data={id:id(4),slug:'workspace-fixture',version,bank,bankId:bank.id,ownerId:user.id,currentRevision:{...revision,revisionNo:version},currentRevisionId:revision.id,permissions:{edit:true,assignPermissions:true},tags:[],languages:[]}
  } else if(path.endsWith('/editor/testdata'))data={version,typeCode:'traditional',subtaskMode,groups}
  else if(path==='/problems/workspace-fixture/files') {
   if(request.method()==='POST') {
    const form=await new Response(request.postDataBuffer(),{headers:{'Content-Type':request.headers()['content-type']}}).formData()
    const batch=await Promise.all(form.getAll('file').map(async file=>({name:file.name,text:await file.text()})))
    uploads.push(batch)
    if(holdUpload){holdUpload=false;await uploadGate}
    if(failUpload){failUpload=false;return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'unavailable',message:'Fixture save failure'}})})}
    const items=batch.map(file=>{const entry={id:id(serial++),path:file.name,size:Buffer.byteLength(file.text),contentType:'text/plain',createdAt:new Date().toISOString()};contents.set(entry.id,file.text);return entry})
    files.push(...items);data={items};headers={'X-HsOJ-Revision':String(++version)}
   } else data={items:files}
  } else if(path.includes('/testdata/files/')) {
   const fileId=path.split('/').at(-2),text=contents.get(fileId)||''
   data={fileId,size:Buffer.byteLength(text),editable:true,text,contentType:'text/plain'}
  }
  await route.fulfill({contentType:'application/json',headers,body:JSON.stringify({data})})
 })
 const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message));await page.clock.install()
 await page.goto(`${base}/problems/workspace-fixture/edit?tab=testdata`)
 await page.locator('.workspace-editor').waitFor()
 assert.equal(await page.locator('.testdata-status').count(),0)
 assert.equal(await page.getByRole('button',{name:'恢复草稿',exact:true}).count(),0)
 const toggle=page.getByRole('checkbox',{name:'启用 Subtask 模式',exact:true})
 const overlay=page.locator('.case-expand:not(.case-expand-leave-active) .testdata-saving-overlay')
 const firstPatchStarted=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/problems/workspace-fixture/editor'&&request.method()==='PATCH')
 await toggle.check()
 assert.equal(await page.locator('.subtask-name').inputValue(),'Subtask 1')
 assert.equal(await page.locator('.subtask-scoring-toggle').innerText(),'Min')
 await page.clock.fastForward(60_100)
 await firstPatchStarted
 // The first autosave is held: it must never mask or disable local editing.
 assert.equal(await overlay.count(),0)
 assert.equal(await page.locator('.subtask-name').isEnabled(),true)
 const firstPatchFinished=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/problems/workspace-fixture/editor'&&response.request().method()==='PATCH')
 releasePatch()
 await firstPatchFinished
 const secondPatchFinished=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/problems/workspace-fixture/editor'&&response.request().method()==='PATCH')
 await toggle.uncheck()
 await page.clock.fastForward(60_100)
 await secondPatchFinished
 await page.clock.resume()
 assert.equal(patches.at(-1).testdata.groups[0].name,'Default')
 assert.equal(patches.at(-1).testdata.groups[0].scoringType,'sum')
 await toggle.check()
 await page.locator('.subtask-name').fill('Custom')
 await toggle.uncheck();await toggle.check()
 assert.equal(await page.locator('.subtask-name').inputValue(),'Custom')
 const split=page.locator('.testdata-split'),divider=split.getByRole('separator'),left=split.locator('.split-pane__left')
 const before=await left.boundingBox(),bar=await divider.boundingBox()
 assert(bar.width>=12,'resize target must remain usable')
 assert(Number(await divider.evaluate(el=>parseFloat(getComputedStyle(el,'::before').width)))>0,'divider must be visible')
 await page.mouse.move(bar.x+bar.width/2,bar.y+100);await page.mouse.down();await page.mouse.move(bar.x+bar.width/2+120,bar.y+100,{steps:8});await page.mouse.up()
 assert((await left.boundingBox()).width>before.width+90)
 const resized=(await left.boundingBox()).width
 await divider.focus();await page.keyboard.press('ArrowLeft')
 assert((await left.boundingBox()).width<resized)
 await page.locator('.case-table-add').click()
 await page.getByRole('textbox',{name:'输入数据（input）',exact:true}).fill('1\n')
 await page.getByRole('textbox',{name:'期望输出（answer）',exact:true}).fill('2\n')
 await page.getByRole('button',{name:'完成',exact:true}).click()
 await overlay.waitFor()
 const region=page.locator('.case-expand:not(.case-expand-leave-active)')
 assert(await region.locator('.case-expand-content').evaluate(el=>el.inert))
 assert.equal(await page.locator('dialog:modal').count(),0,'saving must not open a whole-page modal')
 const box=await overlay.boundingBox(),area=await region.boundingBox()
 assert(Math.abs(box.x-area.x)<4&&Math.abs(box.y-area.y)<2)
 assert(box.width<=area.width&&box.height<=area.height,'mask stays within this testcase')
 const spinner=await overlay.locator('.testdata-saving-spinner').boundingBox()
 assert(Math.abs(spinner.x+spinner.width/2-(box.x+box.width/2))<5)
 await page.locator('.subtask-name').fill('Custom updated')
 assert.equal(await page.locator('.subtask-name').inputValue(),'Custom updated','the rest of the editor remains usable')
 await page.keyboard.press('Escape')
 assert(await overlay.isVisible(),'Escape must not discard a pending save')
 await page.screenshot({path:'/tmp/hsoj-testdata-saving-dark.png'})
 await page.locator('.case-table-add').click()
 const active=page.locator('.case-expand:not(.case-expand-leave-active)')
 await active.getByRole('textbox',{name:'输入数据（input）',exact:true}).fill('3\n')
 await active.getByRole('textbox',{name:'期望输出（answer）',exact:true}).fill('4\n')
 assert.match(await active.locator('.case-expand-head').innerText(),/#2/)
 releaseUpload()
 await page.locator('.case-table-row[data-key]').first().waitFor()
 assert.equal(await active.getByRole('textbox',{name:'输入数据（input）',exact:true}).inputValue(),'3\n','earlier completion cannot close or overwrite a different testcase')
 assert.equal(uploads.length,2)
 assert.deepEqual(uploads.flat().map(f=>f.text),['1\n','2\n'])
 await active.getByRole('button',{name:'完成',exact:true}).click()
 await page.waitForFunction(()=>document.querySelectorAll('.case-table-row[data-key]').length===2)
 await page.locator('.case-expand').waitFor({state:'hidden'})
 assert.equal(uploads.length,4)
 assert.deepEqual(uploads.flat().map(f=>f.text),['1\n','2\n','3\n','4\n'])
 await page.locator('.case-table-row[data-key]').first().click()
 await page.getByRole('textbox',{name:'输入数据（input）',exact:true}).fill('retained after failure')
 failUpload=true
 await page.getByRole('button',{name:'完成',exact:true}).click()
 await page.locator('.notification-error').waitFor()
 await overlay.waitFor({state:'hidden'})
 assert(patches.some(patch=>patch.testdata?.groups[0].cases[0]?.input?.text==='retained after failure'))
 await page.locator('.notification-error .notification-close').click()
 await page.setViewportSize({width:390,height:844})
 await split.locator(':scope.split-pane--stacked').waitFor()
 assert.equal(await divider.isVisible(),false)
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 assert.deepEqual(errors,[])
 console.log('PASS empty/default mode conversion, custom group preservation, visible pointer/keyboard resizing, silent autosave, testcase-only input/Escape lock and concurrent editing and failed-save recovery')
} finally {releasePatch?.();releaseUpload?.();await browser.close()}
