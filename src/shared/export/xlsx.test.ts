import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  buildXlsxBytes,
  columnIndexToLetters,
  sanitizeSheetName,
} from './xlsx'

describe('xlsx exporter', () => {
  it('converts column indices to Excel letters', () => {
    expect(columnIndexToLetters(0)).toBe('A')
    expect(columnIndexToLetters(25)).toBe('Z')
    expect(columnIndexToLetters(26)).toBe('AA')
    expect(columnIndexToLetters(51)).toBe('AZ')
  })

  it('sanitizes and deduplicates sheet names', () => {
    const used = new Set<string>()
    expect(sanitizeSheetName('A/B:C*D?E[F]G', used)).toBe('A_B_C_D_E_F_G')
    expect(sanitizeSheetName('A/B:C*D?E[F]G', used)).toBe('A_B_C_D_E_F_G_2')
    const longName = sanitizeSheetName(
      '这是一个超级长的工作表名称用于测试三十二字符截断逻辑',
      used,
    )
    expect(longName.length).toBeLessThanOrEqual(31)
  })

  it('builds valid multi-sheet OOXML package with styles, filters, and escaped strings', async () => {
    const bytes = await buildXlsxBytes([
      {
        name: '总览/Summary',
        headers: ['排名', '选手', '得分', '通过率'],
        rows: [
          [1, 'Alice & <Bob>\x00', 250, { value: 0.75, format: 'percent' }],
          [2, '张三', 150.5, { value: 0.5, format: 'percent' }],
        ],
      },
      {
        name: '分题统计',
        headers: ['题号', '题目'],
        rows: [['A', '序列求和']],
      },
    ])

    const zip = await JSZip.loadAsync(bytes)
    expect(zip.file('[Content_Types].xml')).not.toBeNull()
    expect(zip.file('_rels/.rels')).not.toBeNull()
    expect(zip.file('xl/workbook.xml')).not.toBeNull()
    expect(zip.file('xl/_rels/workbook.xml.rels')).not.toBeNull()
    expect(zip.file('xl/styles.xml')).not.toBeNull()
    expect(zip.file('xl/worksheets/sheet1.xml')).not.toBeNull()
    expect(zip.file('xl/worksheets/sheet2.xml')).not.toBeNull()

    const workbookXml = await zip.file('xl/workbook.xml')!.async('string')
    expect(workbookXml).toContain('总览_Summary')
    expect(workbookXml).toContain('分题统计')

    const sheet1Xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    expect(sheet1Xml).toContain('Alice &amp; &lt;Bob&gt;')
    expect(sheet1Xml).not.toContain('\x00')
    expect(sheet1Xml).toContain('<autoFilter ref="A1:D3"/>')
    expect(sheet1Xml).toContain('state="frozen"')
    expect(sheet1Xml).toContain('<c r="C2" s="2"><v>250</v></c>')
    expect(sheet1Xml).toContain('<c r="C3" s="3"><v>150.5</v></c>')
    expect(sheet1Xml).toContain('<c r="D2" s="4"><v>0.75</v></c>')
  })
})
