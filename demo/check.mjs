import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const checkText = (label, text) => {
  const privateText = /\/(?:Users|home)\/|[\w.+-]+@[\w.-]+\.\w+|IG\s*-|(?:^|\s)@(?!font-face|media|keyframes|supports)[\w.]+|(?:^|\D)(?:\+82[-. ]?1\d|01\d|0\d{1,2}(?=[-. ]))[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/im
  assert(!privateText.test(text.normalize('NFC')), label + '에 공개 전 검토할 정보가 있어요.')
}
const inspect = path => {
  for (const item of readdirSync(path, { withFileTypes: true })) {
    checkText('파일 이름', item.name)
    const file = join(path, item.name)
    if (item.isDirectory()) inspect(file)
    else if (!/\.(png|jpe?g|webp|gif|mp4)$/.test(file)) checkText(item.name, readFileSync(file, 'utf8'))
  }
}
const port = createServer().listen(0, '127.0.0.1')
await once(port, 'listening')
const base = 'http://127.0.0.1:' + port.address().port
const args = ['demo/run.mjs', '--port', String(port.address().port)]
port.close()
const temp = mkdtempSync(join(tmpdir(), 'test-'))
const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, TMPDIR: temp } })
const stopped = once(child, 'exit')
child.stderr.pipe(process.stderr)
const signal = AbortSignal.timeout(30_000)
const get = async path => {
  const r = await fetch(base + path, { signal })
  assert(r.ok, path)
  return r
}
const scenes = new Set()
const collect = async () => {
  const stream = await get('/events')
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const chunk of stream.body) {
    buffer += decoder.decode(chunk, { stream: true })
    while (buffer.includes('\n\n')) {
      const end = buffer.indexOf('\n\n'), raw = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)
      if (!raw.includes('data: {')) continue
      checkText('작업 기록', raw)
      const { sessions, agents, effects = [] } = JSON.parse(raw.slice(raw.indexOf('data: ') + 6))
      if (raw.startsWith('event: all')) {
        const jobs = sessions.filter(s => !s.sub)
        assert(jobs.length >= 10 && jobs.length <= 12 && jobs.every(s => s.tiles.length))
        assert.equal(new Set(jobs.map(s => s.kind)).size, 2)
        assert(sessions.some(s => s.sub && jobs.some(j => s.parent === j.id)))
        assert(jobs.some(s => s.tiles.some(t => t.type === 'term' && t.lines.length)))
        console.log(jobs.length, '작업 · 하위 작업자 · 명령')
      }
      if (agents.some(a => a.status === 'done')) scenes.add('완료')
      if (agents.some(a => a.action === '고치는 중') && !scenes.has('코드 수정')) {
        const tile = sessions.flatMap(s => s.tiles).find(t => t.key === agents.find(a => a.action === '고치는 중').tile)
        const code = await (await get('/preview/' + tile.key)).json()
        checkText('코드', JSON.stringify(code))
        assert(code.count && code.rows.length)
        scenes.add('코드 수정')
      }
      for (const e of effects) {
        if (e.from && e.to && e.from !== e.to) scenes.add('쪽지')
        if (e.key) {
          const image = await get('/output/' + e.key + '?r=' + e.rev)
          assert(image.headers.get('content-type').startsWith('image/') && (await image.arrayBuffer()).byteLength)
          scenes.add('새 그림')
        }
      }
      if (scenes.size === 4) return
    }
  }
  assert.fail('30초 안에 필요한 장면을 모두 받지 못했어요.')
}
try {
  assert(existsSync(join(root, args[0])), '데모 실행 파일이 필요해요.')
  await Promise.race([once(child.stdout, 'data', { signal }), stopped.then(() => assert.fail('데모 시작 실패'))])
  const { asks } = await (await get('/desk/state')).json()
  assert.equal(asks.length, 1)
  checkText('확인 요청', JSON.stringify(asks))
  await collect()
  console.log('확인 요청 · ' + [...scenes].join(' · '))
  for (const dir of ['demo', 'docs']) inspect(join(root, dir))
  checkText('README.md', readFileSync(join(root, 'README.md'), 'utf8'))
} finally {
  child.kill()
  await stopped
  const left = readdirSync(temp)
  rmSync(temp, { recursive: true, force: true })
  assert.deepEqual(left, [], '임시 폴더가 남았어요.')
}
console.log('공개용 글 · 임시 폴더 정리 통과')
