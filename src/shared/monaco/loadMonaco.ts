import type { Environment } from 'monaco-editor'
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import JsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker'
import CSSWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker'
import HTMLWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker'
import TypeScriptWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'

let pending: Promise<typeof import('monaco-editor')> | undefined

// ES modules keep Monaco's loader out of the page's global scope. A global AMD
// define can otherwise capture Markdown libraries' own anonymous definitions.
export function loadMonaco() {
  if (!pending) {
    ;(
      globalThis as typeof globalThis & { MonacoEnvironment: Environment }
    ).MonacoEnvironment = {
      getWorker(_moduleId, label) {
        if (label === 'json') return new JsonWorker()
        if (['css', 'scss', 'less'].includes(label)) return new CSSWorker()
        if (['html', 'handlebars', 'razor'].includes(label))
          return new HTMLWorker()
        if (['typescript', 'javascript'].includes(label))
          return new TypeScriptWorker()
        return new EditorWorker()
      },
    }
    pending = import('monaco-editor').catch((error) => {
      pending = undefined
      throw error
    })
  }
  return pending
}
