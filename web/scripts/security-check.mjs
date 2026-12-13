import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const targets = process.argv[2] ? [process.argv[2]] : ['standalone', 'resource']
for (const target of targets) {
  if (!['standalone', 'resource'].includes(target)) throw new Error(`Unknown target: ${target}`)
  const dir = fileURLToPath(new URL(`../dist/${target}/assets/`, import.meta.url))
  const files = await readdir(dir)
  const matches = []
  for (const file of files.filter((name) => name.endsWith('.js'))) {
    const text = await readFile(join(dir, file), 'utf8')
    if (/ConfidentialClientApplication|@azure\/msal-node|(?:require|from)\s*\(?\s*['"]electron['"]/.test(text) ||
        (target === 'resource' && /client_secret|clientSecret/.test(text))) matches.push(file)
  }
  if (matches.length) {
    throw new Error(`${target} contains prohibited browser code: ${matches.join(', ')}.`)
  }
  console.log(`${target}: no prohibited browser code markers found`)
}
