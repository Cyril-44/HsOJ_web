import JSZip from 'jszip'

export type XlsxCellScalar = string | number | boolean | null | undefined

export interface XlsxFormattedCell {
  value: XlsxCellScalar
  format?: 'int' | 'float' | 'percent'
}

export type XlsxCellValue = XlsxCellScalar | XlsxFormattedCell

export interface XlsxSheet {
  name: string
  headers: string[]
  rows: XlsxCellValue[][]
  freezeHeader?: boolean
  autoFilter?: boolean
}

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

// Strip characters disallowed in XML 1.0 (control chars except tab, LF, CR).
function sanitizeXmlText(input: string): string {
  let out = ''
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd)
    ) {
      out += input[i]
    }
  }
  return out
}

function escapeXml(input: string): string {
  return sanitizeXmlText(input)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

export function columnIndexToLetters(indexZeroBased: number): string {
  let n = indexZeroBased + 1
  let result = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    result = String.fromCharCode(65 + rem) + result
    n = Math.floor((n - 1) / 26)
  }
  return result
}

export function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned = sanitizeXmlText(raw)
    .replace(/[:\\/?*[\]]/g, '_')
    .replace(/^'+|'+$/g, '')
    .trim()
  const base = cleaned || 'Sheet'
  let candidate = base.slice(0, 31).replace(/'+$/g, '') || 'Sheet'
  let suffix = 2
  while (used.has(candidate.toLowerCase())) {
    const tag = `_${suffix}`
    const prefix = base.slice(0, Math.max(1, 31 - tag.length))
    candidate = `${prefix}${tag}`
    suffix += 1
  }
  used.add(candidate.toLowerCase())
  return candidate
}

function displayWidth(text: string): number {
  let width = 0
  for (let i = 0; i < text.length; i += 1) {
    width += text.charCodeAt(i) > 0xff ? 2 : 1
  }
  return width
}

function unwrapCell(cell: XlsxCellValue): {
  value: XlsxCellScalar
  format?: 'int' | 'float' | 'percent'
} {
  if (cell !== null && typeof cell === 'object' && 'value' in cell) {
    return { value: cell.value, format: cell.format }
  }
  return { value: cell }
}

function renderCellXml(
  ref: string,
  cell: XlsxCellValue,
  isHeader = false,
): { xml: string; textWidth: number } {
  const { value, format } = unwrapCell(cell)
  if (value === null || value === undefined || value === '') {
    const styleAttr = isHeader ? ' s="1"' : ''
    return { xml: `<c r="${ref}"${styleAttr}/>`, textWidth: 0 }
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return {
        xml: `<c r="${ref}"${isHeader ? ' s="1"' : ''}/>`,
        textWidth: 0,
      }
    }
    const styleId = isHeader
      ? 1
      : format === 'percent'
        ? 4
        : format === 'int' || Number.isInteger(value)
          ? 2
          : 3
    const formattedText =
      format === 'percent'
        ? `${(value * 100).toFixed(1)}%`
        : styleId === 2
          ? String(Math.round(value))
          : value.toFixed(2)
    return {
      xml: `<c r="${ref}" s="${styleId}"><v>${value}</v></c>`,
      textWidth: displayWidth(formattedText),
    }
  }
  if (typeof value === 'boolean') {
    return {
      xml: `<c r="${ref}" t="b"${isHeader ? ' s="1"' : ''}><v>${value ? 1 : 0}</v></c>`,
      textWidth: value ? 4 : 5,
    }
  }
  const text = String(value)
  const styleAttr = isHeader ? ' s="1"' : ''
  return {
    xml: `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`,
    textWidth: displayWidth(text),
  }
}

function renderWorksheetXml(sheet: XlsxSheet): string {
  const colCount = Math.max(
    sheet.headers.length,
    ...sheet.rows.map((row) => row.length),
    0,
  )
  const colWidths = Array.from({ length: colCount }, () => 10)
  const rowsXml: string[] = []

  const hasHeaders = sheet.headers.length > 0
  let rowIndex = 1

  if (hasHeaders) {
    const cells: string[] = []
    for (let c = 0; c < sheet.headers.length; c += 1) {
      const ref = `${columnIndexToLetters(c)}${rowIndex}`
      const rendered = renderCellXml(ref, sheet.headers[c], true)
      colWidths[c] = Math.max(
        colWidths[c] ?? 10,
        Math.min(44, rendered.textWidth + 4),
      )
      cells.push(rendered.xml)
    }
    rowsXml.push(`<row r="${rowIndex}">${cells.join('')}</row>`)
    rowIndex += 1
  }

  for (const row of sheet.rows) {
    const cells: string[] = []
    for (let c = 0; c < row.length; c += 1) {
      const ref = `${columnIndexToLetters(c)}${rowIndex}`
      const rendered = renderCellXml(ref, row[c], false)
      colWidths[c] = Math.max(
        colWidths[c] ?? 10,
        Math.min(44, rendered.textWidth + 3),
      )
      cells.push(rendered.xml)
    }
    rowsXml.push(`<row r="${rowIndex}">${cells.join('')}</row>`)
    rowIndex += 1
  }

  const totalRows = (hasHeaders ? 1 : 0) + sheet.rows.length
  const freezeTop = sheet.freezeHeader !== false && hasHeaders && totalRows > 1
  const sheetViewsXml = freezeTop
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>'

  const colsXml =
    colCount > 0
      ? `<cols>${colWidths
          .map(
            (w, idx) =>
              `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`,
          )
          .join('')}</cols>`
      : ''

  const autoFilterXml =
    sheet.autoFilter !== false && hasHeaders && totalRows > 1 && colCount > 0
      ? `<autoFilter ref="A1:${columnIndexToLetters(colCount - 1)}${totalRows}"/>`
      : ''

  return `${XML_HEADER}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sheetViewsXml}${colsXml}<sheetData>${rowsXml.join('')}</sheetData>${autoFilterXml}</worksheet>`
}

function renderStylesXml(): string {
  return `${XML_HEADER}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF1E293B"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`
}

export async function buildXlsxBytes(sheets: XlsxSheet[]): Promise<Uint8Array> {
  const safeSheets =
    sheets.length > 0
      ? sheets
      : [{ name: 'Sheet1', headers: [], rows: [] }]

  const zip = new JSZip()
  const usedNames = new Set<string>()
  const sheetEntries = safeSheets.map((sheet, index) => ({
    id: index + 1,
    name: sanitizeSheetName(sheet.name, usedNames),
    xml: renderWorksheetXml(sheet),
  }))

  const sheetOverrides = sheetEntries
    .map(
      (entry) =>
        `<Override PartName="/xl/worksheets/sheet${entry.id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('')

  zip.file(
    '[Content_Types].xml',
    `${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheetOverrides}</Types>`,
  )

  zip.file(
    '_rels/.rels',
    `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )

  zip.file(
    'xl/workbook.xml',
    `${XML_HEADER}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetEntries
      .map(
        (entry) =>
          `<sheet name="${escapeXml(entry.name)}" sheetId="${entry.id}" r:id="rId${entry.id}"/>`,
      )
      .join('')}</sheets></workbook>`,
  )

  const workbookRels = sheetEntries
    .map(
      (entry) =>
        `<Relationship Id="rId${entry.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${entry.id}.xml"/>`,
    )
    .join('')
  const styleRelId = sheetEntries.length + 1
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRels}<Relationship Id="rId${styleRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  )

  zip.file('xl/styles.xml', renderStylesXml())
  for (const entry of sheetEntries) {
    zip.file(`xl/worksheets/sheet${entry.id}.xml`, entry.xml)
  }

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

export async function triggerXlsxDownload(
  filename: string,
  sheets: XlsxSheet[],
): Promise<void> {
  const bytes = await buildXlsxBytes(sheets)
  const blobPart = new Uint8Array(bytes.byteLength)
  blobPart.set(bytes)
  const blob = new Blob([blobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
