import { describe, expect, it } from 'vitest'
import {
  applySelection,
  buildOperationTree,
  collectOperations,
  filterOperationTree,
  flattenOperationTree,
  highlightParts,
  rangeBetween,
  searchTokens,
  type OperationTreeItem,
} from './operation-tree'

const op = (operationId: string, method: string, path: string) =>
  ({ operationId, method, path, family: 'fixture' }) as OperationTreeItem

const catalog = [
  op('user_delete', 'DELETE', '/admin/users/{userId}'),
  op('user_read', 'GET', '/admin/users/{userId}'),
  op('user_patch', 'PATCH', '/admin/users/{userId}'),
  op('users', 'GET', '/admin/users'),
  op('trash_restore', 'POST', '/admin/trash/{type}/{id}/restore'),
  op('login', 'POST', '/auth/login'),
  op('health', 'GET', '/healthz'),
  op('root', 'GET', '/'),
]

describe('operation tree', () => {
  it('nests operations by path and orders methods next to their node', () => {
    const tree = buildOperationTree(catalog)
    expect(tree.map((node) => node.label)).toEqual([
      '/',
      'admin',
      'auth/login',
      'healthz',
    ])
    const admin = tree[1]!
    expect(admin.children.map((node) => node.label)).toEqual([
      'trash/{type}/{id}/restore',
      'users',
    ])
    const user = admin.children[1]!.children[0]!
    expect(user.label).toBe('{userId}')
    expect(user.key).toBe('/admin/users/{userId}')
    expect(user.operations.map((item) => item.method)).toEqual([
      'GET',
      'PATCH',
      'DELETE',
    ])
  })

  it('searches method, path and operation id while keeping ancestors', () => {
    const tree = buildOperationTree(catalog)
    const filtered = filterOperationTree(tree, searchTokens('  PATCH users '))
    expect(collectOperations(filtered).map((item) => item.operationId)).toEqual(
      ['user_patch'],
    )
    expect(filtered[0]!.label).toBe('admin')
    expect(
      filterOperationTree(tree, searchTokens('restore'))[0]!.children[0]!
        .operations[0]!.operationId,
    ).toBe('trash_restore')
    expect(filterOperationTree(tree, searchTokens('missing'))).toEqual([])
  })

  it('flattens only expanded branches in display order', () => {
    const tree = buildOperationTree(catalog)
    const open = new Set(['/admin', '/admin/users'])
    const rows = flattenOperationTree(tree, (node) => open.has(node.key))
    expect(rows.map((row) => `${row.depth}:${row.node.label}`)).toEqual([
      '0:/',
      '0:admin',
      '1:trash/{type}/{id}/restore',
      '1:users',
      '2:{userId}',
      '0:auth/login',
      '0:healthz',
    ])
    expect(
      collectOperations(tree, (node) => node.key !== '/admin/users').map(
        (item) => item.operationId,
      ),
    ).toEqual(['root', 'trash_restore', 'users', 'login', 'health'])
  })

  it('selects inclusive ranges in either direction', () => {
    const order = ['a', 'b', 'c', 'd']
    expect(rangeBetween(order, 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangeBetween(order, 'd', 'a')).toEqual(order)
    expect(rangeBetween(order, 'x', 'c')).toEqual(['c'])
    expect(rangeBetween(order, 'a', 'x')).toEqual([])
  })

  it('highlights every token occurrence case-insensitively', () => {
    expect(highlightParts('Users/{userId}', ['user'])).toEqual([
      { text: 'User', match: true },
      { text: 's/{', match: false },
      { text: 'user', match: true },
      { text: 'Id}', match: false },
    ])
    expect(highlightParts('abc', [])).toEqual([{ text: 'abc', match: false }])
  })

  it('applies selections without inventing unchanged keys', () => {
    expect(
      applySelection({ a: true, b: false }, ['a', 'b', 'c', 'd'], ['b', 'd']),
    ).toEqual({ a: false, b: true, d: true })
    expect(applySelection({ x: true }, ['a'], ['x'])).toEqual({ x: true })
  })
})
