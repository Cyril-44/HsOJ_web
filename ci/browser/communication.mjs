// Communication configuration, independent mode files, file roles and A+B timing.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const user = { id:id(1), email:'author@example.com', displayName:'Author', role:'admin', isActive:true, preferredLocale:'zh-CN' }
const token = `header.${Buffer.from(JSON.stringify({sub:user.id,exp:1999999999})).toString('base64url')}.signature`
const modes = ['dual_source','shared_source','single_source']
const files = [...modes.map((mode,i)=>({id:id(20+i),path:`interactor_${mode}.cpp`,size:32})), {id:id(23),path:'checker.cpp',size:16},{id:id(24),path:'lib.h',size:16},{id:id(25),path:'prepend.cpp',size:16},{id:id(26),path:'custom.cpp',size:16}]
const sources = new Map(files.map(file=>[file.id,`// ${file.path}\nint main() {}`]))
const bank={id:id(2),slug:'main',displayName:'Main',isEnabled:true,isPrimary:true,kind:'local'}
let problem={id:id(3),slug:'communication-fixture',bankId:bank.id,bank,ownerId:user.id,grants:[],permissions:{edit:true,assignPermissions:true},tags:[],difficulty:0,languages:[{language:'cpp',version:'17'}],currentRevisionId:id(4),revisions:[],currentRevision:{id:id(4),revisionNo:1,typeCode:'communication',timeLimitMs:1000,memoryLimitKb:262144,state:'draft',branches:[{branch:'Default',language:'zh-CN',title:'Communication fixture',statementMode:'markdown',statement:'Text'}],typeConfig:{interactor:{fileId:id(20)},communication:{mode:'dual_source',interactors:Object.fromEntries(modes.map((mode,i)=>[mode,{fileId:id(20+i)}])),main:{prepend:{fileId:id(25)}}}}}}
const writes=[],errors=[],requests=[]
let releaseA,startedA
const aReady=new Promise(resolve=>{startedA=resolve}), aRelease=new Promise(resolve=>{releaseA=resolve})
let holdA=true
let releaseUpload
const uploadRelease=new Promise(resolve=>{releaseUpload=resolve})
const browser=await chromium.launch({headless:true})
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}})
 await context.addInitScript(token=>{localStorage.setItem('oj.accessToken',token);localStorage.setItem('oj.locale','zh-CN');localStorage.setItem('oj.theme','dark');localStorage.setItem('oj.submission.disableAdvancedEditor','true')},token)
 await context.route(/\/api\//,async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname.slice(4),method=request.method()
  if(!url.pathname.startsWith('/api/'))return route.continue()
  requests.push(path)
  let data={items:[]}
  if(path==='/auth/recaptcha-policy')data={deploymentEnabled:false,revision:{revisionNo:1,enabled:{}},catalog:[]}
  else if(path==='/auth/me')data=user
  else if(path==='/auth/refresh')data={user,accessToken:token}
  else if(path==='/domains/0')data={id:'0',name:'HsOJ',kind:'root'}
  else if(path==='/domains/0/me')data={domainId:'0',userId:user.id,role:'owner',allowPermissions:[],denyPermissions:[]}
  else if(path==='/problems/catalog/banks')data={items:[bank]}
  else if(path==='/problems/catalog/types')data={items:['traditional','communication','interactive'].map(code=>({code,displayName:code,isEnabled:true}))}
  else if(path==='/problems/catalog/languages')data={items:[{language:'cpp',version:'17'}]}
  else if(path==='/problems/communication-fixture/editor'){
   if(method==='PATCH'){const body=request.postDataJSON();writes.push(body);problem={...problem,currentRevision:{...problem.currentRevision,...body,revisionNo:problem.currentRevision.revisionNo+1}};data={version:problem.currentRevision.revisionNo,revisionId:problem.currentRevisionId,publishedRevisionId:id(4),updatedAt:new Date().toISOString()}}
   else data=problem
  }else if(path==='/personal/files/upload'&&method==='POST'){
   assert(request.postDataBuffer().toString().includes('interactor_shared_source.cpp'))
   await uploadRelease
   data={id:id(30),category:'testdata',size:32}
  }else if(path.endsWith('/editor/testdata'))data={version:1,typeCode:problem.currentRevision.typeCode,subtaskMode:false,groups:[],reason:'Fixture'}
  else if(path==='/problems/communication-fixture/files')data={items:files}
  else if(path.startsWith('/personal/files/')&&path.endsWith('/raw')){
   const fileId=path.split('/')[3]
   if(fileId===id(20)&&holdA){holdA=false;startedA();await aRelease}
   return route.fulfill({contentType:'text/plain',body:sources.get(fileId)||'fixture'})
  }else if(path===`/submissions/${id(50)}`){
   const result={id:id(51),revisionNo:1,trigger:'submit',status:'done',verdict:'accepted',verdictCode:'accepted',score:100,totalTimeMs:30,maxTimeMs:30,peakMemoryKb:256,createdAt:'2026-10-25T00:00:00Z',finishedAt:'2026-10-25T00:00:00Z',cases:[{caseId:id(52),caseNo:1,status:'done',verdict:'accepted',verdictCode:'accepted',score:100,timeMs:30,stageATimeMs:10,stageBTimeMs:20,wallTimeMs:40,memoryKb:256,exitCode:0}]}
   data={id:id(50),userId:user.id,problemSlug:problem.slug,language:'cpp/17',currentRevision:result,revisions:[result],sourceAvailable:false,codePermission:'owner'}
  }
  await route.fulfill({contentType:'application/json',body:JSON.stringify({data})})
 })
 const page=await context.newPage()
 page.setDefaultTimeout(12000)
 page.on('pageerror',error=>errors.push(error.message))
 const tabs=page.locator('.editor-tabs [role=tab]'), config=page.locator('.judge-config'), selector=config.locator('select').first(), code=config.locator('.judge-asset textarea')
 const waitCode=async value=>page.waitForFunction(value=>document.querySelector('.judge-asset textarea')?.value===value,value)
 const save=async()=>{const saved=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/problems/communication-fixture/editor'&&response.request().method()==='PATCH');await page.getByRole('button',{name:'保存草稿',exact:true}).click();const reason=page.locator('.reason-panel:visible .reason-submit');await reason.waitFor();await reason.click();await reason.waitFor({state:'hidden'});await(await saved).finished()}
 await page.goto(`${base}/problems/communication-fixture/edit?tab=config`)
 await config.waitFor().catch(async error=>{console.error({requests,errors,url:page.url(),body:(await page.locator('body').innerText()).slice(0,2000)});throw error})
 console.log('Communication configuration loaded')
 await Promise.race([aReady,new Promise((_,reject)=>setTimeout(()=>reject(new Error(JSON.stringify({requests,errors}))),15000))])
 await selector.selectOption('shared_source')
 await waitCode(sources.get(id(21)))
 const staleResponse=page.waitForResponse(response=>new URL(response.url()).pathname===`/api/personal/files/${id(20)}/raw`)
 releaseA()
 await staleResponse
 assert.equal(await code.inputValue(),sources.get(id(21)),'late A download replaced shared interactor')
 for(const [mode,n]of [['single_source',22],['dual_source',20],['shared_source',21]]){
  await selector.selectOption(mode)
  await waitCode(sources.get(id(n)))
  assert(await config.locator('.judge-asset strong').getByText(`interactor_${mode}.cpp`,{exact:true}).isVisible())
 }
 const uploadStarted=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/personal/files/upload')
 await code.fill(sources.get(id(21))+'\n// edit before switching')
 await uploadStarted
 await selector.selectOption('single_source')
 await waitCode(sources.get(id(22)))
 assert(await page.getByRole('button',{name:'保存草稿',exact:true}).isEnabled(),'switching while uploading left the editor locked')
 const uploadFinished=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/personal/files/upload')
 releaseUpload()
 await(await uploadFinished).finished()
 assert.equal(await code.inputValue(),sources.get(id(22)),'stale upload replaced the active mode')
 await save()
 assert.equal(writes.at(-1).typeConfig.communication.mode,'single_source')
 assert.equal(writes.at(-1).typeConfig.communication.harness,undefined,'ordinary interaction must not require a harness')
 await page.reload()
 await waitCode(sources.get(id(22)))
 await selector.selectOption('dual_source')
 await waitCode(sources.get(id(20)))
 assert.equal(problem.currentRevision.typeConfig.communication.main.prepend.fileId,id(25))
 await selector.selectOption('shared_source')
 await tabs.nth(2).click()
 const assign=async(path,label)=>{await page.locator(`[data-file-path="${path}"]`).click({button:'right'});await page.getByRole('menuitem',{name:label,exact:true}).click()}
 await assign('custom.cpp','设为交互库（interactor）')
 await assign('lib.h','设为头文件（header）')
 await tabs.nth(1).click()
 await waitCode(sources.get(id(26)))
 await save()
 const saved=problem.currentRevision.typeConfig
 assert.equal(saved.communication.interactors.shared_source.fileId,id(26))
 assert.equal(saved.communication.interactors.dual_source.fileId,id(20))
 assert.equal(saved.communication.interactors.single_source.fileId,id(22))
 assert.deepEqual(saved.headers,[{name:'lib.h',source:{fileId:id(24)}}])
 // A traditional problem uses the same file manager for a checker source.
 problem.currentRevision={...problem.currentRevision,typeCode:'traditional',typeConfig:{}}
 await page.goto(`${base}/problems/communication-fixture/edit?tab=testdata`)
 await assign('checker.cpp','设为特殊检查器（checker）')
 await tabs.nth(1).click()
 await waitCode(sources.get(id(23)))
 await save()
 assert.deepEqual(problem.currentRevision.typeConfig.checker,{kind:'testlib',source:{fileId:id(23)}})
 await page.goto(`${base}/submissions/${id(50)}`)
 await page.getByRole('button',{name:'列表视图',exact:true}).click()
 await page.locator('.case-row').click()
 await page.getByText('A：10 ms + B：20 ms = 总用时 30 ms',{exact:true}).waitFor()
 assert.match(await page.locator('.case-row .case-stat').first().innerText(),/30 ms/)
 await page.screenshot({path:'/tmp/hsoj-communication-timing.png',fullPage:true})
 await page.setViewportSize({width:390,height:844})
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'timing view overflows mobile')
 assert.deepEqual(errors,[])
 console.log('Communication: independent persisted mode files; late file responses isolated; optional harness; context-menu interactor/header/checker roles; A+B timing and mobile layout passed')
}finally{releaseA();releaseUpload();await browser.close()}
