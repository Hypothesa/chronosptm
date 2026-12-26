// After vite build: the livegraph viewer (Zen mode) is a chunk of its own, so neither the page's script nor anything it
// imports statically may hold it.   node scripts/check-chunks.mjs [dist]
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '../dist'))
const MARK = 'LiveGraph.mount: no element to draw into' // a string only viewer.js holds

const todo = [...readFileSync(join(dist, 'index.html'), 'utf8').matchAll(/<(?:script|link rel="modulepreload")[^>]*? (?:src|href)="([^"]+\.js)"/g)].map((m) => join(dist, m[1]))
if (!todo.length) throw new Error(`${dist}/index.html names no script`)
const seen = new Set()
while (todo.length) {
  const file = todo.pop()
  if (seen.has(file)) continue
  seen.add(file)
  const code = readFileSync(file, 'utf8')
  if (code.includes(MARK)) {
    console.error(`${file}: the livegraph viewer is in the main chunk; load it with loadLiveGraph() (src/lib/zen/load.ts)`)
    process.exit(1)
  }
  // static imports only: import"./x.js", from"./x.js" (a dynamic import is import("./x.js"))
  for (const m of code.matchAll(/(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+\.js)["']/g)) todo.push(join(dirname(file), m[1]))
}
console.log('livegraph is not in the main chunk')
