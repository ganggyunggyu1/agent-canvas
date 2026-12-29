import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { scenes } from './scenes.mjs'

const { values } = parseArgs({ options: { port: { type: 'string', default: '5690' } } })
const port = Number(values.port)
if (!Number.isInteger(port) || port < 1024 || port > 65535 || [5660, 5680].includes(port)) {
  throw Error('1024~65535 사이에서 5660, 5680을 제외한 포트를 골라 주세요.')
}
const home = mkdtempSync(join(tmpdir(), 'canvas-'))
process.once('exit', () => rmSync(home, { recursive: true, force: true }))
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(0))
Object.assign(process.env, { HOME: home, DESK_HOME: home, TMPDIR: home, PORT: String(port) })

const play = scenes(home)
const viewers = new Set()
const ask = {
  id: 'compare', who: '사진 편집', title: '사진 기울기 확인',
  press: '보정한 사진에서 간판이 수평인지 확인해 주세요.', until: Date.now() + 300000,
}
const state = () => JSON.stringify({ rooms: [], asks: [ask] })
const notify = res => res.write('data: ' + state() + '\n\n')
const service = createServer((req, res) => {
  if (req.url === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    viewers.add(res)
    res.once('close', () => viewers.delete(res))
    notify(res)
    return
  }
  if (req.url === '/ask/compare/open' && req.method === 'POST') {
    ask.open = true
    ask.press = '예시 화면이에요. 사진 작업을 두 번 눌러 크게 볼 수 있어요.'
    viewers.forEach(notify)
  }
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(state())
})
service.listen(join(home, 'desk.sock'))
await once(service, 'listening')
setInterval(() => {
  ask.until = Date.now() + 300000
  viewers.forEach(notify)
}, 300000)
await import('../server.mjs')
play()
