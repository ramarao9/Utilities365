// Packs the web-resource build (dist/resource) into one self-contained HTML file that can be uploaded
// as a single Dataverse web resource: dist/webresource/utilities365.html.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../dist/resource/', import.meta.url))
const target = fileURLToPath(new URL('../dist/webresource/', import.meta.url))
const fileName = 'utilities365.html'

let html = await readFile(join(source, 'index.html'), 'utf8')
const read = (path) => readFile(join(source, path), 'utf8')

const scripts = [...html.matchAll(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/g)]
const styles = [...html.matchAll(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/g)]
if (scripts.length !== 1) throw new Error(`Expected one module script in the resource build, found ${scripts.length}.`)

for (const [tag, path] of scripts) {
  const code = await read(path)
  // Inline script text must not contain "</script", "<script" or "<!--", which the HTML parser treats as markup.
  // In this bundle they only occur inside string, template and regex literals, where these escapes mean the
  // same characters. A String.raw template would keep the backslash, so refuse to pack one.
  if (code.includes('String.raw')) throw new Error(`${path} uses String.raw and cannot be escaped safely.`)
  const safe = code
    .replace(/<\/script/gi, (match) => `<\\/${match.slice(2)}`)
    .replace(/<script/gi, (match) => `<\\x${match.charCodeAt(1).toString(16)}${match.slice(2)}`)
    .replaceAll('<!--', '<\\x21--')
  html = html.replace(tag, () => `<script type="module">${safe}</script>`)
}
for (const [tag, path] of styles) {
  const css = await read(path)
  if (/url\(\s*['"]?(?!data:)/.test(css)) throw new Error(`${path} references external files and cannot be inlined.`)
  html = html.replace(tag, () => `<style>${css.replaceAll('</style', '<\\/style')}</style>`)
}

// The page needs ClientGlobalContext.js.aspx from the environment's WebResources folder. Resolve it from the
// page's own URL so the file works under any web resource name (flat "new_utilities365.html" or "new_/x/y.html").
const contextTag = '<script src="../ClientGlobalContext.js.aspx"></script>'
if (!html.includes(contextTag)) throw new Error('ClientGlobalContext.js.aspx reference not found in the resource build.')
const loader =
  '<script>(function () { var p = location.pathname, i = p.toLowerCase().indexOf("/webresources/");' +
  ' var base = i >= 0 ? p.slice(0, i + 14) : "../";' +
  " document.write('<script src=\"' + base + 'ClientGlobalContext.js.aspx\"><\\/script>') })()</script>"
html = html.replace(contextTag, () => loader)

if (/(?:src|href)="\.\//.test(html)) throw new Error('The single-file web resource still references a local file.')

await mkdir(target, { recursive: true })
await writeFile(join(target, fileName), html)
console.log(`webresource: dist/webresource/${fileName} (${Math.round(Buffer.byteLength(html) / 1024)} KB)`)
