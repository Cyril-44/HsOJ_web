// Local fixtures exercise ordered server queries and one-request private testcase uploads.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const user = { id: id(1), displayName: 'Fixture', role: 'admin', isActive: true, preferredLocale: 'zh-CN' }
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'signature'].join('.')
const now = new Date().toISOString()
const revision = {id:id(10),jobId:id(11),runId:id(12),revisionNo:1,status:'done',verdict:'accepted',verdictCode:'accepted',score:100,totalTimeMs:20,maxTimeMs:10,peakMemoryKb:1024,cases:[],createdAt:now,finishedAt:now}
const view = n => ({id:id(n),userId:user.id,problemId:id(4),problemSlug:'sorting',language:'cpp/17',createdAt:now,updatedAt:now,currentRevisionId:revision.id,currentRevision:revision,revisions:[revision],sourceAvailable:true,codePermission:'owner'})
const temporary = {...view(20),temporary:true,problemId:id(0),problemSlug:'',source:'int main(){}',canRejudge:true}
const importedCode = 'int main(){}\n//' + 'original-code'.repeat(150) + 'FILE-IMPORT-TAIL'
const requests = [], posts = [], uploads = [], errors = []
let releaseLink,linkStarted
const linkReady=new Promise(resolve=>{linkStarted=resolve}),linkGate=new Promise(resolve=>{releaseLink=resolve})
let failTemporary = true, failUpload = true
const browser = await chromium.launch({headless:true})
try {
 const context = await browser.newContext({viewport:{width:1280,height:1000}})
 await context.addInitScript(token => {
  localStorage.setItem('oj.accessToken',token);localStorage.setItem('oj.locale','zh-CN');localStorage.setItem('oj.theme','dark');localStorage.setItem('oj.submission.disableAdvancedEditor','true')
  window.__tokens = []
 },token)
 await context.route(/\/api\//,async route => {
  const request = route.request(), url = new URL(request.url())
  if(!url.pathname.startsWith('/api/')) return route.continue()
  const path=url.pathname.replace(/^\/api/,'')
  requests.push({path,method:request.method(),params:Object.fromEntries(url.searchParams)})
  let data = {items:[],total:0,page:1,pageSize:50}
  if(path==='/auth/me') data=user
  else if(path==='/auth/recaptcha-policy') data={deploymentEnabled:false,revision:{revisionNo:1,enabled:{}},catalog:[]}
  else if(path==='/problems/catalog/languages') data={items:[{language:'cpp',version:'17',displayName:'C++17'}]}
  else if(path==='/personal/files/import/domains') data={domains:['configured.example.org','tempfilestorage.link']}
  else if(path.startsWith('/uploads/') && path.endsWith('/events')) {
    await route.fulfill({status:200,contentType:'text/event-stream',body:'event: stream.open\ndata: {}\n\n'})
    return
  }
  else if(path==='/submissions/temporary/files') {
    const ct = request.headers()['content-type'] ?? ''
    if (ct.includes('application/json')) {
      const body = request.postDataJSON()
      linkStarted(); await linkGate
      const imported = [{name:'checker.cpp',bytes:Buffer.from('int main(){}')}]
      uploads.push({files:imported,headers:request.headers(),urls:body.urls ?? []})
      data={items:imported.map((file,index)=>({name:file.name,fileId:id(100+uploads.length*10+index),size:file.bytes.length,preview:file.bytes.subarray(0,1024).toString(),truncated:file.bytes.length>1024}))}
    } else {
      const form=await new Response(request.postDataBuffer(),{headers:{'Content-Type':ct}}).formData()
      const files=form.getAll('files')
      if(form.has('urls')) {linkStarted();await linkGate}
      const imported = form.has('urls') ? [{name:'checker.cpp',bytes:Buffer.from('int main(){}')}] : await Promise.all(files.map(async file=>({name:file.name,bytes:Buffer.from(await file.arrayBuffer())})))
      if(failUpload) {failUpload=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'unavailable',message:'Fixture upload retry'}})});return}
      uploads.push({files:imported,headers:request.headers(),urls:form.has('urls')?JSON.parse(form.get('urls')):[]})
      data={items:imported.map((file,index)=>({name:file.name,fileId:id(100+uploads.length*10+index),size:file.bytes.length,preview:file.bytes.subarray(0,1024).toString(),truncated:file.bytes.length>1024}))}
    }
  }
  else if(path==='/submissions/temporary') {
    posts.push({metadata:request.postDataJSON(),headers:request.headers()})
    if(failTemporary) {failTemporary=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'unavailable',message:'Fixture retry'}})});return}
    data=temporary
  }
  else if(path===`/submissions/${temporary.id}`) data=temporary
  else if(path==='/submissions') data={items:[view(url.searchParams.get('page')==='2'?31:30)],total:101,page:Number(url.searchParams.get('page')||1),pageSize:50}
  else if(path==='/users') data={items:[{...user,id:id(Number(url.searchParams.get('page')||1)+50),displayName:'Server page user',signature:'',createdAt:now},{...user,id:id(200),displayName:'Suspended user',role:'user',isActive:false,signature:'Suspended account fixture',createdAt:now}],total:101,page:Number(url.searchParams.get('page')||1),pageSize:50}
  else if(path==='/blogs') data={items:[{id:id(60),slug:'server-post',title:'Server page blog',authorId:user.id,visibility:'public',createdAt:now,updatedAt:now}],total:41,page:Number(url.searchParams.get('page')||1),pageSize:20}
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data})})
 })
 const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message))
 await page.goto(`${base}/problems/sorting/submissions`)
 await page.locator('.submission-row').first().waitFor().catch(async error => {console.error({url:page.url(),errors,requests,body:(await page.locator('body').innerText()).slice(0,3000)});throw error})
 assert.equal(await page.locator('.submission-row .record-problem').count(), 0, 'single-problem submissions omit problem column')
 assert.equal(await page.locator('.submission-row .problem-link').count(), 0)
 assert.equal(await page.locator('.submission-head .sort-header-btn').count(), 7)
 await page.getByRole('button',{name:'添加排序字段',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('.sort-rule'))
 await page.getByRole('button',{name:'添加排序字段',exact:true}).click()
 await Promise.all([page.waitForResponse(response=>{const u=new URL(response.url());return u.pathname==='/api/submissions'&&u.searchParams.get('sort')==='maxTimeMs:asc,peakMemoryKb:asc'}),page.locator('.sort-rule').nth(1).locator('select').first().selectOption('peakMemoryKb')])
 await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.get('page')==='2'),page.getByRole('button',{name:'下一页',exact:true}).click()])
 assert.equal(requests.filter(r=>r.path==='/submissions').at(-1).params.sort,'maxTimeMs:asc,peakMemoryKb:asc')
 await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.get('sort')==='maxTimeMs:desc,peakMemoryKb:asc'),page.locator('.sort-rule').first().locator('select').nth(1).selectOption('desc')])
 assert.equal(requests.filter(r=>r.path==='/submissions').at(-1).params.page,'1')
 // Clicking a column header sets it as the sole primary sort key (resetting secondary rules) and toggles asc/desc
 await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.get('sort')==='totalTimeMs:asc'),page.locator('.sort-header-btn[data-sort-field="totalTimeMs"]').click()])
 assert.equal(await page.locator('.sort-rule').count(), 1)
 await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.get('sort')==='totalTimeMs:desc'),page.locator('.sort-header-btn[data-sort-field="totalTimeMs"]').click()])
 await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.get('sort')==='codeBytes:asc'),page.locator('.sort-header-btn[data-sort-field="codeBytes"]').click()])
 // Clicking 提交时间 header resets back to default newest-first (no sort query param), clicking again switches to createdAt:asc
 await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.get('sort')===null),page.locator('.sort-header-btn[data-sort-field="createdAt"]').click()])
 await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.get('sort')==='createdAt:asc'),page.locator('.sort-header-btn[data-sort-field="createdAt"]').click()])
 // Status (with short chip label) & Language filters work on single-problem submissions
 await page.locator('.submission-status-select').click()
 await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.getAll('status').includes('accepted')),page.locator('.n-base-select-option').filter({hasText:'AC — 通过'}).click()])
 assert.deepEqual((await page.locator('.submission-status-select .n-tag').allTextContents()).map(s=>s.trim()), ['AC'])
 await page.keyboard.press('Escape')
 await page.locator('.submission-language-select').click()
 await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.getAll('language').includes('cpp/17')),page.locator('.n-base-select-option').filter({hasText:'C++17'}).click()])
 await page.keyboard.press('Escape')
 await page.getByRole('link',{name:'新建临时提交',exact:true}).click()
 const run=page.getByRole('button',{name:'开始测试',exact:true})
 const uploadDirect = async (files) => {
  await page.getByRole('button',{name:/上传文件 \/ 链接/}).click()
  const popover = page.locator('.problem-upload-popover')
  await popover.waitFor()
  await popover.getByRole('button',{name:/直接上传文件/}).click()
  await popover.locator('input[type=file]').setInputFiles(files)
  await popover.getByRole('button',{name:'提交',exact:true}).click()
 }
 await uploadDirect([{name:'main.cpp',mimeType:'text/plain',buffer:Buffer.from(importedCode)},{name:'1.in',mimeType:'application/octet-stream',buffer:Buffer.alloc(2048,49)}])
 await page.getByText('待上传文件',{exact:true}).waitFor()
 assert.equal(await page.locator('.pending-files > span').count(),2)
 assert.equal(requests.filter(r=>r.path==='/submissions/temporary/files').length,1,'failed uploads do not retry in a loop')
 await page.locator('.upload-queue').waitFor()
 await page.getByRole('button',{name:'重试',exact:true}).first().click()
 await page.locator('.uploaded-file .file-name').filter({hasText:'1.in'}).waitFor()
 assert.equal(await run.isDisabled(),true)
 assert.equal(await page.locator('.temporary-code-editor').inputValue(), importedCode, 'source imports use full bytes, not a 1 KiB preview')
 await uploadDirect([{name:'1.out',mimeType:'application/octet-stream',buffer:Buffer.from('2\n')},{name:'empty.in',mimeType:'application/octet-stream',buffer:Buffer.alloc(0)},{name:'empty.ans',mimeType:'application/octet-stream',buffer:Buffer.alloc(0)}])
 await page.waitForFunction(()=>!document.querySelector('.temporary-workspace button[type=submit]').disabled)
 await page.getByRole('button',{name:/上传文件 \/ 链接/}).click()
 const popover=page.locator('.problem-upload-popover')
 await popover.waitFor()
 await popover.getByRole('button',{name:/从链接上传/}).click()
 await popover.locator('.problem-upload-guidance a').filter({hasText:'configured.example.org'}).waitFor()
 await popover.locator('textarea').fill('https://zip4.tempfilestorage.link/public/fixture/checker.cpp')
 assert.equal(await popover.locator('.problem-upload-guidance a').count(),2)
 assert.equal(await popover.locator('.problem-upload-guidance a').filter({hasText:'configured.example.org'}).getAttribute('href'),'https://configured.example.org/')
 assert.equal(await popover.locator('.problem-upload-guidance a').filter({hasText:'0x0.st'}).count(),0,'obsolete hardcoded provider defaults are absent')
 await popover.getByRole('button',{name:'提交',exact:true}).click()
 await linkReady
 await page.locator('.upload-queue progress').waitFor()
 await page.screenshot({path:'/home/cyril/.gemini/antigravity/brain/ac459888-8542-4278-8e1e-e3eb771cb6f5/captures/unified-upload-temporary-dark.png',fullPage:true,animations:'disabled'})
 releaseLink()

 await page.getByText('checker.cpp',{exact:true}).first().waitFor()
 assert.match(await page.locator('.comparison-label').innerText(),/特殊/)
 await page.locator('.file-name').filter({hasText:'1.in'}).click()
 assert.equal((await page.locator('.plain-preview').innerText()).length,1024)
 await page.getByText('仅预览前 1 KiB',{exact:true}).waitFor()
 const edited = 'int main(){}\n//' + 'x'.repeat(4096) + 'EDITOR-TAIL'
 await page.locator('.source-entry').click()
 await page.locator('.temporary-code-editor').fill(edited)
 const uploadCount=uploads.length
 await run.click()
 await page.waitForFunction(()=>!document.querySelector('.temporary-workspace button[type=submit]').disabled)
 assert.equal(posts.length,1)
 await page.locator('.source-entry').click()
 assert.equal(await page.locator('.temporary-code-editor').inputValue(),edited)
 assert.equal(await page.locator('.uploaded-file').count(),5)

 await run.click()
 await page.waitForURL(`**/submissions/${temporary.id}`)
 await page.getByRole('heading',{name:/临时提交/}).waitFor()
 assert.equal(posts.length,2)
 assert.equal(uploads.length,uploadCount,'submission retry reuses uploaded UUIDs')
 assert.equal(posts[1].metadata.files.length,5)
 assert.equal(posts[1].metadata.typeCode,'traditional')
 assert.equal(posts[1].metadata.source,edited)
 assert.equal(posts[1].metadata.sourceFileId,undefined)
 assert.equal(uploads[0].files.find(f=>f.name==='1.in').bytes.length,2048)
 assert.equal(uploads[1].files.find(f=>f.name==='empty.in').bytes.length,0)
 assert(posts[1].headers['idempotency-key'])
 assert.equal(posts[1].headers['idempotency-key'],posts[0].headers['idempotency-key'],'same payload retry keeps its idempotency key')
 assert.deepEqual(await page.evaluate(()=>window.__tokens),[],'disabled catalog does not execute CAPTCHA')
 const unexpectedFileReads = requests.filter(r => ((r.path.startsWith('/files/') || r.path.startsWith('/personal/files/')) && r.path !== '/personal/files/import/domains') || (r.path.startsWith('/problems/') && !r.path.startsWith('/problems/catalog/')))
 assert.equal(unexpectedFileReads.length,0,`temporary uploads stay batched without per-file or fake problem reads: ${JSON.stringify(unexpectedFileReads)}`)
 // Interactive format infers its interactor and accepts an input without an answer.
 await page.goto(`${base}/submissions/temporary/new`)
 await page.locator('.execution-options select').selectOption('interactive')
 await uploadDirect([{name:'main.cpp',mimeType:'text/plain',buffer:Buffer.from('int main(){}')},{name:'interactor.cpp',mimeType:'text/plain',buffer:Buffer.from('int main(){}')},{name:'1.in',mimeType:'text/plain',buffer:Buffer.alloc(0)}])
 await page.waitForFunction(()=>!document.querySelector('.temporary-workspace button[type=submit]').disabled)
 assert.match(await page.locator('.comparison-label').innerText(),/交互器判定/)
 await page.setViewportSize({width:390,height:844})
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
 await page.setViewportSize({width:1280,height:1000})
 await run.click()
 await page.waitForURL(`**/submissions/${temporary.id}`)
 assert.equal(posts.at(-1).metadata.typeCode,'interactive')
 await page.goto(`${base}/submissions/temporary/new`)
 await page.locator('.temporary-code-editor').fill('int main() { return 0; }')
 const editorToggle = page.getByRole('checkbox', { name: '加载编辑器', exact: true })
 await editorToggle.check()
 await page.locator('.file-preview .monaco-editor .view-lines').waitFor()
 await page.locator('.file-preview .monaco-editor .view-lines').click({ position: { x: 20, y: 8 } })
 await page.keyboard.press('Control+End')
 await page.keyboard.insertText('\n// edited in Monaco')
 await editorToggle.uncheck()
 await page.locator('.temporary-code-editor').waitFor()
 assert.equal(await page.locator('.temporary-code-editor').inputValue(), 'int main() { return 0; }\n// edited in Monaco')
 await uploadDirect([{name:'typed.in',mimeType:'text/plain',buffer:Buffer.from('1')},{name:'typed.out',mimeType:'text/plain',buffer:Buffer.from('2')}])
 await page.waitForFunction(()=>!document.querySelector('.temporary-workspace button[type=submit]').disabled)
 await run.click()
 await page.waitForURL(`**/submissions/${temporary.id}`)
 assert.equal(posts.at(-1).metadata.source,'int main() { return 0; }\n// edited in Monaco')
 assert.equal(posts.at(-1).metadata.sourceFileId,undefined)
 // The directories fetch only a page, never drain nextCursor or filter a local catalog.
 for(const [path,endpoint,label] of [['/users','/users','Server page user'],['/blogs','/blogs','Server page blog']]) {
  const before=requests.filter(r=>r.path===endpoint).length
  await page.goto(base+path);await page.getByText(label,{exact:false}).first().waitFor()
  assert.equal(requests.filter(r=>r.path===endpoint).length-before,1)
  await Promise.all([
   page.waitForResponse(response=>new URL(response.url()).pathname==='/api'+endpoint&&new URL(response.url()).searchParams.get('page')==='2'),
   page.getByRole('button',{name:'下一页',exact:true}).click(),
  ])
  await Promise.all([
   page.waitForResponse(response=>new URL(response.url()).searchParams.get('q')==='server-query'),
   page.locator('input[type=search]').fill('server-query'),
  ])
  const query=requests.filter(r=>r.path===endpoint).at(-1).params
  assert.equal(query.page,'1');assert.equal(query.q,'server-query');assert(query.pageSize)
  if(path==='/users') {
   const row=page.locator('.user-row')
   await row.filter({hasText:'Suspended user'}).getByText('Banned',{exact:true}).waitFor()
   assert.equal(await row.filter({hasText:'Server page user'}).getByText('Banned',{exact:true}).count(),0)
   const filters=page.locator('.user-filters'), search=filters.getByRole('searchbox')
   assert.equal(await filters.getByRole('button',{name:'重试',exact:true}).count(),0)
   const beforeSearch=requests.filter(r=>r.path===endpoint).length
   await search.fill('button-query')
   await Promise.all([page.waitForResponse(response=>new URL(response.url()).searchParams.get('q')==='button-query'),filters.getByRole('button',{name:'搜索',exact:true}).click()])
   await page.waitForTimeout(400)
   assert.equal(requests.filter(r=>r.path===endpoint).length-beforeSearch,1,'explicit search must cancel the pending debounced query')
   const inputBox=await search.boundingBox(), buttonBox=await filters.getByRole('button',{name:'搜索',exact:true}).boundingBox()
   assert(inputBox.height<=38&&Math.abs(inputBox.y-buttonBox.y)<1&&Math.abs(inputBox.x+inputBox.width-buttonBox.x)<1,'search controls must form one compact joined row')
   await page.screenshot({path:'/tmp/hsoj-users-desktop.png',fullPage:true})
   await page.getByRole('button',{name:'切换明暗主题',exact:true}).click()
   await page.waitForFunction(()=>document.documentElement.dataset.theme==='light')
   await page.locator('.app-shell').evaluate(element=>Promise.all(element.getAnimations().map(animation=>animation.finished)))
   await page.setViewportSize({width:390,height:844})
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'user directory overflows the mobile viewport')
   await page.screenshot({path:'/tmp/hsoj-users-mobile.png',fullPage:true})
  }
 }
 assert.deepEqual(errors,[])
 console.log('PASS ordered metrics, server pages/search, private file/link uploads, interactive format, UUID retry and exact bytes')
} finally {await browser.close()}
