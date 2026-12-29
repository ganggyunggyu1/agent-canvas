import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const PORT = 5971;
const folder = mkdtempSync(join(tmpdir(), 'agent-canvas-phone-'));
const canvas = createServer((req, res) => {
  if (req.url === '/events') return res.writeHead(200, { 'content-type': 'text/event-stream' }).write('data: 첫 소식\n\n');
  res.end(`${req.method} ${req.url} ${req.headers.host}`);
});
let gate;

const ask = (path, { method = 'GET', headers = {}, port = PORT } = {}) =>
  new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      res.once('data', (chunk) => {
        resolve({ status: res.statusCode, text: String(chunk) });
        req.destroy();
      });
    });
    req.on('error', reject);
    req.end();
  });

const open = async (port, visitor) => {
  const file = join(folder, `tailscale-${port}`);
  const self = { Self: { UserID: 1, TailscaleIPs: ['127.0.0.1'], DNSName: 'mac.example.ts.net.', HostName: 'mac' } };
  writeFileSync(file, `#!/bin/sh\n[ "$1" = status ] && echo '${JSON.stringify(self)}' || echo '${JSON.stringify({ UserProfile: { ID: visitor } })}'\n`);
  chmodSync(file, 0o755);
  const child = spawn(process.execPath, [new URL('gate.mjs', import.meta.url).pathname], {
    env: { ...process.env, PORT: String(port), TARGET_PORT: String(canvas.address().port), TAILSCALE: file },
  });
  await once(child.stdout, 'data');
  return child;
};

before(async () => {
  await once(canvas.listen(0, '127.0.0.1'), 'listening');
  gate = await open(PORT, 1);
});
after(() => {
  gate.kill();
  canvas.closeAllConnections();
  canvas.close();
  rmSync(folder, { recursive: true });
});

test('내 기기에는 화면을 보여 준다', async () => {
  const page = await ask('/');
  assert.equal(page.status, 200);
  assert.match(page.text, /^GET \/ 127\.0\.0\.1:/);
});

test('새 소식을 끊지 않고 이어서 보낸다', async () => {
  assert.match((await ask('/events')).text, /첫 소식/);
});

test('같은 화면에서 부른 글꼴은 넘긴다', async () => {
  const font = await ask('/PretendardVariable.woff2', { headers: { origin: `http://127.0.0.1:${PORT}` } });
  assert.equal(font.status, 200);
});

test('누르거나 글을 보내는 요청은 막는다', async () => {
  for (const path of ['/say', '/request', '/desk/do']) {
    assert.equal((await ask(path, { method: 'POST', headers: { 'x-agent-canvas': '1' } })).status, 405);
  }
});

test('다른 사이트나 다른 주소 이름으로 온 요청은 막는다', async () => {
  assert.equal((await ask('/events', { headers: { origin: 'http://evil.test' } })).status, 403);
  assert.equal((await ask('/', { headers: { host: `evil.test:${PORT}` } })).status, 403);
});

test('보기에 쓰지 않는 길은 없다고 답한다', async () => {
  for (const path of ['/desk/connect', '/../server.mjs', '/.env']) assert.equal((await ask(path)).status, 404);
});

test('다른 사람 기기는 볼 수 없다', async () => {
  const other = await open(PORT + 1, 2);
  assert.equal((await ask('/', { port: PORT + 1 })).status, 403);
  other.kill();
});
