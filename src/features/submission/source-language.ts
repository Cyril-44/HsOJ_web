export type SourceLanguage = 'python3' | 'go' | 'cpp17'
export const defaultSourceLanguage: SourceLanguage = 'cpp17'
export const sourceTemplates: Record<SourceLanguage, string> = {
  python3:
    'import sys\n\ndef main():\n    pass\n\nif __name__ == "__main__":\n    main()\n',
  go: 'package main\n\nimport "fmt"\n\nfunc main() {\n\t\n}\n',
  cpp17:
    '#include <bits/stdc++.h>\n\nint main() {\n    std::ios::sync_with_stdio(false);\n    \n}\n',
}
export function languageForFile(
  name: string,
  selected: SourceLanguage,
): SourceLanguage {
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase()
  if (extension && ['cpp', 'cc', 'cxx', 'c++'].includes(extension))
    return 'cpp17'
  if (extension === 'py' || extension === 'pyw') return 'python3'
  if (extension === 'go') return 'go'
  return selected
}
export function sourceForLanguage(
  source: string,
  previous: SourceLanguage,
  next: SourceLanguage,
) {
  return !source.trim() || source === sourceTemplates[previous]
    ? sourceTemplates[next]
    : source
}
