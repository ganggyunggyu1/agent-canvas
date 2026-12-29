// 작업 화면을 폰에서 보는 문. 같은 Tailscale 계정의 기기만 받고 읽기(GET)만 넘긴다.
import { createServer, request } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const TARGET = { host: '127.0.0.1', port: Number(process.env.TARGET_PORT ?? 5660) };
const PORT = Number(process.env.PORT ?? 5661);
const TAILSCALE = process.env.TAILSCALE ?? '/opt/homebrew/bin/tailscale';
const ALLOWED = /^\/(?:$|events$|preview\/|output\/|desk\/(?:state|events|frame\/[\w.%-]+)$|[\w-]+\.(?:js|css|woff2|png|svg|ico)$)/;

const tailscale = async (...args) => (await run(TAILSCALE, args, { timeout: 5000 })).stdout;
const status = JSON.parse(await tailscale('status', '--json', '--peers=false'));
const ADDRESS = process.env.ADDRESS ?? status.Self.TailscaleIPs.find((ip) => ip.includes('.'));
const OWNER = status.Self.UserID;
const HOSTS = new Set([ADDRESS, status.Self.DNSName.replace(/\.$/, ''), status.Self.HostName].map((name) => `${name}:${PORT}`.toLowerCase()));

const known = new Map();
const isMine = async (ip) => {
  const seen = known.get(ip);
  if (seen && Date.now() - seen.at < 60_000) return seen.mine;
  let mine = false;
  try {
    mine = JSON.parse(await tailscale('whois', '--json', ip)).UserProfile.ID === OWNER;
  } catch {
    mine = false;
  }
  known.set(ip, { mine, at: Date.now() });
  return mine;
};

const deny = (res, code, text) => {
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
};

createServer(async (req, res) => {
  if (req.method !== 'GET') return deny(res, 405, '폰에서는 보기만 돼요');
  if (!HOSTS.has(String(req.headers.host).toLowerCase())) return deny(res, 403, '이 주소로는 열 수 없어요');

  const { pathname } = new URL(req.url, 'http://gate');
  // 글꼴은 같은 화면에서 불러도 origin이 붙는다
  const foreign = req.headers.origin && req.headers.origin.toLowerCase() !== `http://${req.headers.host}`.toLowerCase();
  const outside = foreign || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']);
  if (outside && !(req.headers['sec-fetch-mode'] === 'navigate' && pathname === '/')) return deny(res, 403, '다른 사이트에서는 열 수 없어요');
  if (!ALLOWED.test(pathname)) return deny(res, 404, '없는 화면이에요');
  if (!(await isMine(req.socket.remoteAddress.replace('::ffff:', '')))) return deny(res, 403, '이 기기는 볼 수 없어요');

  const headers = { host: `${TARGET.host}:${TARGET.port}` };
  for (const name of ['accept', 'accept-encoding', 'range', 'if-none-match', 'if-modified-since', 'last-event-id']) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }
  const upstream = request({ ...TARGET, path: req.url, headers }, (reply) => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.pipe(res);
  });
  upstream.on('error', () => (res.headersSent ? res.destroy() : deny(res, 502, '작업 화면이 꺼져 있어요')));
  res.on('close', () => upstream.destroy());
  upstream.end();
}).listen(PORT, ADDRESS, () => console.log(`http://${ADDRESS}:${PORT}`));
