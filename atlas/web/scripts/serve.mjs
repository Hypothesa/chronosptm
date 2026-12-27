#!/usr/bin/env node
// A small static server for dist/ (npm run preview) and the Playwright tests. Bound to 127.0.0.1 only.
//   node scripts/serve.mjs [--dir dist] [--port 4173] [--isolate] [--log FILE]
// --isolate sends COOP: same-origin and COEP: require-corp (and CORP: same-origin), so the page is cross-origin
// isolated without the service worker; without it the page is not isolated until the service worker adds them.
// --log FILE appends a line for each connection opened and closed and each request received, answered (its last byte
// handed to the socket) or dropped
// (the Playwright config sets it in CI: a test whose page never got its first answer can be told apart from a page
// whose request never reached this server). Each line is written at once, so nothing is lost when the server is
// stopped.
import { createServer } from 'node:http'
import { closeSync, createReadStream, mkdirSync, openSync, statSync, writeSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'

const args = process.argv.slice(2)
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : dflt
}
const root = resolve(opt('dir', 'dist'))
const port = Number(opt('port', '4173'))
const isolate = args.includes('--isolate')
const quiet = args.includes('--quiet')
const logFile = opt('log', null)

let logFd = null
if (logFile) {
  mkdirSync(dirname(resolve(logFile)), { recursive: true })
  logFd = openSync(logFile, 'a')
  process.on('exit', () => closeSync(logFd))
}
/** one line of the log, with the time to the millisecond */
const log = (line) => {
  if (logFd !== null) writeSync(logFd, `${new Date().toISOString()} ${line}\n`)
}
let connections = 0

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.toml': 'text/plain; charset=utf-8', '.cff': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
  '.pdf': 'application/pdf', '.zip': 'application/zip', '.parquet': 'application/vnd.apache.parquet', '.f32': 'application/octet-stream', '.i32': 'application/octet-stream',
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  if (logFd !== null) {
    const sock = req.socket, id = `${sock.atlasId} #${++sock.atlasRequests}`, t0 = Date.now()
    log(`${id} ${req.method} ${url.pathname}${url.search}`)
    let done = false
    res.on('finish', () => { done = true; log(`${id} ${res.statusCode} answered in ${Date.now() - t0} ms`) })
    res.on('close', () => { if (!done) log(`${id} ${res.statusCode} dropped after ${Date.now() - t0} ms`) })
  }
  let path
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    res.writeHead(400).end('bad path')
    return
  }
  const file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path))
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end('forbidden')
    return
  }
  let st
  try {
    st = statSync(file)
  } catch {
    st = null
  }
  if (!st || !st.isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('not found')
    if (!quiet) console.log(404, path)
    return
  }
  const h = { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }
  if (isolate) Object.assign(h, { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'same-origin' })
  if (path === '/sw.js') h['service-worker-allowed'] = '/'
  res.writeHead(200, h)
  if (req.method === 'HEAD') res.end()
  else createReadStream(file).pipe(res)
})
if (logFd !== null) {
  server.on('connection', (sock) => {
    sock.atlasId = `c${++connections}`
    sock.atlasRequests = 0
    log(`${sock.atlasId} opened from port ${sock.remotePort}`)
    sock.on('close', (hadError) => log(`${sock.atlasId} closed after ${sock.atlasRequests} requests${hadError ? ', with an error' : ''}`))
  })
  server.on('clientError', (err, sock) => log(`${sock.atlasId ?? 'c?'} client error ${err.code ?? err.message}`))
}
server.listen(port, '127.0.0.1', () => console.log(`serving ${root} at http://127.0.0.1:${port}/ ${isolate ? '(COOP/COEP sent)' : '(no COOP/COEP headers)'}`))
