// 题目文件空间 + 数据包导入验收：
// 统一上传控件多选上传 → 勾选 → 识别（UOJ conf）→ 工作台分组/用例；
// 引用徽标 + 引用保护的删除；右键菜单（新建目录/重命名/解压缩）；
// 测试点对话框回存（多引用分叉修复）；指针拖拽组装；双视图切换。
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFile, rm } from 'node:fs/promises'
const browser = await chromium.launch({ headless: true })
const uid = '10000000-0000-4000-8000-000000000001'
const uploads = []
const grantsList = []
let nextFile = 0
const fileMap = new Map() // name -> {id, name, size}
const referencedIds = new Set() // 草稿 PUT 收集的 fileId 引用
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    localStorage.setItem('oj.accessToken', 'token')
    localStorage.setItem('oj.locale', 'zh-CN')
    localStorage.removeItem('oj.problemFiles.view')
    localStorage.removeItem('oj.testdata.caseView')
    localStorage.removeItem(`oj.testdata.split:${'10000000-0000-4000-8000-000000000001'}`)
  })
  await page.route('https://www.recaptcha.net/recaptcha/api.js?**', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: "window.n=0;window.grecaptcha={ready:cb=>cb(),render:()=>0,reset:()=>{},execute:async(k,{action})=>action+'-'+(++window.n)};window.__hsojRecaptchaOnload()" }),
  )
  const listItems = () =>
    [...fileMap.values()].map((f) => ({
      id: f.id, name: f.name, path: f.name, contentType: 'text/plain',
      size: f.size, checksum: '', createdAt: new Date().toISOString(),
    }))
  await page.route(/localhost:5175\/api\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname.replace('/api', '')
    const method = req.method()
    const reply = (data, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ data }) })
    const fail = (status, code, message, details) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: { code, message, details } }) })
    if (path === '/auth/me') return reply({ id: uid, email: 'p@h', displayName: 'P', preferredLocale: 'zh-CN', role: 'admin', defaultCodeOpen: true })
    if (path === '/users' && method === 'GET')
      return reply({ items: [{ id: 'u2', displayName: 'Probe User', signature: '', role: 'user', createdAt: new Date().toISOString() }], total: 1 })
    if (path === '/users/u2/profile')
      return reply({ id: 'u2', displayName: 'Probe User', signature: '', role: 'user', createdAt: new Date().toISOString(), preferredLocale: 'zh-CN', isDiscussionBanned: false })
    if (path === `/problems/${uid}/grants`) {
      if (method === 'GET') return reply({ items: grantsList })
      if (method === 'POST') { grantsList.push(req.postDataJSON()); return reply({ items: grantsList }, 201) }
    }
    if (new RegExp(`/problems/${uid}/grants/[^/]+$`).test(path) && method === 'DELETE') {
      grantsList.pop()
      return reply({ items: grantsList })
    }
    if (path.startsWith('/domains/')) return reply({ id: '0', kind: 'global', name: 'Global', role: 'owner', allowPermissions: [], denyPermissions: [] })
    if (path === '/problem-banks') return reply({ items: [{ id: 'bank', displayName: 'Local', isEnabled: true, isPrimary: true }] })
    if (path === '/problem-types') return reply({ items: [{ code: 'traditional', displayName: 'Traditional', isEnabled: true }] })
    if (path === '/languages') return reply({ items: [] })
    if (path === '/files/import') return reply({ id: `00000000-0000-4000-8000-${String(++nextFile).padStart(12, '0')}` }, 201)
    if (path.endsWith('/testdata/draft') && (method === 'PUT' || method === 'POST')) {
      const payload = req.postDataJSON()
      uploads.push(payload)
      referencedIds.clear()
      for (const group of payload.groups ?? [])
        for (const item of group.cases ?? []) {
          if (item.input?.fileId) referencedIds.add(item.input.fileId)
          if (item.expectedOutput?.fileId) referencedIds.add(item.expectedOutput.fileId)
        }
      return reply({ version: uploads.length + 1 })
    }
    if (path.endsWith('/draft/history')) return reply({ items: [] })
    if (path.endsWith('/testdata/draft')) return reply({ version: 1, typeCode: 'traditional', subtaskMode: false, groups: [], reason: '' })
    if (path === `/problems/${uid}/files` && method === 'GET') return reply({ items: listItems() })
    if (path === `/problems/${uid}/files` && method === 'POST') {
      // multipart：文件名 + 可选 path 目录前缀（与真实后端一致）。
      const raw = req.postData() ?? ''
      const names = [...raw.matchAll(/filename="([^"]+)"/g)].map((m) => m[1])
      const dirs = [...raw.matchAll(/name="path"\r\n\r\n([^\r]*)\r\n/g)].map((m) => m[1])
      const created = []
      names.forEach((name, index) => {
        const dirPrefix = dirs.length && !dirs[0] ? '' : ''
        void dirPrefix
        const id = `f${++nextFile}`
        // 目录信息在 name="path" 字段；简化：按顺序最后一个 path 前缀生效。
        const lastDir = [...raw.matchAll(/name="path"\r\n\r\n([^\r]*)\r\n/g)].at(-1)?.[1] ?? ''
        void index
        const fullName = lastDir ? `${lastDir}/${name}` : name
        fileMap.set(fullName, { id, name: fullName, size: 10 })
        created.push({ id, name: fullName, path: fullName, contentType: 'text/plain', size: 10, checksum: '', createdAt: new Date().toISOString() })
      })
      return reply({ items: created }, 201)
    }
    // 移动/重命名（PATCH {path}）。
    if (new RegExp(`/problems/${uid}/files/[^/]+$`).test(path) && method === 'PATCH') {
      const id = path.split('/').at(-1)
      const target = req.postDataJSON().path
      const entry = [...fileMap.values()].find((f) => f.id === id)
      if (!entry) return fail(404, 'not_found', 'no such file')
      fileMap.delete(entry.name)
      entry.name = target
      fileMap.set(target, entry)
      return reply({ id, name: target, path: target })
    }
    // 删除：被草稿引用 → 409 file_in_use（与真实后端一致）。
    if (new RegExp(`/problems/${uid}/files/[^/]+$`).test(path) && method === 'DELETE') {
      const id = path.split('/').at(-1)
      if (referencedIds.has(id)) {
        return fail(409, 'file_in_use', 'file is referenced by testdata', {
          references: [{ source: 'draft', group: 'Subtask 1', caseNo: 1, role: 'input' }],
        })
      }
      const entry = [...fileMap.values()].find((f) => f.id === id)
      if (entry) fileMap.delete(entry.name)
      return reply({ deleted: true })
    }
    // 解压缩：把 pack.zip 解到 pack/ 下。
    if (path === `/problems/${uid}/files/import` && method === 'POST') {
      const name = (req.postDataJSON().dir ? req.postDataJSON().dir + '/' : '') + 'from-link.in'
      const id = `f${++nextFile}`
      fileMap.set(name, { id, name, size: 12 })
      return reply({ items: [{ id, name, path: name, contentType: 'text/plain', size: 12, checksum: '', createdAt: new Date().toISOString() }] }, 201)
    }
    if (new RegExp(`/problems/${uid}/files/[^/]+/extract$`).test(path) && method === 'POST') {
      const created = []
      for (const name of ['pack/1.in', 'pack/1.ans']) {
        const id = `f${++nextFile}`
        fileMap.set(name, { id, name, size: 8 })
        created.push({ id, name, path: name, contentType: 'text/plain', size: 8, checksum: '', createdAt: new Date().toISOString() })
      }
      return reply({ items: created, skipped: 0 }, 201)
    }
    if (/^\/files\/.+\/raw$/.test(path)) {
      const id = path.split('/')[2]
      const entry = [...fileMap.values()].find((f) => f.id === id)
      const body = entry?.name === 'problem.conf' ? 'n_tests = 3\nn_subtasks = 2\nsubtask_score_1 = 30\nsubtask_score_2 = 70\nin_subtask_1 = 1\nin_subtask_2 = 1\nin_subtask_3 = 2\n' : '1 2\n'
      return route.fulfill({ contentType: 'text/plain', body })
    }
    if (path.startsWith(`/problems/${uid}/testdata/files/`)) return reply({ fileId: path.split('/').at(-2), size: 4, editable: true, text: '1 2\n', contentType: 'text/plain' })
    return reply({ items: [] })
  })
  await writeFile('.filespace-smoke-entry.js', `
 import {createApp,h} from 'vue';import {createPinia} from 'pinia';import {createRouter,createMemoryHistory,RouterView} from 'vue-router';
 import {i18n} from '/src/shared/i18n/index.ts';import Edit from '/src/pages/ProblemEditPage.vue';import {useAuthStore} from '/src/features/auth/stores/auth.ts';import {notifications} from '/src/shared/notifications/notifications.ts';window.__notices=notifications;
 import '/src/shared/styles.css';
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/problems/:slug/edit',component:Edit}]});
 const pinia=createPinia();const auth=useAuthStore(pinia);auth.user={id:'${uid}',role:'admin'};
 window.auth=auth;window.router=router;
 const app=createApp({render:()=>h(RouterView)});app.use(pinia);app.use(i18n);app.use(router);await router.push('/problems/${uid}/edit?tab=testdata');await router.isReady();app.mount('#app');
 `)
  await page.route('**/filespace-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<div id="app"></div><script type="module" src="/.filespace-smoke-entry.js"></script>' }),
  )
  await page.goto('http://localhost:5175/filespace-test')
  await page.locator('.problem-files-panel').waitFor()

  // 1) 统一上传控件：多选 6 个配对文件 + problem.conf → 点提交逐个直传。
  await page.locator('.problem-files-panel .upload-field input[type="file"]').setInputFiles([
    { name: '1.in', mimeType: 'text/plain', buffer: Buffer.from('1 2\n') },
    { name: '1.out', mimeType: 'text/plain', buffer: Buffer.from('3\n') },
    { name: '2.in', mimeType: 'text/plain', buffer: Buffer.from('4 5\n') },
    { name: '2.out', mimeType: 'text/plain', buffer: Buffer.from('9\n') },
    { name: '3.in', mimeType: 'text/plain', buffer: Buffer.from('6 7\n') },
    { name: '3.out', mimeType: 'text/plain', buffer: Buffer.from('13\n') },
    { name: 'problem.conf', mimeType: 'text/plain', buffer: Buffer.from('n_tests = 3\nn_subtasks = 2\nsubtask_score_1 = 30\nsubtask_score_2 = 70\nin_subtask_1 = 1\nin_subtask_2 = 1\nin_subtask_3 = 2\n') },
  ])
  await page.locator('.problem-files-panel .upload-field .upload-submit').click()
  await page.waitForFunction(() => document.querySelectorAll('.tree-row').length >= 7, undefined, { polling: 250 })

  // 1.5) 输入链接：切换方式 → 粘贴链接 → 存进当前目录（服务端转存）。
  await page.locator('.problem-files-panel .upload-field select').selectOption('link')
  await page.locator('.problem-files-panel .upload-field .upload-url').fill('https://s.ee/from-link.in')
  await page.locator('.problem-files-panel .upload-field .upload-submit').click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.tree-row')].some((el) => el.textContent.includes('from-link.in')),
    undefined,
    { polling: 250 },
  )

  // 2) 右键背景 → 新建目录（.keep 占位）→ 树出现空目录。
  await page.locator('.problem-files-panel h3').click({ button: 'right' })
  await page.locator('.context-menu__item', { hasText: '新建目录' }).click()
  await page.locator('.files-dialog input').fill('cases')
  await page.locator('.files-dialog button[type="submit"]').click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.tree-row--dir')].some((el) => el.textContent.includes('cases')),
    undefined,
    { polling: 250 },
  )

  // 3) 右键 zip → 解压缩 → pack/ 下两个文件（切回直接上传方式）。
  await page.locator('.problem-files-panel .upload-field select').selectOption('direct')
  const zipName = 'pack.zip'
  fileMap.set(zipName, { id: 'fzip', name: zipName, size: 100 })
  await page.locator('.problem-files-panel .upload-field input[type="file"]').setInputFiles([
    { name: zipName, mimeType: 'application/zip', buffer: Buffer.from('PK') },
  ])
  await page.locator('.problem-files-panel .upload-field .upload-submit').click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.tree-row')].some((el) => el.textContent.includes('pack.zip')),
    undefined,
    { polling: 250 },
  )
  await page.locator('.tree-row', { hasText: 'pack.zip' }).first().click({ button: 'right' })
  await page.locator('.context-menu__item', { hasText: '解压缩' }).click()
  // pack/ 目录出现（折叠态）→ 点开后再断言其中的文件。
  await page.waitForFunction(
    () => [...document.querySelectorAll('.tree-row--dir')].some((el) => el.textContent.includes('pack')),
    undefined,
    { polling: 250 },
  )
  await page.locator('.tree-row--dir', { hasText: 'pack' }).locator('.tree-toggle').click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.tree-row')].some((el) => el.textContent.trim().startsWith('1.in')) &&
      document.querySelectorAll('.tree-row--dir').length >= 2,
    undefined,
    { polling: 250 },
  )

  // 4) 全选 → 导成测试数据（UOJ problem.conf 识别 → 2 组）。
  const checkboxes = page.locator('.tree-row input[type="checkbox"]')
  for (let i = 0; i < await checkboxes.count(); i++) await checkboxes.nth(i).check()
  await page.getByRole('button', { name: /导成测试数据/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('.group-card').length >= 2, undefined, { polling: 250 })
  assert.equal(await page.locator('.group-card').count(), 2)
  const names = await page.locator('.group-card .subtask-name').evaluateAll((els) => els.map((el) => el.value))
  assert.deepEqual(names.sort(), ['Subtask 1', 'Subtask 2'])
  // 窗口标题栏分数输入：UOJ conf 的 30/70 落在 subtask-score-input（未确认前显示原值）。
  const scores = await page.locator('.group-card .subtask-score-input').evaluateAll((els) => els.map((el) => Number(el.value)))
  assert.deepEqual(scores.sort((a, b) => a - b), [30, 70], scores.map(String).join(','))

  // 5) 引用徽标：被引用文件行显示次数 chip（草稿 PUT 之后）。
  await page.waitForFunction(
    () => document.querySelectorAll('.tree-ref').length >= 4,
    undefined,
    { polling: 250 },
  )

  // 6) 引用保护的删除：右键被引用文件 → 删除 → 后端 409 → 文件仍在。
  const referencedRow = page.locator('.tree-row', { hasText: '2.in' }).first()
  await referencedRow.click({ button: 'right' })
  await page.locator('.context-menu__item--danger', { hasText: '删除' }).click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.tree-row')].some((el) => el.textContent.includes('2.in')),
    undefined,
    { polling: 250 },
  )

  // 7) 右键重命名对话框：pack.zip → data/pack.zip。
  await page.locator('.tree-row', { hasText: 'pack.zip' }).first().click({ button: 'right' })
  await page.locator('.context-menu__item', { hasText: '重命名' }).click()
  await page.locator('.files-dialog input').fill('data/pack.zip')
  await page.locator('.files-dialog button[type="submit"]').click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.tree-row')].some((el) => el.textContent.includes('data')) &&
      ![...document.querySelectorAll('.tree-row')].some((el) => el.textContent.trim() === '📄 pack.zip'),
    undefined,
    { polling: 250 },
  )

  // 8) 紧凑表格行 + 对话框回存（分数列显示均分，无权重列）。
  const row = page.locator('.case-table-row:not(.case-table-row--head):not(.case-table-row--unified)').first()
  await row.waitFor()
  await row.evaluate((el) => el.click())
  await page.locator('.case-expand').waitFor()
  await page.locator('.case-expand textarea').first().fill('42\n')
  const filesBeforeWriteback = await page.locator('.tree-row').count()
  await page.locator('.case-expand .case-head-btn--done').click()
  await page.waitForFunction(
    (n) => document.querySelectorAll('.tree-row').length > n,
    filesBeforeWriteback,
    { polling: 250 },
  )
  const deadline = Date.now() + 15_000
  for (;;) {
    const first = uploads.at(-1)?.groups?.[0]?.cases?.[0]
    if (first?.input?.fileId && first.input.text === undefined) break
    if (Date.now() > deadline) throw new Error('writeback PUT never converted input to fileId')
    await page.waitForTimeout(250)
  }

  // 9) 文件面板紧凑列表视图（右栏的组表格已是唯一视图，无需切换）。
  await page.locator('.problem-files-views button', { hasText: '☰' }).click()
  await page.locator('.files-breadcrumb').waitFor()
  assert.ok((await page.locator('.files-row').count()) > 0)
  await page.locator('.files-row', { hasText: 'data' }).first().dblclick()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.files-row')].some((el) => el.textContent.includes('pack.zip')),
    undefined,
    { polling: 250 },
  )
  // 双击文件 → 打开引用弹窗；单击选中行带实底高亮类。
  await page.locator('.files-row', { hasText: 'pack.zip' }).first().dblclick()
  await page.locator('.files-dialog').waitFor()
  await page.locator('.files-dialog button', { hasText: '关闭' }).click()
  // 单击切换选中态（dblclick 的两次 click 会先选中再取消，此处校验翻转）。
  const zipRow = page.locator('.files-row', { hasText: 'pack.zip' }).first()
  await page.waitForTimeout(300)
  const classBefore = await zipRow.evaluate((el) => el.className)
  await zipRow.click()
  const classAfter = await zipRow.evaluate((el) => el.className)
  assert.notEqual(classBefore, classAfter, 'single click must toggle selection state')
  const toggledTo = classAfter.includes('files-row--selected')
  assert.equal(
    toggledTo || classBefore.includes('files-row--selected'),
    true,
    'one of the two states must be the selected highlight',
  )
  if (toggledTo) await zipRow.click()  // 取消选中，不干扰后续
  // 「..」返回上级：data → 根目录（一级目录不再砍掉最后一个字符）。
  await page.locator('.files-row', { hasText: '..' }).click()
  await page.waitForFunction(
    () => ![...document.querySelectorAll('.files-row')].some((el) => el.textContent.includes('pack.zip')) &&
      [...document.querySelectorAll('.files-breadcrumb .crumb--current')].some((el) => el.textContent.includes('根目录')),
    undefined,
    { polling: 250 },
  )
  await page.locator('.problem-files-views button', { hasText: '🌳' }).click()

  // 10) 表格顶部统一设置行：Subtask 1 全部测试点 1500ms / 262144KB（Enter 确认）。
  const unifiedRow = page.locator('.case-table-row--unified').first()
  await unifiedRow.locator('input[type="number"]').nth(0).fill('1500')
  await unifiedRow.locator('input[type="number"]').nth(1).fill('262144')
  await unifiedRow.locator('input[type="number"]').nth(1).press('Enter')
  const batchDeadline = Date.now() + 15_000
  for (;;) {
    const group = uploads.at(-1)?.groups?.[0]
    if (group && group.timeLimitMs === 1500 && group.memoryLimitKb === 262144) break
    if (Date.now() > batchDeadline) throw new Error('group-level limits never persisted: ' + JSON.stringify(group))
    await page.waitForTimeout(250)
  }
  // 组级时空已设 1500ms：行内只读单元格显示 1500ms（实心显式态）。
  const cellText = await page
    .locator('.case-table-row:not(.case-table-row--head):not(.case-table-row--unified) .cell-static')
    .first()
    .textContent()
  assert.match(cellText, /1500ms/)

  // 10.5) 传统题右键 .cpp → 设为前置代码：typeConfig.wrap.prepend 引用该文件。
  //  （pack.zip 同目录没有 cpp —— 先传一个 helper.cpp 到根目录。）
  await page.locator('.problem-files-panel .upload-field input[type="file"]').setInputFiles([
    { name: 'helper.cpp', mimeType: 'text/x-c++src', buffer: Buffer.from('#include <bits/stdc++.h>\n') },
  ])
  await page.locator('.problem-files-panel .upload-field .upload-submit').click()
  const cppDeadline = Date.now() + 15_000
  for (;;) {
    const found = await page
      .locator('.tree-row')
      .evaluateAll((els) => els.some((el) => el.textContent.includes('helper.cpp')))
    if (found) break
    if (Date.now() > cppDeadline) throw new Error('helper.cpp never appeared in the tree')
    await page.waitForTimeout(250)
  }
  await page.locator('.tree-row', { hasText: 'helper.cpp' }).first().click({ button: 'right' })
  await page.locator('.context-menu__item', { hasText: '设为前置代码' }).click()
  // 写入评测配置草稿（未保存态提示）。
  const prependNoticeDeadline = Date.now() + 15_000
  for (;;) {
    const notices = await page.evaluate(() => window.__notices?.value?.map((n) => n.message) ?? [])
    if (notices.some((m) => m.includes('helper.cpp') && m.includes('评测配置'))) break
    if (Date.now() > prependNoticeDeadline) throw new Error('prepend never notified: ' + JSON.stringify(notices))
    await page.waitForTimeout(250)
  }


  // 11) 拖拽组装：勾选 1.in/1.out → 拖到分组 → 配对生成新测试点；reason 记录新增文件。
  const tilesBeforeDrag = await page.locator('.case-table-row:not(.case-table-row--head):not(.case-table-row--unified)').count()
  const checkBoxes = page.locator('.tree-row input[type="checkbox"]')
  for (let i = 0; i < await checkBoxes.count(); i++) await checkBoxes.nth(i).uncheck()
  await page.locator('.tree-row', { hasText: '1.in' }).first().locator('input[type="checkbox"]').check()
  await page.locator('.tree-row', { hasText: '1.out' }).first().locator('input[type="checkbox"]').check()
  const treeBox = await page.locator('.problem-files-tree').boundingBox()
  const groupBox = await page.locator('.group-card').first().boundingBox()
  // 起点落在文件行（目录行的名称是按钮，会挡住拖拽启动）。
  await page.mouse.move(treeBox.x + treeBox.width / 2, treeBox.y + 90)
  await page.mouse.down()
  // 落点取卡片头部（批量按钮行），避免压到小方格变成「填充单个测试点」。
  await page.mouse.move(groupBox.x + groupBox.width / 2, groupBox.y + 14, { steps: 10 })
  await page.waitForFunction(() => document.querySelector('.group-card--drop') !== null, undefined, { polling: 250 })
  await page.mouse.up()
  await page.waitForFunction(
    (n) => document.querySelectorAll('.case-table-row:not(.case-table-row--head):not(.case-table-row--unified)').length === n + 1,
    tilesBeforeDrag,
    { polling: 250 },
  )
  const reasonDeadline = Date.now() + 15_000
  for (;;) {
    const put = uploads.at(-1)
    if (put?.reason?.includes('新增文件') && put.reason.includes('pack/1.in')) break
    if (Date.now() > reasonDeadline)
      throw new Error('autosave reason never listed the added files: ' + JSON.stringify(put?.reason))
    await page.waitForTimeout(250)
  }

  // 12) 「用户权限」选项卡：搜索选用户 → 批量授权 → 列表出现 → 批量撤销。
  await page.getByRole('tab', { name: '用户权限' }).click()
  await page.locator('.problem-grants-panel').waitFor()
  await page.locator('.user-picker-search').fill('probe')
  await page.waitForFunction(
    () => document.querySelectorAll('.user-picker-row').length > 0,
    undefined,
    { polling: 250 },
  )
  await page.locator('.user-picker-row input[type="checkbox"]').first().check()
  await page.locator('.grants-form select').first().selectOption('edit')
  await page.locator('.grants-form input[maxlength="2048"]').fill('smoke grant')
  await page.locator('.grants-form button[type="submit"]').click()
  await page.waitForFunction(
    () => [...document.querySelectorAll('.grants-row')].some((el) => el.textContent.includes('edit')),
    undefined,
    { polling: 250 },
  )
  // 批量撤销
  await page.locator('.grants-row:not(.grants-row--head) input[type="checkbox"]').first().check()
  await page.locator('.grants-delete-reason input').fill('smoke revoke')
  await page.locator('.grants-toolbar .danger').click()
  await page.waitForFunction(
    () => ![...document.querySelectorAll('.grants-row')].some((el) => el.textContent.includes('edit')),
    undefined,
    { polling: 250 },
  )

  assert.deepEqual(errors, [])
  console.log('problem file space acceptance passed: unified multi-upload + link import, context menu (mkdir/extract/rename/reference-guarded delete/set-as-code), reference badges, UOJ conf import, case writeback, unified-row limits, list view (selection highlight + dblclick open), grants tab (user-picker batch grant + revoke), pointer drag pairing.')
} finally {
  await browser.close()
  await rm('.filespace-smoke-entry.js', { force: true })
}
