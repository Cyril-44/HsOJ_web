import { describe, expect, it } from 'vitest'
import { PAGE_SIZES, pageWindow, slicePage } from './pagination'

describe('pageWindow', () => {
  it('总页数 ≤ 7 时全部展开', () => {
    expect(pageWindow(1, 1)).toEqual([1])
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('多页时保留首末页、其相邻页与当前页 ±2，空隙用省略号', () => {
    expect(pageWindow(1, 20)).toEqual([1, 2, 3, 'ellipsis', 19, 20])
    expect(pageWindow(10, 20)).toEqual([
      1,
      2,
      'ellipsis',
      8,
      9,
      10,
      11,
      12,
      'ellipsis',
      19,
      20,
    ])
    expect(pageWindow(20, 20)).toEqual([1, 2, 'ellipsis', 18, 19, 20])
  })

  it('当前页贴近边界时窗口截断到有效范围', () => {
    expect(pageWindow(2, 20)).toEqual([1, 2, 3, 4, 'ellipsis', 19, 20])
    expect(pageWindow(19, 20)).toEqual([1, 2, 'ellipsis', 17, 18, 19, 20])
  })
})

describe('slicePage', () => {
  const items = Array.from({ length: 105 }, (_, index) => index)

  it('切出对应页并保留稳定顺序', () => {
    expect(slicePage(items, 1, 50)).toHaveLength(50)
    expect(slicePage(items, 3, 50)).toEqual([100, 101, 102, 103, 104])
  })

  it('越界页码收敛到有效范围', () => {
    expect(slicePage(items, 0, 50)[0]).toBe(0)
    expect(slicePage(items, 99, 50)).toEqual(slicePage(items, 3, 50))
  })

  it('空列表返回空页', () => {
    expect(slicePage([], 1, 30)).toEqual([])
    expect(slicePage([], 5, 30)).toEqual([])
  })
})

describe('PAGE_SIZES', () => {
  it('与产品约定的暂定尺寸一致', () => {
    expect(PAGE_SIZES).toEqual({
      problems: 50,
      blogs: 20,
      discussions: 25,
      driveFiles: 30,
      contests: 50,
      teams: 30,
      users: 50,
      submissions: 50,
      pastes: 30,
    })
  })
})
