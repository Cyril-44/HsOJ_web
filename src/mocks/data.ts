export const users = Array.from({ length: 3 }, (_, index) => ({ id: `u${index + 1}`, username: `user${index + 1}`, displayName: `用户 ${index + 1}` }))
export const teams = [{ id: 't1', slug: 'alpha', name: 'Alpha 算法社', role: 'owner' }, { id: 't2', slug: 'beta', name: 'Beta 竞赛队', role: 'editor' }]
export const problems = Array.from({ length: 10 }, (_, index) => ({ id: `p${index + 1}`, slug: `two-sum-${index + 1}`, title: `算法练习题 ${index + 1}`, difficulty: index % 3 === 0 ? 'easy' : 'medium', statement: '给定数组，完成算法。' }))
export const articles = Array.from({ length: 5 }, (_, index) => ({ id: `a${index + 1}`, slug: `article-${index + 1}`, title: `算法专栏 ${index + 1}` }))
export const discussions = Array.from({ length: 8 }, (_, index) => ({ id: `d${index + 1}`, title: `讨论主题 ${index + 1}`, replies: index }))
export const submissions = Array.from({ length: 5 }, (_, index) => ({ id: `s${index + 1}`, problemId: `p${index + 1}`, status: index % 2 ? 'wrong_answer' : 'accepted', score: index % 2 ? 40 : 100 }))
export const drives = [{ id: 'f1', name: '题面资料', kind: 'folder' as const }, { id: 'f2', name: 'readme.md', kind: 'file' as const, size: 1024 }]
