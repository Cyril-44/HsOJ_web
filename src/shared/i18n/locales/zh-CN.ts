export default {
  common: { appName: 'HsOJ', loading: '加载中…', empty: '暂无数据', error: '加载失败', retry: '重试', save: '保存', cancel: '取消', create: '创建', search: '搜索', view: '查看', submit: '提交', login: '登录', logout: '退出登录', language: '语言', theme: '主题', light: '浅色', dark: '深色', success: '操作成功', toggleTheme: '切换明暗主题' },
  nav: { home: '首页', problems: '题目', submissions: '提交记录', contests: '比赛', articles: '专栏', discussions: '讨论', chat: 'Chat', workspace: '个人空间', teams: '团队', notifications: '通知', settings: '设置', admin: '后台', primary: '主导航', sideMode: '切换侧边导航', topMode: '切换顶部导航', collapse: '收缩导航', expand: '展开导航', pin: '固定侧边栏', unpin: '取消固定侧边栏', openSidebar: '打开侧边栏', closeSidebar: '关闭侧边栏' },
  auth: { loginTitle: '登录 HsOJ', registerTitle: '注册 HsOJ', username: '用户名', email: '邮箱', password: '密码', confirmPassword: '确认密码', register: '注册', backToLogin: '返回登录', loginSuccess: '登录成功', invalid: '邮箱或密码错误', emailExists: '该邮箱已注册', passwordMismatch: '两次输入的密码不一致', required: '请输入此字段' },
  problem: { title: '题目', list: '题目列表', detail: '题目详情', difficulty: '难度', solve: '去提交', statement: '题面', samples: '样例', input: '输入说明', output: '输出说明', submitCode: '提交代码', noProblems: '暂无题目', noStatement: '暂无题面', notFound: '题目不存在' },
  contest: { title: '比赛', list: '比赛列表', rank: '榜单', upcoming: '即将开始' },
  article: { title: '专栏', read: '阅读文章' }, discussion: { title: '讨论区', reply: '回复' }, drive: { title: '云盘', newFolder: '新建文件夹', upload: '上传文件', grid: '网格', list: '列表' },
  personalProblem: { title: '个人题目', new: '新建题目', draft: '草稿', publish: '发布题目' }, collection: { title: '收藏夹', newFolder: '新建收藏夹' },
  team: { title: '团队', overview: '团队概览', members: '成员', problemSets: '共享题单', contests: '私有比赛', drive: '共享云盘', settings: '团队设置', forbidden: '没有权限' },
  chat: { title: 'Chat', placeholder: '输入消息…' }, validation: { required: '此字段必填' }, errors: { unauthorized: '请先登录', forbidden: '暂无权限', notFound: '资源不存在', server: '服务器错误' },
} as const
