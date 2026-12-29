#!/usr/bin/env node
// 작업 화면. 이 맥의 Claude Code·Codex 작업 기록을 읽어 브라우저로 실시간 전달한다. 기록은 읽기만 한다.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, watch } from 'node:fs';
import { request, createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT ?? 5660);
const HOME = homedir();
const CLAUDE = join(HOME, '.claude/projects');
const CODEX = join(HOME, '.codex/sessions');
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');
const THUMBS = join(tmpdir(), `agent-canvas-thumbs${PORT === 5660 ? '' : `-${PORT}`}`);
rmSync(THUMBS, { recursive: true, force: true }); // 지난번에 만든 축소 그림은 남기지 않는다
mkdirSync(THUMBS, { recursive: true, mode: 0o700 });

const FRESH = 15 * 60e3; // 켤 때 이 안에 움직인 기록만 연다
const KEEP = 20 * 60e3; // 이만큼 조용하면 화면에서 뺀다
const TAIL = 700e3;
const id = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);

// ---- 가릴 것 ----
const SECRET = new RegExp([
  String.raw`(^|/)(\.env[^/]*|[^/]*env[^/]*\.txt|\.keybox|\.ssh|\.aws|\.gnupg|\.netrc|\.npmrc|id_(rsa|ed25519)[^/]*)(/|$)`,
  String.raw`secret|credential|passw|cookie|token|keychain|auth\.json|api[_-]?key|service[_-]?account|session\.json|storage[_-]?state|demographic|private[_-]?key`,
  String.raw`(^|[/_. -])(dm|dms|inbox)([/_. -]|$)`,
  String.raw`계정|비밀번호|비번|암호|개인정보|연락처|로그인|응모[ _-]?정보|주소록|계약서|이력서|자기소개서|/구직/|신상`,
  String.raw`/\.claude/projects/|/\.codex/(memories|sessions)|\.(pem|key|p12|sqlite|db)$`,
].join('|'), 'i');
// 이름이 자모로 풀려 있거나 링크 뒤에 숨어 있어도 알아본다
// 구글 드라이브와 문서·데스크탑·다운로드 폴더는 열어 보기만 해도 맥이 확인 창을 띄운다(12-29). 앱을 새로 구우면 허락도 처음부터라 창이 또 뜬다. 링크를 글자로만 따라가 그 안이면 건드리지 않는다
const APART = ['Documents', 'Desktop', 'Downloads', 'Library/CloudStorage', 'Library/Mobile Documents', 'Library/Containers', 'Library/Group Containers'].map((p) => join(HOME, p) + '/');
const links = new Map();
const foreign = (path) => {
  let at = resolve(path);
  for (let hop = 0; hop < 10; hop++) {
    if (APART.some((p) => (at + '/').startsWith(p))) return true;
    const parts = at.split('/'); let head = ''; let next = '';
    for (let i = 1; i < parts.length && !next; i++) {
      head += '/' + parts[i];
      if (!links.has(head)) { if (links.size > 4000) links.clear(); let to = ''; try { to = readlinkSync(head); } catch {} links.set(head, to); }
      if (links.get(head)) next = resolve(dirname(head), links.get(head), ...parts.slice(i + 1));
    }
    if (!next) return false;
    at = next;
  }
  return true;
};
const secret = (path) => { if (foreign(path)) return true; let real = path; try { real = realpathSync(path); } catch {} return SECRET.test(path.normalize('NFC')) || SECRET.test(real.normalize('NFC')); };
const mask = (s) => String(s).normalize('NFC')
  .replace(/(?<![\w.+-])[\w.+-]{1,64}@[\w-]+\.[\w.]+/g, '•••@•••')
  .replace(/(?<!\d)\d{6}-[1-4]\d{6}(?!\d)/g, '••••••-•••••••')
  .replace(/(?<!\d)(?:\d{4}[- ]){3}\d{4}(?!\d)/g, '••••-••••')
  .replace(/(?<!\d)(?:\+82[-. ]?1\d|01\d|0\d{1,2}(?=[-. ]))[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g, '•••-••••-••••')
  .replace(/(?<![\d-])\d{2,6}-\d{2,6}-\d{5,}(?!\d)/g, '•••-•••')
  .replace(/[가-힣]{1,8}(?:시|도|구|군|읍|면)\s+[가-힣0-9]{1,14}(?:로|길)\s?\d+[^,.\n]{0,20}/g, '(주소)')
  .replace(/\b(bearer|basic)\s+[^\s"',;]{6,}/gi, '$1 •••')
  .replace(/((?:(?<![A-Za-z0-9])[\w-]{0,40}(?:key|token|secret|passwo?r?d|pwd|\bpw|cookie|sessionid|credential)[\w-]{0,40}|비밀번호|비번|암호|인증 ?번호|인증 ?코드|토큰|계좌(?:번호)?)["'`]?\s*(?:[:=]|은|는|\bis\b)\s*)("[^"]*"?|'[^']*'?|`[^`]*`?|[^\s"'`,;]+)/gi, '$1•••')
  .replace(/\b(?:sk|pk|ghp|gho|xox[bp]|hf|AIza|AKIA)[-_A-Za-z0-9]{8,}/g, '•••')
  .replace(/(?<![A-Za-z0-9/+=_-])(?=[A-Za-z0-9/+]*[A-Z])(?=[A-Za-z0-9/+]*\d)[A-Za-z0-9/+]{40}(?![A-Za-z0-9/+=])/g, '•••')
  .replace(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{36,}/g, '•••');
// 길게 온 글은 먼저 자른 뒤 가린다. 화면 표시용 기호와 별표는 뺀다.
const short = (s, n = 90) => { const t = mask(String(s ?? '').slice(0, 4000).replace(/^\s*::[\w-]+\{.*$/gm, '').replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim()); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// ---- 상태 ----
const pending=new Map(), ready=new Map();
let booting = true;
const sessions = new Map(); // id -> {id, kind, title, project, tiles: [{key,type,label,path,at}], at}
const agents = new Map(); // id -> {id, session, name, kind, main, status, action, tile, at}
const files = new Map(); // 기록 파일 경로 -> 읽던 위치
const previews = new Map(); // tile key -> 실제 경로
const log = [];
const clients = new Set();
let dirty = { sessions: new Set(), agents: new Set(), log: [], pulse: [], effects: [] };

const flush = () => {
  if (!dirty.sessions.size && !dirty.agents.size && !dirty.log.length && !dirty.pulse.length && !dirty.effects.length) return;
  const msg = {
    sessions: [...dirty.sessions].map((k) => sessions.get(k)).filter(Boolean).map(viewSession),
    agents: [...dirty.agents].map((k) => agents.get(k)).filter(Boolean).map(viewAgent),
    log: dirty.log, pulse: dirty.pulse, effects: dirty.effects,
  };
  dirty = { sessions: new Set(), agents: new Set(), log: [], pulse: [], effects: [] };
  for (const c of clients) c.write(`data: ${JSON.stringify(msg)}\n\n`);
};
setInterval(flush, 120);
const GENERIC = /^(repo|src|app|web|work|tmp|scratchpad|project)$/i;
const where = (cwd) => short(GENERIC.test(basename(cwd)) ? `${basename(dirname(cwd))}/${basename(cwd)}` : basename(cwd), 30);
const nameOf = (s) => { // 제목이 없는 작업은 폴더 이름으로 부르고, 겹치면 번호를 붙인다
  if (s.title) return s.title;
  const base = `${s.project || { claude: '클로드', codex: '코덱스', gpt: 'GPT' }[s.kind]} 작업`;
  const same = [...sessions.values()].filter((x) => !x.title && x.project === s.project && x.kind === s.kind);
  return same.length > 1 ? `${base} ${same.indexOf(s) + 1}` : base;
};
const assignments = new Map();
const link = (s, parent) => {
  if (!parent || parent === s.id || parent === s.parent) return;
  s.parent = parent;
  dirty.sessions.add(s.id);
};
const assign = (from, input) => {
  const cmd = String(input?.command ?? input?.cmd ?? input);
  for (const match of cmd.matchAll(/(?:^|[;&\n\x60]|cmd:\s*["'])\s*(?:[~\w./-]+\/)?(?:agent-(?:cmux|run)\s+["']?([^"'\s]+\.md)|codex\s+queue\s+(?:--(?:session|thread)(?:-id)?[= ]+)?["']?([\w.-]+))/g)) {
    const target = match[1] ? basename(match[1]) : match[2];
    assignments.set(target, from);
    if (assignments.size > 500) assignments.delete(assignments.keys().next().value);
    const found = [...sessions.values()].filter(s => [s.id,s.brief,s.title,nameOf(s).match(/^\d+/)?.[0]].includes(target));
    if (found.length === 1) link(found[0], from);
  }
};
const instruction = (s, a, text) => {
  if (s.instructed || typeof text!=='string' || !text || text.startsWith('# AGENTS.md') || LOCAL_NOTE.test(text)) return;
  s.instructed = true;
  const match = text.match(/(?:^|[\s"'(“\x60])((?:[~./\w가-힣-]+\/)?(briefs|30-studio\/instagram)\/[^"'\s/]+\.md)/u);
  if (!match) return;
  const [,file,group] = match;
  const ig = group !== 'briefs';
  s.brief = basename(file);
  link(s, assignments.get(s.brief));
  try {
    const path = resolve(a.cwd || HOME,file.replace(/^~\//,HOME+'/'));
    if (secret(path) || !realpathSync(path).includes('/'+group+'/') || !isFile(path) || statSync(path).size > 1e6) return;
    const title = readFileSync(path,'utf8').match(/^# +(.+)$/m)?.[1]?.trim();
    if (!title) return;
    const room = ig ? '30' : a.cwd?.split('/').reverse().find(part=>/^\d+-/.test(part))?.split('-')[0];
    const round = ig && text.match(/(?<!\d)(?:[01]\d|2[0-3]):[0-5]\d(?!\d)/)?.[0];
    s.title = short([room,title,round].filter(Boolean).join(' · '),90);
    s.named = true;
    a.exec = true;
    dirty.sessions.add(s.id);
  } catch {}
};
const viewSession = (s) => ({ id: s.id, parent: s.parent, kind: s.kind, title: nameOf(s), project: s.project, at: s.at, sub: !!s.sub, tiles: s.tiles.map(({ path, edit, ...t }) => t) });
const HELD = 30 * 60e3; // 결과가 안 온 호출을 이만큼까지는 도는 중으로 본다
const live = (m) => [...m.values()].filter((o) => Date.now() - o.at < HELD);
const viewAgent = (a) => ({ id: a.id, session: a.session, name: a.name, kind: a.kind, main: a.main, status: a.status, action: a.action, tile: a.tile, at: a.at,
  since: a.status === 'work' ? live(a.open)[0]?.at ?? null : null, back: live(a.back).length });

const session = (sid, kind) => {
  if (!sessions.has(sid)) sessions.set(sid, { id: sid, kind, title: '', project: '', tiles: [], at: 0 });
  return sessions.get(sid);
};
const agent = (aid, init) => {
  if (!agents.has(aid)) agents.set(aid, { id: aid, status: 'idle', action: '', tile: null, at: 0, calls: new Map(), open: new Map(), back: new Map(), overAt: 0, ...init });
  const a = agents.get(aid);
  if (ended.has(aid)) { a.overAt = ended.get(aid); ended.delete(aid); }
  return a;
};
const ended = new Map(); // 아직 모르는 작업자가 끝났다는 소식
const touch = (a, at, change) => {
  if (change.status && a.overAt) {
    // 끝났다는 소식보다 늦게 적힌 줄은 상태를 되돌리지 못한다. 그 뒤의 새 활동만 다시 일하는 것으로 본다.
    if (at <= a.overAt + 1500) { a.open.clear(); change = { status: 'done', action: '끝' }; } else a.overAt = 0;
  }
  Object.assign(a, change);
  a.at = Math.max(a.at, at);
  const s = sessions.get(a.session);
  s.at = Math.max(s.at, at);
  dirty.agents.add(a.id); dirty.sessions.add(s.id);
};
const stale = (at) => !booting && Date.now() - at > 150e3; // 예전 대화를 다시 열 때 딸려 온 옛 줄
const note = (a, at, text) => {
  if (!text || stale(at)) return;
  const row = { at, agent: a.id, name: a.name, session: a.session, kind: a.kind, text };
  log.push(row); if (log.length > 120) log.shift();
  dirty.log.push(row);
};
const mediaType=path=>({'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp','.heic':'image/heic','.mov':'video/quicktime','.webm':'video/webm','.mp4':'video/mp4','.m4v':'video/mp4'})[extname(path).toLowerCase()];
// 화면이 열리기 전에 축소 그림을 한 장씩 만들어 둔다
const cold = new Set(); let warming = false;
const warm = (key) => { cold.add(key); if (!warming) { warming = true; setTimeout(heat, 200); } };
const heat = async () => {
  for (const key of cold) {
    cold.delete(key); const path = previews.get(key);
    try { if (path && !secret(path) && (VID.has(extname(path).toLowerCase()) || !(await wholeScreen(path)))) await thumb(path, statSync(path).mtimeMs, key); } catch {}
  }
  warming = false;
};
const thumbs = new Map(); // tile key -> 만든 축소 그림
const forget = (key) => { ready.delete(key); pending.delete(key); previews.delete(key); for (const f of thumbs.get(key) ?? []) rmSync(f, { force: true }); thumbs.delete(key); };
const place = (a, at, t) => {
  const s = sessions.get(a.session);
  const key = id(`${s.id}|${t.type}|${t.path ?? t.label}`);
  let tile = s.tiles.find((x) => x.key === key);
  if (!tile) {
    tile = { key, type: t.type, label: t.path && secret(t.path) ? '가린 파일' : short(t.label, 60), path: t.path, at, rev: 0, lines: [] };
    s.tiles.push(tile);
    // 여덟 칸만 남긴다. 지금 누가 쓰는 칸과 그림은 나중에 지운다.
    while (s.tiles.length > 8) {
      const busy = new Set([...agents.values()].filter((x) => x.session === s.id && x.status === 'work').map((x) => x.tile));
      const old = s.tiles.filter((x) => x !== tile).sort((p, q) => busy.has(p.key) - busy.has(q.key) || !!mediaType(p.path ?? '') - !!mediaType(q.path ?? '') || p.at - q.at)[0];
      s.tiles.splice(s.tiles.indexOf(old), 1); forget(old.key);
    }
  }
  tile.at = at;
  if (t.path) previews.set(key, t.path);
  if (t.path && mediaType(t.path)) warm(key);
  if (t.edit) { tile.edit = { text: t.edit, at }; tile.rev += 1; }
  if (t.line) {
    const line = short(t.line, 90); const last = tile.lines.at(-1);
    if (last?.replace(/ ×\d+$/, '') === line) tile.lines[tile.lines.length - 1] = `${line} ×${Number(last.match(/ ×(\d+)$/)?.[1] ?? 1) + 1}`;
    else tile.lines = [...tile.lines, line].slice(-9);
  }
  return tile;
};

const IMG = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.heic']);
const VID = new Set(['.mp4', '.mov', '.webm', '.m4v']);
const TXT = new Set(['.md', '.txt', '.html', '.css', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.rs', '.kt', '.swift', '.vue', '.sh', '.json', '.svg', '.yaml', '.yml', '.toml', '.tsv', '.csv', '.log', '.gd', '.go', '.java', '.c', '.h', '.cpp', '.sql', '.mdx']);
const KNOWN = new Set([...IMG, ...VID, ...TXT, '.jsonl', '.pdf', '.zip', '.mp3', '.wav', '.m4a', '.docx', '.xlsx', '.pptx']);

// ---- 도구 이름을 사람 말로 ----
const isFile = (p) => { if (foreign(p)) return false; try { return statSync(p).isFile(); } catch { return false; } };
const pathsIn = (text, cwd) => {
  const out = [];
  for (const m of String(text).slice(0, 6000).matchAll(/(?:~|\.{0,2}\/)?[\p{L}\p{N}_@.\-/]+\.[a-z][a-z0-9]{0,5}(?![\p{L}\p{N}/])/gu)) {
    const p = resolve(cwd || HOME, m[0].replace(/^~/, HOME));
    const fresh = KNOWN.has(extname(p).toLowerCase()) && /(^|[\s\d&])>>?\s*["']?$/.test(String(text).slice(Math.max(0, m.index - 5), m.index)) && !foreign(p) && existsSync(dirname(p)); // 지금 새로 만드는 파일
    if (!out.includes(p) && (fresh || isFile(p))) out.push(p);
    if (out.length >= 6) break;
  }
  return out;
};
const VERB = [[/apply_patch|\*\*\* (Update|Add) File/, '고치는 중'], [/^\s*(cat|sed -n|head|tail|less|bat)\b/, '읽는 중'], [/^\s*(rg|grep|find|ls|fd)\b/, '찾는 중'], [/^\s*git\b/, 'git 확인하는 중'], [/\b(test|vitest|jest|pytest)\b/, '시험하는 중'], [/\b(ffmpeg|sips|magick)\b/, '영상·그림 만드는 중'], [/^\s*sleep\b/, '기다리는 중']];
const verb = (cmd) => VERB.find(([r]) => r.test(cmd))?.[1] ?? '명령 돌리는 중';
const brief = (cmd) => { // 설명이 없는 명령은 첫 낱말로 부른다
  const w = cmd.replace(/^\s*cd\s+[^;&\n]+(?:&&|;|\n)\s*/, '').replace(/^\s*(?:[A-Za-z_]\w*=\S*[;\s]+)+/, '').trim().split(/\s+/);
  const a = basename((w[0] ?? '').replace(/["'()]/g, '')); if (!/^[\w.-]{2,24}$/.test(a) || /^(for|while|until|if|do|let|const|var|async|await|function|set|export|local|source|echo|printf|sleep|true|text|return|try)$/.test(a)) return '';
  return /^[a-z][\w:-]{1,18}$/i.test(w[1] ?? '') && /^(npm|pnpm|yarn|git|gh|cargo|python3?|node|docker|brew|adb|cmux|claude|codex)$/.test(a) ? `${a} ${w[1]}` : a;
};
// 고치는 글자를 그대로 보여 주려고 새로 넣는 줄만 뽑는다
const added = (patch) => patch.split('\n').filter((l) => l[0] === '+' && !l.startsWith('+++')).map((l) => l.slice(1)).join('\n');
const editIn = (cmd) => {
  const patch = cmd.match(/\*\*\* (?:Update|Add) File: (.+)\n([\s\S]*?)(?=\n\*\*\* |$)/);
  if (patch) return { path: patch[1].trim(), text: added(patch[2]) };
  const doc = cmd.match(/\bcat\s*>>?\s*["']?([^\s"'<]+)["']?\s*<<-?\s*["'\\]*(\w+)["']?[^\n]*\n([\s\S]*?)\n\s*\2\b/);
  return doc && { path: doc[1], text: doc[3] };
};
// 명령 한 줄. 비밀로 보이는 낱말이 있으면 첫 낱말만 쓴다.
const line1 = (cmd) => {
  const text = cmd.replace(/^\s*cd\s+[^;&\n]+(?:&&|;|\n)\s*/, '').replace(/^\s*(?:set -[^;\n]+[;\n]\s*|(?:export\s+)?[A-Za-z_]\w*=\S*[;\s]+)+/, '').split(/<<-?\s*["'\\]*\w/)[0].replaceAll(HOME, '~').replace(/\s+/g, ' ').trim();
  return text.length > 2 && !SECRET.test(cmd) && !/\b(eval|load|text)\(|^\/\/|^(let|const|var|await)\b/.test(text) ? short(text, 90) : brief(cmd);
};
const APPS = { 'claude-in-chrome': '크롬', Claude_Browser: '앱 안 브라우저', Control_Chrome: '크롬', 'computer-use': '맥 화면', 'MacOS-MCP': '맥 화면', instagram: '인스타그램', visualize: '그림 설명', 'claude-artifacts': '아티팩트', ccd_session: '세션', ccd_session_mgmt: '세션', terminal: '터미널' };
const ACTS = { navigate: '페이지 여는 중', preview_start: '페이지 여는 중', get_page_text: '페이지 읽는 중', read_page: '페이지 읽는 중', find: '페이지에서 찾는 중', javascript_tool: '페이지 살펴보는 중', file_upload: '파일 올리는 중', form_input: '칸 채우는 중' };
const CLICKS = { left_click: '누르는 중', type: '글 넣는 중', key: '키 누르는 중', screenshot: '화면 보는 중', scroll: '내려 보는 중', wait: '기다리는 중', zoom: '크게 보는 중' };

const describe = (name, input, a) => {
  const i = input ?? {};
  const file = i.file_path ?? i.notebook_path;
  const f = (path, action, edit) => ({ action, t: { type: 'file', label: basename(path), path, edit: edit && String(edit).slice(0, 6000) } });
  if (name === 'Read' && file) return f(file, '읽는 중');
  if ((name === 'Edit' || name === 'NotebookEdit') && file) return f(file, '고치는 중', i.new_string ?? i.new_source);
  if (name === 'Write' && file) return f(file, '쓰는 중', i.content);
  if (name === 'Bash' || name === 'exec' || name === 'shell' || name === 'exec_command') {
    const raw = typeof i === 'string' ? i : i.command ?? i.cmd ?? JSON.stringify(i);
    const cmd = Array.isArray(raw) ? raw.join(' ') : String(raw);
    const inner = name === 'exec' ? (cmd.match(/`([^`]+)`/)?.[1] ?? cmd.match(/cmd:\s*["']([^"']+)/)?.[1] ?? cmd) : cmd;
    const action = /[가-힣]/.test(i.description ?? '') ? short(i.description, 44) : verb(inner);
    const cd = inner.match(/^\s*cd\s+(?:"([^"$]+)"|'([^']+)'|([^\s;&"'$]+))\s*(?:&&|;|\n)/); // 앞에서 옮긴 폴더를 기준으로 찾는다
    const cwd = cd ? resolve(a.cwd || HOME, (cd[1] ?? cd[2] ?? cd[3]).replace(/^~/, HOME)) : a.cwd || HOME;
    const edit = editIn(inner);
    if (edit) return f(resolve(cwd, edit.path.replace(/^~/, HOME)), '고치는 중', edit.text);
    if (name === 'exec' && !cmd.includes('`') && /tools\.(write_stdin|wait)\b/.test(cmd)) return { action: '돌던 명령 보는 중' };
    const paths = pathsIn(inner.slice(cd?.[0].length || 0), cwd);
    const output = inner.match(/(?:^|\s)[\x22']?([^\s\x22']+\.(?:png|jpe?g|webp|gif|mp4|mov|webm|m4v))[\x22']?\s*$/i)?.[1];
    if(output && /\b(ffmpeg|sips|magick|convert|cp|mv)\b/.test(inner))return f(resolve(cwd,output.replace(/^~/,HOME)),action);
    if (paths.length) return { ...f(paths.at(-1), action), say: i.description, also: paths.slice(0, -1).filter(mediaType).slice(-3) };
    return { action, t: { type: 'term', label: '터미널', line: i.description ?? (line1(inner) || action) }, say: i.description ?? brief(inner) };
  }
  if (name === 'apply_patch') { const p = editIn(String(i.input ?? i)); if (p) return f(resolve(a.cwd || HOME, p.path), '고치는 중', p.text); return { action: '고치는 중' }; }
  if (name === 'WebSearch') return { action: '검색하는 중', t: { type: 'web', label: '웹 검색', line: i.query } };
  if (name === 'WebFetch') { let h = '웹'; try { h = new URL(i.url).hostname.replace(/^www\./, ''); } catch {} return { action: '웹 글 읽는 중', t: { type: 'web', label: h } }; }
  if (name === 'Agent' || name === 'Task' || name === 'Workflow') return { action: '작업자에게 나눠 주는 중', t: { type: 'app', label: '작업 배정', line: i.description ?? i.name ?? '작업자 여러 명' } };
  if (name === 'Skill') return { action: '작업 순서 읽는 중', t: { type: 'app', label: '스킬', line: i.skill } };
  if (name === 'SendUserFile' && i.files?.[0]) return f(resolve(a.cwd || HOME, i.files[0]), '사용자에게 보내는 중');
  if (name === 'SendMessage') return { action: '다른 작업에 알리는 중' };
  if (name === 'TaskStop' || name === 'KillShell') return { action: '돌던 작업 멈추는 중' };
  if (name === 'PushNotification') return { action: '알림 보내는 중' };
  if (name === 'TaskOutput' || name === 'BashOutput' || name === 'write_stdin') return { action: '돌던 명령 보는 중' };
  if (/^(TodoWrite|TaskCreate|TaskUpdate|TaskList|TaskGet|update_plan)$/.test(name)) return { action: '할 일 정리하는 중' };
  if (name === 'Glob' || name === 'Grep') return { action: '찾는 중', t: { type: 'term', label: '파일 찾기', line: i.pattern } };
  if (name === 'view_image' && i.path) return f(resolve(a.cwd || HOME, i.path), '그림 보는 중');
  if (name === 'StructuredOutput') return { action: '결과 정리하는 중' };
  if (name === 'ToolSearch') return { action: '도구 고르는 중' };
  if (name === 'wait' || name === 'ScheduleWakeup' || name === 'Monitor') return { action: '기다리는 중' };
  if (name === 'js') { const h = String(i.code ?? '').match(/https?:\/\/([^/'"\s]+)/)?.[1]; if (h) a.host = h.replace(/^www\./, ''); return { action: i.title ? short(i.title, 44) : '브라우저 쓰는 중', t: { type: 'web', label: a.host ?? '브라우저', line: i.title } }; }
  if (/request_user_input|AskUserQuestion/.test(name)) return { action: '사용자에게 묻는 중' };
  const m = name.match(/^mcp__(.+?)__(.+)$/);
  if (m) {
    const [, server, tool] = m;
    const steps = tool === 'browser_batch' ? i.actions ?? [] : [{ name: tool, input: i }];
    for (const st of steps) if (st.input?.url && /navigate|preview_start/.test(st.name)) { try { a.host = new URL(st.input.url).hostname.replace(/^www\./, ''); } catch {} }
    const head = steps.find((st) => st.name !== 'computer' || !/wait|screenshot/.test(st.input?.action)) ?? steps[0] ?? {};
    if (/chrome|browser/i.test(server)) return { action: ACTS[head.name] ?? CLICKS[head.input?.action] ?? '브라우저 쓰는 중', t: { type: 'web', label: a.host ?? APPS[server] ?? '브라우저', line: head.input?.action_summary } };
    return { action: tool.replace(/_/g, ' '), t: { type: 'app', label: APPS[server] ?? (/^[0-9a-f-]{30,}$/.test(server) ? '연결한 앱' : server) } };
  }
  return { action: name };
};

const start = (a, at, callId, name, input) => {
  if (callId && a.calls.has(callId)) return;
  if (['Bash','exec','shell','exec_command'].includes(name)) assign(a.session,input);
  const { action, t, say, also } = describe(name, input, a);
  for (const path of also ?? []) place(a, at - 1, { type: 'file', label: basename(path), path });
  const tile = t ? place(a, at, t) : null;
  if (!booting && !stale(at)) {
    if (tile && name !== 'Read') watchOutput(a.session,tile.key,t.path,at);
    const target=recipient(name,input);
    if(target && callId)(a.targets??=new Map()).set(callId,target);
  }
  if (callId) {
    a.calls.set(callId, tile?.key ?? null);
    if (a.calls.size > 300) a.calls.delete(a.calls.keys().next().value);
    a.open.set(callId, { at, action, tile: tile?.key ?? null });
    if (name === 'Bash' && input?.run_in_background) a.back.set(callId, { at });
  }
  touch(a, at, { status: 'work', action, tile: tile?.key ?? a.tile });
  note(a, at, `${tile ? `${tile.label} · ` : ''}${say ? short(say, 80) : action}`);
};
// 결과가 안 온 호출이 남아 있으면 그 일을 계속하는 중이다
const rest = (a, at, action) => {
  const o = [...a.open.values()].at(-1);
  touch(a, at, o ? { status: 'work', action: o.action, tile: o.tile ?? a.tile } : { status: 'think', action });
};
const end = (a, at, callId, failed) => {
  const key = a.calls.get(callId);
  if(!booting&&!failed)routeMessage(a.session,a.targets?.get(callId));
  a.targets?.delete(callId);
  a.open.delete(callId);
  const tile = key && sessions.get(a.session).tiles.find((x) => x.key === key);
  if (tile) { tile.rev += 1; if (!stale(at)) dirty.pulse.push({ agent: a.id, tile: key, failed: !!failed }); }
  rest(a, at, failed ? '다시 해 보는 중' : '생각하는 중');
};
const finish = (a, at, action = '답을 마침') => { a.open.clear(); touch(a, at, { status: a.main && !a.exec && !sessions.get(a.session)?.parent ? 'idle' : 'done', action }); };

// ---- Claude Code ----
const claudeAgent = (path) => {
  const parts = path.slice(CLAUDE.length + 1).split('/');
  const main = parts.length === 2;
  const sid = main ? parts[1].replace('.jsonl', '') : parts[1];
  const s = session(sid, 'claude');
  if (!s.looked) { s.looked = true; if (!s.title) findTitle(s, join(CLAUDE, parts[0], `${sid}.jsonl`)); }
  if (main) return agent(sid, { session: sid, kind: 'claude', name: '클로드', main: true });
  const aid = basename(path, '.jsonl');
  const child = session(aid,'claude');
  child.parent = sid; child.sub = true;
  const a = agent(aid, { session: aid, kind: 'claude', name: '', main: false });
  if (!a.name || a.name === '작업자') {
    try { const m = JSON.parse(readFileSync(path.replace('.jsonl', '.meta.json'), 'utf8')); a.name = short(m.description || m.agentType || '작업자', 26); } catch { a.name = '작업자'; }
  }
  child.title = a.name;
  return a;
};
const findTitle = (s, path) => {
  try {
    const { size } = statSync(path); const len = Math.min(size, 8e6);
    const buf = Buffer.alloc(len); const fd = openSync(path, 'r'); readSync(fd, buf, 0, len, size - len); closeSync(fd);
    const text = buf.toString('utf8');
    for (const [type, key] of [['custom-title', 'customTitle'], ['ai-title', 'aiTitle']]) {
      const at = text.lastIndexOf(`{"type":"${type}"`); if (at < 0) continue;
      const nl = text.indexOf('\n', at); const v = JSON.parse(text.slice(at, nl < 0 ? undefined : nl))[key];
      if (v) { s.title = short(v, 40); s.named = type === 'custom-title'; return; }
    }
  } catch {}
};
const LOCAL_NOTE = /^\s*<(command-|local-command|bash-|task-notification|system-reminder)/;
const readClaude = (path, j) => {
  if (basename(path) === 'journal.jsonl') {
    if (j.type !== 'result') return;
    const aid = `agent-${j.agentId}`; const at = booting ? statSync(path).mtimeMs : Date.now();
    const a = agents.get(aid);
    if (!a) { ended.set(aid, at); if (ended.size > 500) ended.delete(ended.keys().next().value); return; }
    a.overAt = at; touch(a, booting ? a.at : at, { status: 'done', action: '끝' });
    if (!booting) note(a, at, '맡은 일을 끝냄');
    return;
  }
  const a = claudeAgent(path);
  const s = sessions.get(a.session);
  const at = Date.parse(j.timestamp) || Date.now();
  if (j.cwd) { a.cwd = j.cwd; if (!s.project) s.project = where(j.cwd); }
  if (j.type === 'custom-title' && j.customTitle) { s.title = short(j.customTitle, 40); s.named = true; dirty.sessions.add(s.id); return; }
  if (j.type === 'ai-title') { if (!s.named) s.title = short(j.aiTitle, 40); dirty.sessions.add(s.id); return; }
  if (j.type === 'call-started') return void start(a, at, j.toolUseId, j.name, j.input);
  const c = j.message?.content;
  if (j.type === 'assistant' && Array.isArray(c)) {
    for (const b of c) {
      if (b.type === 'tool_use') start(a, at, b.id, b.name, b.input);
      else if (b.type === 'thinking') rest(a, at, '생각하는 중');
      else if (b.type === 'text' && b.text?.trim()) {
        if (j.isApiErrorMessage) finish(a, at, '오류로 멈춤');
        else if (/^(end_turn|stop_sequence|refusal|max_tokens)$/.test(j.message.stop_reason ?? '')) finish(a, at);
        else rest(a, at, '말하는 중');
        note(a, at, `“${short(b.text, 110)}”`);
      }
    }
  } else if (j.type === 'user' && !j.isMeta) {
    const parts = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : [];
    const results = parts.filter((b) => b.type === 'tool_result');
    const text = parts.find((b) => b.type === 'text')?.text ?? '';
    if (a.main && !results.length) instruction(s,a,text);
    for (const b of results) end(a, at, b.tool_use_id, b.is_error);
    if (/^\[Request interrupted/.test(text)) finish(a, at, '멈춤');
    else if (!results.length && parts.length && (!LOCAL_NOTE.test(text) || text.includes('<task-notification>'))) { a.open.clear(); touch(a, at, { status: 'think', action: text.includes('<task-notification>') ? '돌아온 결과를 읽는 중' : '새 지시를 읽는 중' }); }
  }
  // 뒤에서 돌리던 명령이 끝났다는 알림
  if (a.back.size) { const s1 = JSON.stringify(j.content ?? j.attachment ?? c ?? ''); if (s1.includes('<status>')) for (const m of s1.matchAll(/<tool-use-id>([\w-]+)</g)) if (a.back.delete(m[1])) dirty.agents.add(a.id); }
};

// ---- Codex ----
const codexTitle = (sid) => {
  try {
    const rows = readFileSync(join(HOME, '.codex/session_index.jsonl'), 'utf8').trim().split('\n');
    for (let i = rows.length - 1; i >= 0; i -= 1) if (rows[i].includes(sid)) return short(JSON.parse(rows[i]).thread_name, 40);
  } catch {}
  return '';
};
const readCodex = (path, j) => {
  const sid = path.match(/([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/)?.[1]; if (!sid) return;
  const s = session(sid, 'codex');
  const a = agent(sid, { session: sid, kind: 'codex', name: '코덱스', main: true });
  if (!s.title) s.title = codexTitle(sid);
  const p = j.payload ?? {}; const at = Date.parse(j.timestamp) || Date.now();
  link(s, p.source?.subagent?.thread_spawn?.parent_thread_id ?? assignments.get(sid));
  if (p.type === 'user_message') instruction(s,a,p.message);
  if (p.type === 'message' && p.role === 'user') instruction(s,a,p.content?.map(x=>x.text).join(' '));
  if (j.type === 'session_meta' || j.type === 'turn_context') { if (p.cwd) { a.cwd = p.cwd; s.project = where(p.cwd); if (p.source === 'exec' && !s.title) s.title = short(`${basename(dirname(p.cwd))} · ${s.project}`, 40); } if (p.source === 'exec' || s.parent) a.exec = true; return; }
  if (p.type === 'custom_tool_call' || p.type === 'function_call') {
    let input = p.input ?? p.arguments; if (p.type === 'function_call') { try { input = JSON.parse(input); } catch {} }
    start(a, at, p.call_id, p.name, input);
  } else if (/_call_output$/.test(p.type ?? '')) end(a, at, p.call_id);
  else if (p.type === 'reasoning') rest(a, at, '생각하는 중');
  else if (p.type === 'task_started') a.open.clear(), touch(a, at, { status: 'think', action: '새 지시를 읽는 중' });
  else if (p.type === 'task_complete') finish(a, at);
  else if (p.type === 'turn_aborted') finish(a, at, '멈춤');
  else if (p.type === 'message' && p.role === 'assistant') { const t = p.content?.map((x) => x.text ?? '').join(' '); if (t?.trim()) { rest(a, at, '말하는 중'); note(a, at, `“${short(t, 110)}”`); } }
};

// ---- 기록 파일 따라 읽기 ----
const pump = (path) => {
  let size; try { const s = statSync(path); if (!s.isFile()) return; size = s.size; } catch { return; }
  let st = files.get(path);
  if (!st) {
    st = { pos: Math.max(0, size - TAIL), rest: Buffer.alloc(0), skip: size > TAIL };
    files.set(path, st);
    if (st.pos) { // 맨 앞 줄에 작업 폴더가 있다
      const b = Buffer.alloc(Math.min(size,1e6)); const fd = openSync(path,'r');
      const n = readSync(fd,b,0,b.length,0); closeSync(fd);
      const codex = path.startsWith(CODEX);
      for (const line of b.toString('utf8',0,n).split('\n')) {
        try {
          const row = JSON.parse(line);
          if (codex && (row.type==='session_meta'||row.payload?.type==='user_message'||row.payload?.role==='user')) readCodex(path,row);
          if (!codex && row.type==='user' && !row.isMeta && basename(path)!=='journal.jsonl') {
            const a=claudeAgent(path), content=row.message?.content;
            a.cwd=row.cwd;
            if(a.main)instruction(sessions.get(a.session),a,typeof content==='string'?content:content?.find(x=>x.type==='text')?.text);
          }
        } catch {}
      }
    }
  }
  if (size < st.pos) { st.pos = 0; st.rest = Buffer.alloc(0); st.skip = false; }
  if (size === st.pos) return;
  let fd; try { fd = openSync(path, 'r'); } catch { return; }
  try {
    while (st.pos < size) {
      const buf = Buffer.alloc(Math.min(size - st.pos, 4e6));
      const n = readSync(fd, buf, 0, buf.length, st.pos); if (!n) break;
      st.pos += n;
      let data = Buffer.concat([st.rest, buf.subarray(0, n)]); let nl;
      while ((nl = data.indexOf(10)) >= 0) {
        const line = data.subarray(0, nl); data = data.subarray(nl + 1);
        if (st.skip) { st.skip = false; continue; }
        const head = line.subarray(0, 40).toString('latin1');
        if (!line.length || line.length > 6e6 || head.includes('"type":"api-request') || head.includes('"type":"data-flow')) continue;
        try { const j = JSON.parse(line.toString('utf8')); path.startsWith(CODEX) ? readCodex(path, j) : readClaude(path, j); } catch (e) { if (process.env.DEBUG) console.error(basename(path), e.message); }
      }
      // 줄바꿈 없이 끝없이 이어지는 줄은 모으지 않고 다음 줄까지 건너뛴다
      if (data.length > 9e6) { st.skip = true; data = Buffer.alloc(0); }
      st.rest = Buffer.from(data);
    }
  } finally { closeSync(fd); }
};
const wanted = (p) => p.endsWith('.jsonl') && !p.includes('/tool-results/');
const walk = (dir, depth, found = []) => {
  let list; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return found; }
  for (const e of list) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0) walk(p, depth - 1, found); } else if (wanted(p)) { try { const m = statSync(p).mtimeMs; if (Date.now() - m < FRESH) found.push([m, p]); } catch {} }
  }
  return found;
};
const timers = new Map();
for (const root of [CLAUDE, CODEX]) {
  if (!existsSync(root)) continue;
  for (const [, p] of walk(root, 6).sort((x, y) => x[0] - y[0])) { try { pump(p); } catch (e) { console.error(basename(p), e.message); } }
  watch(root, { recursive: true }, (_, name) => {
    if (!name || !wanted(name)) return;
    const p = join(root, name);
    if (!timers.has(p)) timers.set(p, setTimeout(() => { timers.delete(p); try { pump(p); } catch (e) { console.error(basename(p), e.message); } }, 60));
  });
}
booting = false;
// 맥은 열어 둔 채 쓰는 파일의 변화를 닫을 때에야 알려 준다(코덱스가 그렇다). 따라 읽는 파일은 크기를 직접 본다.
setInterval(() => { const old = Date.now() - KEEP; for (const [p, st] of files) { if ((st.seen ?? Infinity) < old) continue; try { const m = statSync(p); st.seen = m.mtimeMs; if (m.size !== st.pos) pump(p); } catch (e) { if (e.code === 'ENOENT') files.delete(p); else console.error(basename(p), e.message); } } }, 500);
setInterval(() => execFile('find', [CLAUDE, CODEX].filter(existsSync).concat('-name', '*.jsonl', '-mmin', '-15'), { maxBuffer: 4e6 }, (_, out) => {
  for (const p of String(out).split('\n').filter(wanted)) { const st = files.get(p); if (st) st.seen = Date.now(); else { try { pump(p); } catch (e) { console.error(basename(p), e.message); } } }
}), 15e3);
dirty = { sessions: new Set(), agents: new Set(), log: [], pulse: [], effects: [] };
log.sort((x, y) => x.at - y.at); log.splice(0, log.findIndex((l) => Date.now() - l.at < FRESH) < 0 ? log.length : log.findIndex((l) => Date.now() - l.at < FRESH));

const drop = (gone) => { if (gone.length) for (const c of clients) c.write(`event: gone\ndata: ${JSON.stringify(gone)}\n\n`); };
const sweep = () => {
  const now = Date.now(); const gone = [];
  const held = (a) => (a.status === 'work' && live(a.open).length > 0) || live(a.back).length > 0;
  for (const a of agents.values()) {
    if (held(a)) continue;
    if ((a.status === 'work' || a.status === 'think') && now - a.at > 10 * 60e3) { a.open.clear(); touch(a, a.at, { status: 'idle', action: '쉬는 중' }); }
    if (!a.main && (a.status === 'done' ? now - a.at > 26e3 : now - a.at > 6 * 60e3)) { agents.delete(a.id); gone.push(a.id); }
  }
  for (const s of sessions.values()) if (now - s.at > KEEP && ![...agents.values()].some((a) => a.session === s.id && held(a))) {
    for (const a of agents.values()) if (a.session === s.id) { agents.delete(a.id); gone.push(a.id); }
    s.tiles.forEach((t) => forget(t.key)); sessions.delete(s.id); gone.push(s.id);
  }
  drop(gone);
};
sweep(); setInterval(sweep, 5000);

// ---- 미리보기 ----
// 맥 화면 전체를 찍은 그림에는 다른 창이 함께 찍히므로 보여 주지 않는다
let desk = 0;
execFile('osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("AppKit"); const f = $.NSScreen.mainScreen.frame.size; f.width / f.height'], { timeout: 8e3 }, (e, out) => { desk = Number(out) || 0; });
const wholeScreen = (path) => new Promise((ok) => execFile('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', path], { timeout: 8e3 }, (e, out) => {
  const [w, h] = [...String(out).matchAll(/pixel\w+: (\d+)/g)].map((m) => Number(m[1])); ok(!!desk && w >= 1000 && Math.abs(w / h - desk) < 0.006);
}));
const thumb = (path, mtime, key) => new Promise((ok, no) => {
  const out = join(THUMBS, `${id(path + mtime)}.jpg`);
  if (!thumbs.has(key)) thumbs.set(key, new Set()); thumbs.get(key).add(out);
  if (existsSync(out)) return ok(out);
  const done = (e) => (e || !existsSync(out) ? no(e ?? new Error('no thumb')) : ok(out));
  if (VID.has(extname(path).toLowerCase())) execFile('ffmpeg', ['-v', 'error', '-ss', '0.5', '-i', path, '-frames:v', '1', '-vf', 'scale=960:-2', '-y', out], { timeout: 15e3 }, done);
  else execFile('sips', ['-s', 'format', 'jpeg', '-Z', '1080', path, '--out', out], { timeout: 15e3 }, done);
});

// 글 파일은 방금 고친 자리를 앞뒤 줄과 함께, 고친 적이 없으면 끝부분을 보여 준다
const ROWS = 40;
const clean = (l) => mask(l.trimEnd().slice(0, 600).replaceAll(HOME, '~')).slice(0, 120);
const tileOf = (key) => { for (const s of sessions.values()) { const t = s.tiles.find((x) => x.key === key); if (t) return t; } return undefined; };
// 깨진 글은 칸으로 쓰지 않는다. 멀쩡한 글과 코드는 낱말이 절반쯤이고 낯선 글자가 거의 없다
const READABLE = /[\x20-\x7e가-힣ㄱ-ㆎᄀ-ᇿ぀-ヿ一-鿿＀-￯\u2000-\u206f\u2100-\u27bf\u3000-\u303f\u00a0-\u00ff]|\p{Emoji}/u;
const garbled = (rows) => {
  const text = rows.join('\n'); const all = [...text.replace(/\s/g, '')]; if (all.length < 80) return false;
  const words = (text.match(/[A-Za-z]{3,}|\d{2,}|[가-힣]{2,}|[぀-ヿ一-鿿]{2,}/g) || []).join('').length;
  return words / all.length < .3 || all.filter((x) => !READABLE.test(x)).length / all.length > .05;
};
const textPreview = (key) => {
  const path = previews.get(key);
  if (!path) return null;
  if (secret(path)) return { hidden: true };
  const edit = tileOf(key)?.edit; const st = isFile(path) ? statSync(path) : null;
  if (!TXT.has(extname(path).toLowerCase())) return {};
  if (edit?.text.trim()) {
    if (/PRIVATE KEY|BEGIN CERTIFICATE/.test(edit.text)) return { hidden: true };
    const fresh = edit.text.replace(/^\n+|\s+$/g, ''); let before = []; let after = [];
    if (st && st.size < 1e6) { const all = readFileSync(path, 'utf8'); const i = all.indexOf(fresh); if (i >= 0) { before = all.slice(0, i).split('\n').slice(-26); after = all.slice(i + fresh.length).split('\n').slice(0, 18); if (before.length && !before.at(-1).trim()) before.pop(); if (!after[0]?.trim()) after.shift(); } }
    if (/PRIVATE KEY|BEGIN CERTIFICATE/.test([...before, ...after].join('\n'))) return { hidden: true };
    const mine = fresh.split('\n').map(clean); const top = mine.slice(-ROWS + 8); const head = before.map(clean);
    return { rows: [...head, ...top, ...after.map(clean)], first: head.length, count: top.length, at: edit.at };
  }
  if (!st) return {};
  const b = Buffer.alloc(Math.min(st.size, 9000)); const fd = openSync(path, 'r'); readSync(fd, b, 0, b.length, Math.max(0, st.size - b.length)); closeSync(fd);
  if (/PRIVATE KEY|BEGIN CERTIFICATE/.test(b.toString('latin1'))) return { hidden: true };
  const rows = b.toString('utf8').split('\n').slice(st.size > 9000 ? 1 : 0).map(clean).filter(Boolean).slice(-ROWS);
  return garbled(rows) ? {} : { rows };
};
const everything = () => ({ sessions: [...sessions.values()].map(viewSession), agents: [...agents.values()].map(viewAgent), log: log.slice(-60) });
const firstPage = (html) => {
  const now = Date.now(); const texts = {};
  for (const s of sessions.values()) if (now - s.at < KEEP) for (const t of s.tiles.slice(-6)) if (t.path && !mediaType(t.path)) { try { texts[`${t.key}?r=${t.rev}`] = textPreview(t.key); } catch {} }
  return html.replace('/*자료*/', () => `BOOT=${JSON.stringify({ ...everything(), texts }).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, ' ')}`);
};

const LOCAL = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const send = (res, code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': res.getHeader('cache-control') ?? 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' }); res.end(body); };
// 화면 파일이 바뀐 판. 켜 둔 창은 이 값이 달라지면 스스로 새로 읽는다
const EDITION = String(Math.max(...readdirSync(PUBLIC).map((f) => statSync(join(PUBLIC, f)).mtimeMs)));
const handle = async (req, res) => {
  // 이 맥의 브라우저에서 직접 연 화면만 받는다
  if (!LOCAL.has(req.headers.host)) return send(res, 403, 'text/plain', 'local only');
  const { origin, 'sec-fetch-site': site, 'sec-fetch-mode': mode } = req.headers;
  const outside = (origin && !LOCAL.has(origin.replace(/^http:\/\//, ''))) || (site && site !== 'same-origin' && site !== 'none');
  if (outside && !(req.method === 'GET' && mode === 'navigate' && req.url === '/')) return send(res, 403, 'text/plain', 'local only');
  let url; try { url = new URL(`http://${req.headers.host}${req.url}`); } catch { return send(res, 400, 'text/plain', 'bad url'); }
  if(url.pathname.startsWith('/desk/'))return proxyDesk(req,res,url);
  if(req.method==='GET'&&url.pathname.startsWith('/output/'))return serveOutput(req,res,url);
  if(req.method==='POST'&&url.pathname==='/request'&&req.headers['x-agent-canvas']==='1')return leaveMessage(req,res);
  if (req.method === 'POST' && url.pathname === '/say' && req.headers['x-agent-canvas'] === '1') {
    let body = ''; for await (const c of req) { body += c; if (body.length > 20e3) return send(res, 413, 'text/plain', 'too big'); }
    let b; try { b = JSON.parse(body); } catch { b = null; } if (!b || typeof b !== 'object') return send(res, 400, 'text/plain', 'json');
    const who = short(b.who || 'GPT', 26); const sid = `say-${id(b.room || who)}`; const at = Date.now();
    const s = session(sid, 'gpt'); s.title = short(b.room || who, 40); s.project = b.project ? short(b.project, 30) : '';
    const a = agent(`${sid}-${id(who)}`, { session: sid, kind: 'gpt', name: who, main: true });
    const tile = b.file ? place(a, at, { type: 'file', label: basename(b.file), path: resolve(b.file) }) : b.on ? place(a, at, { type: 'web', label: short(b.on, 40), line: b.do }) : null;
    touch(a, at, { status: ['work', 'think', 'idle', 'done'].includes(b.status) ? b.status : 'work', action: short(b.do || '작업하는 중', 44), tile: tile?.key ?? a.tile });
    if (tile && b.file) watchOutput(sid,tile.key,resolve(b.file),at);
    if (tile) { tile.rev += 1; dirty.pulse.push({ agent: a.id, tile: tile.key }); }
    note(a, at, tile ? `${tile.label} · ${a.action}` : a.action);
    return send(res, 200, 'application/json', '{"ok":true}');
  }
  if (req.method !== 'GET') return send(res, 405, 'text/plain', 'GET only');
  if (url.pathname === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(`event: all\ndata: ${JSON.stringify(everything())}\n\n`);
    res.write(`event: edition\ndata: ${EDITION}\n\n`);
    clients.add(res); const beat = setInterval(() => res.write(': \n\n'), 15e3);
    req.on('close', () => { clients.delete(res); clearInterval(beat); });
    return undefined;
  }
  if (url.pathname.startsWith('/preview/')) {
    const path = previews.get(url.pathname.slice(9)); const ext = path && extname(path).toLowerCase();
    if (!path) return send(res, 404, 'application/json', '{}');
    try {
      if (!mediaType(path)) return send(res, 200, 'application/json', JSON.stringify(textPreview(url.pathname.slice(9))));
      if (secret(path)) return send(res, 200, 'application/json', '{"hidden":true}');
      const st = statSync(path);
      if (!st.isFile()) return send(res, 200, 'application/json', '{}');
      if (IMG.has(ext) && await wholeScreen(path)) return send(res, 200, 'application/json', '{"hidden":true}');
      return send(res, 200, 'image/jpeg', readFileSync(await thumb(path, st.mtimeMs, url.pathname.slice(9))));
    } catch { return send(res, 200, 'application/json', '{}'); }
  }
  const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const type = { 'core.js':'text/javascript','layout.js':'text/javascript','cursor.js':'text/javascript','camera.js':'text/javascript','desk.css':'text/css','desk.js':'text/javascript','history.js':'text/javascript','index.html': 'text/html; charset=utf-8', 'PretendardVariable.woff2': 'font/woff2' }[name];
  if (!type) return send(res, 404, 'text/plain', 'not found');
  const body = readFileSync(join(PUBLIC, name));
  if (type === 'font/woff2') res.setHeader('cache-control', 'max-age=31536000, immutable');
  return send(res, 200, type, name === 'index.html' ? firstPage(body.toString('utf8')) : body);
};
// 요청 하나가 잘못돼도 화면 전체가 꺼지지 않게 한다
createServer((req, res) => handle(req, res).catch((e) => { console.error(req.method, e.message); if (!res.headersSent) send(res, 500, 'text/plain', 'error'); else res.end(); })).on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `${PORT} 포트를 이미 쓰고 있어요. 작업 화면이 켜져 있는지 http://127.0.0.1:${PORT} 에서 확인해 주세요.` : e.message); process.exit(1); }).listen(PORT, '127.0.0.1', () => console.log(`작업 화면 http://127.0.0.1:${PORT}  (작업 ${sessions.size}개, 작업자 ${agents.size}명)`));

const proxyDesk = (req,res,url) => {
  const path = url.pathname.slice(5);
  const get = req.method==='GET' && /^\/(state|events|frame\/[\w.%-]+)$/.test(path);
  const post = req.method==='POST' && req.headers['x-agent-canvas']==='1' && /^\/(do|ask|ask\/[\w.%-]+\/(open|done)|connect)$/.test(path);
  if(!get&&!post)return send(res,405,'text/plain','unsupported');
  const upstream = request({
    socketPath:join(process.env.DESK_HOME || join(HOME,'.desk'),'desk.sock'),
    method:req.method,path,headers:{'content-type':'application/json'}
  },reply=>{
    res.writeHead(reply.statusCode,{'content-type':reply.headers['content-type']||'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});
    reply.on('error',()=>res.destroy()).pipe(res);
  });
  upstream.on('error',()=>{
    if(res.headersSent || res.destroyed)return res.destroy();
    const offline={chrome:{on:false,why:'크롬 화면 서비스에 연결할 수 없어요.'},rooms:[],asks:[]};
    send(res,path==='/state'?200:503,'application/json',JSON.stringify(offline));
  });
  res.on('close',()=>upstream.destroy());
  req.pipe(upstream);
};
const roomNumber = s => nameOf(s).match(/^(\d+)(?!\d)/)?.[1];
const leaveMessage = async(req,res)=>{
  let data='';
  req.setEncoding('utf8');
  for await(const part of req){data+=part;if(data.length>4096)return send(res,413,'text/plain','too big')}
  let body;
  try{body=JSON.parse(data)}catch{}
  const s=sessions.get(body?.id), number=s&&roomNumber(s), text=body?.text;
  if(!number||typeof text!=='string'||!text.trim()||/[\r\n\0]/.test(text)||text.length>500)return send(res,400,'text/plain','invalid');
  execFile('hq',[number,'부탁',text.trim()],{timeout:10000,env:{...process.env,PATH:process.env.PATH+':'+join(HOME,'.local/bin')}},err=>{
    send(res,err?502:200,'application/json',JSON.stringify({ok:!err}));
  });
};
const recipient = (name,input) => {
  if(name==='SendMessage')return input?.recipient ?? input?.to;
  if(!['exec_command','exec','shell','Bash'].includes(name))return;
  const cmd=String(input?.command??input?.cmd??input);
  const match=cmd.match(/(?:^|[;&\n`]|cmd:\s*["'])\s*(?:[~\w./-]+\/)?(?:hq\s+(\d+)\s+부탁|codex\s+queue\s+(?:--(?:session|thread)(?:-id)?[= ]+)?["']?([\w.-]+)|agent-run\s+["']?([^"'\s]+))/);
  return match?.[1]??match?.[2]??(match?.[3]&&basename(match[3],'.md'));
};
const routeMessage = (from,target) => {
  if(!target)return;
  const ids=new Set();
  for(const s of sessions.values())if([s.id,s.title,roomNumber(s)].includes(target))ids.add(s.id);
  for(const a of agents.values())if([a.id,a.name].includes(target))ids.add(a.session);
  const [to]=ids;
  if(ids.size===1&&from!==to)dirty.effects.push({from,to});
};

const watchOutput=(session,key,path,at)=>{
  if(!path||!mediaType(path)||secret(path))return;
  pending.set(key,{session,key,path,at});
};
setInterval(()=>{
  const now=Date.now();
  for(const [key,item] of pending){
    if(now-item.at>HELD||previews.get(key)!==item.path||foreign(item.path)){pending.delete(key);continue}
    let st;try{st=statSync(item.path)}catch{continue}
    if(!st.isFile()||!st.size||st.mtimeMs<item.at-1000)continue;
    if(st.size!==item.size||st.mtimeMs!==item.rev){Object.assign(item,{size:st.size,rev:st.mtimeMs,since:now});continue}
    if(now-item.since<2000)continue;
    pending.delete(key);
    const {session,path,rev}=item;
    if(secret(path)||ready.get(key)===rev)continue;
    const video=mediaType(path).startsWith('video');
    Promise.resolve(video?false:wholeScreen(path)).then(hidden=>{
      if(hidden||secret(path)||previews.get(key)!==path)return;
      ready.set(key,rev);
      dirty.effects.push({session,key,rev,video,label:short(basename(path),60)});
    });
  }
},250);
const serveOutput=async(req,res,url)=>{
  const key=url.pathname.slice(8),path=previews.get(key),rev=ready.get(key);
  const deny=()=>send(res,404,'text/plain','unavailable');
  if(!path||!rev||String(rev)!==url.searchParams.get('r')||secret(path))return deny();
  const type=mediaType(path);
  if(type.startsWith('image')&&await wholeScreen(path))return deny();
  let st;try{st=statSync(path)}catch{return deny()}
  if(secret(path)||st.mtimeMs!==rev||!st.isFile())return deny();
  const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  const start=Number(range?.[1]||0),end=Math.min(st.size-1,Number(range?.[2]||st.size-1));
  if(start>end)return send(res,416,'text/plain','range');
  res.writeHead(range?206:200,{'content-type':type,'cache-control':'no-store','x-content-type-options':'nosniff','accept-ranges':'bytes','content-length':end-start+1,...(range?{'content-range':`bytes ${start}-${end}/${st.size}`}:{})});
  const stream=createReadStream(path,{start,end});
  stream.on('error',()=>res.destroy()).pipe(res);
  res.on('close',()=>stream.destroy());
};
