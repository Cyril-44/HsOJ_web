// Local fixtures only: navigation, CSP history, compilation views and request silence.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = new Date().toISOString()
const user = { id: id(1), email: 'history@example.test', displayName: 'Contestant', role: 'user', isActive: true, preferredLocale: 'zh-CN' }
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url'), 'fixture'].join('.')
const contest = { id: id(2), domainId: '00000000-0000-0000-0000-000000000000', name: 'CSP fixture', format: 'csp', scoreBasis: 'last', scoreboardVisibility: 'hidden', startsAt: new Date(Date.now()-3600000).toISOString(), endsAt: new Date(Date.now()+3600000).toISOString(), createdBy: id(3), createdAt: now, problems: [{label:'A',problemSlug:'csp-history',points:100}], permissions:{manage:false,readProblems:true,submit:true,registered:true,scoreboard:false} }
const old = { id:id(5),revisionNo:1,trigger:'submit',status:'failed',compilationStatus:'failed',compilationFinishedAt:now,createdAt:now,resultVisibility:'compile_only',compileOutput:{fileId:id(30),preview:'\u001b[31mold compiler diagnostic\u001b[0m',truncated:false} }
const current = { id:id(6),revisionNo:2,trigger:'rejudge',status:'done',compilationStatus:'succeeded',compilationFinishedAt:now,createdAt:now,resultVisibility:'compile_only' }
const view = (number=4, revision=current) => ({id:id(number),contestId:contest.id,userId:user.id,problemSlug:'csp-history',language:'cpp/17',createdAt:now,updatedAt:now,sourceAvailable:true,source:'int main() { return 0; }',caseFilesAvailable:false,canRejudge:false,resultVisibility:'compile_only',currentRevisionId:revision.id,currentRevision:revision,revisions:[old,revision]})
let first=view(), second=view(7)
const aggregate = {
 ...view(8, {...current, cases:[{caseNo:1,status:'accepted',verdict:'accepted',timeMs:1,memoryKb:1}]}),
 resultVisibility:'aggregate',
 caseFilesAvailable:true,
}
const reads=[], errors=[]
const browser=await chromium.launch({headless:true})
try {
 const context=await browser.newContext({viewport:{width:1380,height:1000}})
 await context.addInitScript(token=>{
  localStorage.setItem('oj.accessToken',token);localStorage.setItem('oj.locale','zh-CN');localStorage.setItem('oj.theme','dark')
  const original=window.fetch.bind(window)
  window.__cspConnections=0;window.__cspClosed=0
  window.fetch=async (...args)=>{
   if(!String(args[0]).endsWith('/events'))return original(...args)
   window.__cspConnections++
   let streamController
   const body=new ReadableStream({start(controller){streamController=controller;window.__cspPush=value=>controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(value)}\n\n`))}})
   args[1]?.signal?.addEventListener('abort',()=>{window.__cspClosed++;streamController.close()},{once:true})
   return new Response(body,{status:200,headers:{'Content-Type':'text/event-stream'}})
  }
 },token)
 await context.route('**/api/**',async route=>{
  const req=route.request(),pathname=new URL(req.url()).pathname
  if(!pathname.startsWith('/api/'))return route.continue()
  const path=pathname.replace(/^\/api/,'')
  assert.equal(req.method(),'GET','browser checks never mutate business state')
  reads.push(path)
  let data={items:[]}
  if(path==='/auth/me')data=user
  else if(path==='/security/recaptcha-policy')data={revision:{revisionNo:1,enabled:{}},catalog:[],groups:[],deploymentEnabled:false}
  else if(path==='/domains/0')data={id:'0',kind:'root',name:'HsOJ'}
  else if(path==='/domains/0/me')data={domainId:'0',userId:user.id,isMember:false,role:'guest',allowPermissions:[],denyPermissions:[],globalAllowPermissions:[],globalDenyPermissions:[]}
  else if(path===`/contests/${contest.id}`)data=contest
  else if(path===`/contests/${contest.id}/submissions`||path==='/submissions')data={items:[first,second,aggregate],total:3,page:1,pageSize:50}
  else if(path===`/submissions/${first.id}`)data=first
  else if(path===`/submissions/${second.id}`)data=second
  else if(path===`/submissions/${aggregate.id}`)data=aggregate
  else if(path.endsWith('/result'))throw new Error('Submission details must not poll results')
  else if(path==='/problem-banks')data={items:[{id:id(40),slug:'main',displayName:'Main',isPrimary:true,isEnabled:true,kind:'local'}]}
  else if(path==='/problems')data={items:[],total:0,page:1,pageSize:20}
  else if(path===`/contests/${contest.id}/problems/A`)data={problem:{slug:'csp-history',languages:[{language:'cpp',version:'17'}]}}
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data})})
 })
 const page=await context.newPage();page.setDefaultTimeout(10000)
 page.on('pageerror',e=>errors.push(e.message))
 await page.clock.install()
 const idle=async()=>{const start=reads.length;await page.clock.fastForward(16000);await page.waitForTimeout(100);assert.equal(reads.length,start,'idle pages must not refetch lists or details')}
 await page.goto(`${base}/contests/${contest.id}?tab=submissions`)
 await page.locator('.contest-submissions .result-cell').first().waitFor().catch(async e=>{console.error({url:page.url(),reads,errors,body:(await page.locator('body').innerText()).slice(0,2200)});throw e})
 await idle()
 await page.locator('.contest-submissions .result-cell').first().click()
 const compilation=page.locator('.compile-output')
 await compilation.getByText('编译完成',{exact:true}).waitFor()
 assert.equal(await page.locator('.contest-result-notice,.submission-summary,.case-row,.judge-progress').count(),0)
 assert.equal(await page.evaluate(()=>window.__cspConnections),0,'finished CSP records open no event stream')
 await idle()
 await page.locator('.submission-tabs button').nth(2).click()
 const history=page.locator('button.revision-row')
 assert.equal(await history.count(),2)
 await history.first().click()
 await compilation.getByText('编译失败',{exact:true}).waitFor()
 await compilation.getByText('old compiler diagnostic',{exact:true}).waitFor()
 assert.equal(await page.locator('.case-row,.submission-summary').count(),0)
 await page.locator('.submission-tabs button').nth(1).click()
 await page.locator('.source-code').getByText('int main() { return 0; }',{exact:true}).waitFor()
 assert.equal(await compilation.count(),0,'compilation has its own tab')
 const returnedToContest=page.waitForURL(url=>url.pathname===`/contests/${contest.id}`&&url.searchParams.get('tab')==='submissions'&&url.searchParams.get('page')==='1')
 await page.locator('.back-link').click()
 await returnedToContest
 await page.locator('.contest-submissions .result-cell').first().waitFor()
 assert.equal(await page.getByRole('tab',{name:'提交记录',exact:true}).getAttribute('aria-selected'),'true')
 // Direct entry has no in-app predecessor, so use this contest's records.
 const direct=await context.newPage();direct.on('pageerror',e=>errors.push(e.message))
 await direct.goto(`${base}/submissions/${first.id}`)
 await direct.locator('.compile-output').waitFor()
 const directReturn=direct.waitForURL(url=>url.pathname===`/contests/${contest.id}`&&url.searchParams.get('tab')==='submissions'&&url.searchParams.get('page')==='1')
 await direct.locator('.back-link').click()
 await directReturn
 await direct.close()
 // Active compilation has one event connection, which closes at compilation.
 second=view(7,{...current,status:'running',compilationStatus:'compiling',compilationFinishedAt:undefined})
 await page.locator('.contest-submissions .result-cell').nth(1).click()
 await compilation.getByText('正在编译',{exact:true}).waitFor()
 await page.waitForFunction(()=>window.__cspConnections===1)
 await page.evaluate(value=>window.__cspPush(value),view(7))
 await compilation.getByText('编译完成',{exact:true}).waitFor()
 await page.waitForFunction(()=>window.__cspClosed===1)
 await idle()
 assert.equal(await page.evaluate(()=>window.__cspConnections),1,'compilation completion must not reconnect')
 const aggregatePage=await context.newPage()
 await aggregatePage.goto(`${base}/submissions/${aggregate.id}`)
 await aggregatePage.locator('.submission-tabs button').first().click()
 await aggregatePage.getByText('本场比赛的提交不显示单个测试点结果。',{exact:true}).waitFor()
 assert.equal(await aggregatePage.locator('.case-row').count(),0,'aggregate results hide individual cases even when fixtures contain case data')
 await aggregatePage.close()
 // Ordinary record lists and the problem directory also stay idle.
 for(const path of ['/submissions','/problems']){
  await page.goto(`${base}${path}`)
  await page.locator('h1').waitFor()
  if(path==='/submissions')await page.locator('.submission-row').first().waitFor()
  else await page.waitForLoadState('networkidle')
  await idle()
 }
 assert.deepEqual(errors,[])
 console.log('CSP history: prior-page back, safe direct-entry fallback, clickable revisions and source, compilation panel, no idle polling or finished streams, active compilation stream closes immediately; static record lists and problem directory passed')
 await context.close()
} finally {await browser.close()}
