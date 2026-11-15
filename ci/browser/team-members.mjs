// Isolated HTTP fixtures: no live team or account is modified.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const base = process.env.SMOKE_URL
assert(base)
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const actor = { id: id(1), role: 'user', displayName: 'Team owner', isActive: true, preferredLocale: 'zh-CN' }
const team = { id: id(10), name: 'Directory fixture', kind: 'team', ownerId: actor.id, isPublic: true, joinType: 'invite' }
let members = [{ userId: actor.id, displayName: actor.displayName, role: 'owner', isActive: true, defaultPermissions: [] }, ...Array.from({length: 54}, (_,i) => ({ userId: id(i+20), displayName: `Member ${String(i).padStart(2,'0')}`, role: i===0?'admin':'member', isActive: i!==1, defaultPermissions: i===0 ? ['problem.create', 'team.join'] : [] }))]
const reads = [], writes = [], errors = []
const token=`header.${Buffer.from(JSON.stringify({sub:actor.id,exp:1999999999})).toString('base64url')}.signature`
const browser=await chromium.launch({headless:true})
try {
 const context=await browser.newContext({viewport:{width:1440,height:1000}})
 await context.addInitScript(token=>{localStorage.setItem('oj.accessToken',token);localStorage.setItem('oj.locale','zh-CN');localStorage.setItem('oj.theme','dark')},token)
 await context.route(/\/api\//,async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname.slice(4),method=request.method()
  if(!url.pathname.startsWith('/api/'))return route.continue()
  let data={items:[]}
  if(path==='/auth/me')data=actor
  else if(path==='/security/recaptcha-policy')data={deploymentEnabled:false,groups:[],revision:{revisionNo:1,enabled:{}},catalog:[]}
  else if(path==='/domains/0')data={id:'0',kind:'global',name:'HsOJ'}
  else if(path==='/domains/0/me')data={domainId:'0',isMember:true,role:'member',allowPermissions:[],denyPermissions:[]}
  else if(path===`/domains/${team.id}`)data=team
  else if(path===`/domains/${team.id}/me`)data={domainId:team.id,isMember:true,role:'owner',allowPermissions:[],denyPermissions:[]}
  else if(path==='/users')data={items:[{id:id(90),displayName:'New teammate',isActive:true}],total:1,page:1,pageSize:20}
  else if(path===`/teams/${team.id}/join-requests`)data={items:[],total:2,page:1,pageSize:30}
  else if(path===`/teams/${team.id}/blacklist`)data={items:[]}
  else if(path===`/teams/${team.id}/members`&&method==='GET'){
   const q=url.searchParams.get('q')||'',role=url.searchParams.get('role'),page=Number(url.searchParams.get('page')||1),size=Number(url.searchParams.get('pageSize')||50)
   reads.push({q,role,page,size})
   const filtered=members.filter(item=>(!q||`${item.displayName} ${item.userId}`.toLowerCase().includes(q.toLowerCase()))&&(!role||item.role===role)).sort((a,b)=>a.displayName.localeCompare(b.displayName))
   data={items:filtered.slice((page-1)*size,page*size),total:filtered.length,page,pageSize:size}
  }else if(path===`/teams/${team.id}/members`&&method==='POST'){
   const body=request.postDataJSON();assert(body.reason.trim());assert.notEqual(body.userId,actor.id);writes.push(body)
   const old=members.find(item=>item.userId===body.userId)
   if(old)old.role=body.role;else members.push({userId:body.userId,displayName:'New teammate',role:body.role,isActive:true})
   data={userId:body.userId,role:body.role}
  }
  await route.fulfill({contentType:'application/json',body:JSON.stringify({data})})
 })
 const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message))
 await page.goto(`${base}/team/${team.id}/members`)
 const panel=page.locator('.user-permission-management'), row=name=>panel.getByRole('row').filter({hasText:name}).last()
 await row('Member 00').waitFor().catch(async error=>{console.error({url:page.url(),errors,reads,body:(await page.locator('body').innerText()).slice(0,5000)});throw error})
 assert.equal(await panel.locator('.permission-user-cell').count(),50)
 assert(await row('Member 01').getByText('已封禁',{exact:true}).isVisible())
 assert.equal(await page.locator('.management-tabs button').count(),3)
 await panel.getByRole('button',{name:'下一页',exact:true}).click()
 await row('Team owner').waitFor()
 assert(await row('Team owner').getByRole('button',{name:'调整权限',exact:true}).isDisabled())
 const search=panel.getByRole('searchbox')
 await search.fill('Member 00');await row('Member 00').waitFor()
 assert.equal(await panel.locator('.permission-user-cell').count(),1)
 assert.equal(reads.at(-1).q,'Member 00');assert.equal(reads.at(-1).page,1)
 await row('Member 00').locator('.n-base-selection').click()
 const changed=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname.endsWith('/members'))
 await page.locator('.n-base-select-option').filter({hasText:/^普通成员$/}).click();await changed
 assert.equal(writes.at(-1).role,'member')
 await page.getByRole('button',{name:'+ 添加成员',exact:true}).click()
 const dialog=page.getByRole('dialog').filter({hasText:'添加成员'})
 await dialog.locator('.n-select').first().locator('.n-base-selection').click();await page.locator('.n-base-select-option').filter({hasText:/^New teammate$/}).click()
 const addReason=dialog.locator('.reason-panel')
 await dialog.getByRole('button',{name:'确定',exact:true}).click()
 await addReason.waitFor()
 await addReason.locator('input[aria-label="操作原因"]').fill('Invite fixture member')
 await addReason.locator('input[aria-label="操作原因"]').press('Enter');await dialog.waitFor({state:'hidden'})
 assert.equal(writes.at(-1).userId,id(90))
 await search.fill('New teammate');await row('New teammate').waitFor()
 await page.screenshot({path:'/tmp/hsoj-team-members-desktop.png',fullPage:true,animations:'disabled'})
 await page.setViewportSize({width:390,height:844})
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'team management overflowed the page')
 await page.screenshot({path:'/tmp/hsoj-team-members-mobile.png',fullPage:true,animations:'disabled'})
 assert.deepEqual(errors,[])
 console.log('PASS team management: shared admin table, server search/paging, suspended badge, rank controls, role changes, searchable member modal and mobile layout')
} finally {await browser.close()}
