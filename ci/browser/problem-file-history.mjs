// Unified file-operation view: one row per batch, immutable manifests and draft CAS.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const user = { id:id(1),email:'files@example.test',displayName:'Owner',role:'admin',isActive:true,preferredLocale:'zh-CN' }
const token=`header.${Buffer.from(JSON.stringify({sub:user.id,exp:1999999999})).toString('base64url')}.signature`
const bank={id:id(2),slug:'main',displayName:'Main',isPrimary:true,isEnabled:true}
const revision={id:id(3),revisionNo:4,typeCode:'traditional',typeConfig:{},timeLimitMs:1000,memoryLimitKb:262144,state:'draft',branches:[{branch:'Default',title:'Files',statementMode:'markdown',statement:'Fixture'}]}
const allFiles=Array.from({length:80},(_,n)=>({id:id(100+n),path:`cases/${n+1}.in`,size:10,checksum:'',contentType:'text/plain',createdAt:new Date().toISOString()}))
const entries=Array.from({length:25},(_,n)=>({...revision,id:id(20+n),revisionNo:30-n,firstRevision:30-n,operationId:id(300+n),action:'files_upload',fileCount:80,reason:`Batch ${n+1}`,createdAt:new Date().toISOString()}))
let head=4,files=[],conflict=true
const writes=[],reads=[],errors=[]
const browser=await chromium.launch({headless:true})
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}})
 await context.addInitScript(token=>{localStorage.setItem('oj.accessToken',token);localStorage.setItem('oj.locale','zh-CN');localStorage.setItem('oj.theme','dark')},token)
 await context.route(/\/api\//,async route=>{
  const request=route.request(),url=new URL(request.url());if(!url.pathname.startsWith('/api/'))return route.continue()
  const path=url.pathname.slice(4),method=request.method();if(method==='GET')reads.push(path)
  let data={items:[]}
  if(path==='/auth/me')data=user
  else if(path==='/auth/refresh')data={user,accessToken:token}
  else if(path==='/problem-banks')data={items:[bank]}
  else if(path==='/problem-types')data={items:[{code:'traditional',displayName:'Traditional',isEnabled:true}]}
  else if(path==='/domains/0')data={id:'0',name:'HsOJ',kind:'global'}
  else if(path==='/domains/0/me')data={domainId:'0',userId:user.id,role:'owner',allowPermissions:[],denyPermissions:[]}
  else if(path==='/problems/history-fixture/editor')data={id:id(4),slug:'history-fixture',bankId:bank.id,bank,ownerId:user.id,version:head,currentRevisionId:id(3),currentRevision:{...revision,revisionNo:head},permissions:{edit:true,assignPermissions:true},tags:[],languages:[]}
  else if(path.endsWith('/editor/testdata'))data={version:head,typeCode:'traditional',subtaskMode:false,groups:[]}
  else if(path==='/problems/history-fixture/files')data={items:files}
  else if(path==='/problems/history-fixture/history') {const page=Number(url.searchParams.get('page')||1);assert.equal(url.searchParams.get('kind'),'files');data={items:entries.slice((page-1)*20,page*20),total:entries.length,page,pageSize:20}}
  else if(/\/history\/[^/]+\/files$/.test(path))data={items:allFiles,changes:allFiles.map(file=>({kind:'add',after:{fileId:file.id,path:file.path,size:file.size}})),revision:30}
  else if(path.endsWith('/restore')){
   const body=request.postDataJSON();writes.push({path,body});assert.deepEqual(body.modules,['files'])
   if(conflict){conflict=false;head++;return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:{code:'revision_conflict',message:'revision changed'}})})}
   assert.equal(body.expectedRevision,head);head++;files=allFiles;data={version:head,revisionId:id(90),publishedRevisionId:id(3),updatedAt:new Date().toISOString()}
  }
  await route.fulfill({contentType:'application/json',body:JSON.stringify({data})})
 })
 const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message))
 const openHistory=async()=>{await page.locator('.editor-tabs [role=tab]').nth(2).click();await page.locator('.problem-files-panel').getByRole('button',{name:'文件历史',exact:true}).click();const dialog=page.getByRole('dialog',{name:'文件历史',exact:true});await dialog.locator('.file-list li').first().waitFor();return dialog}
 await page.goto(`${base}/problems/history-fixture/edit`);let dialog=await openHistory()
 assert(await dialog.evaluate(node=>node.matches(':modal')));assert.equal(await dialog.locator('nav > button').count(),20);assert.equal(await dialog.locator('.file-list li').count(),80);assert.equal(await dialog.locator('.file-changes li').count(),80)
 await dialog.locator('.pages').getByRole('button',{name:'→',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.file-history-dialog nav>button').length===5)
 assert.equal(await dialog.locator('nav > button').count(),5,'history must request another server page')
 const confirmation=page.locator('.confirm-dialog[open]')
 await dialog.getByRole('button',{name:'恢复',exact:true}).click();await confirmation.waitFor()
 assert.match(await confirmation.innerText(),/仅恢复.*文件清单/)
 assert.equal(writes.length,0,'opening a confirmation must not restore files')
 await confirmation.getByRole('button',{name:'取消',exact:true}).click()
 assert.equal(writes.length,0)
 await dialog.getByRole('button',{name:'恢复',exact:true}).click()
 await confirmation.getByRole('button',{name:'恢复',exact:true}).click();await dialog.getByRole('alert').waitFor();assert.equal(writes.length,1);assert.equal(files.length,0)
 assert.match(await dialog.getByRole('alert').innerText(),/修订已变化/)
 await dialog.getByRole('button',{name:'关闭',exact:true}).click();await page.reload();dialog=await openHistory()
 await page.setViewportSize({width:375,height:844});assert(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1));await page.screenshot({path:'/tmp/hsoj-unified-file-history-mobile.png'})
 await dialog.getByRole('button',{name:'恢复',exact:true}).click();await confirmation.getByRole('button',{name:'恢复',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal(writes.length,2);assert.equal(writes[1].body.expectedRevision,5);assert.equal(files.length,80)
 assert(!reads.some(path=>path.includes('/files/history')||/\/files\/[0-9a-f-]+\/history$/.test(path)));assert.deepEqual(errors,[])
 console.log('Unified file batches, server paging, modal, 80-file manifests, stale restore preservation and files-only restore passed')
}finally{await browser.close()}
