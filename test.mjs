// 작업 화면 시험: 가짜 홈 폴더에 기록을 쓰고 서버가 알아보는 상태를 확인한다. 실행: node test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const PORT = 5680; const URL_ = `http://127.0.0.1:${PORT}`;
const home = mkdtempSync(join(tmpdir(), 'agent-canvas-test-'));
const proj = join(home, '.claude/projects/-t'); const day = join(home, '.codex/sessions/2026/12/24'); const work = join(home, 'work');
for (const d of [proj, day, join(work, 'sub')]) mkdirSync(d, { recursive: true });
writeFileSync(join(home, '.codex/session_index.jsonl'), '');
const now = (ago = 0) => new Date(Date.now() - ago).toISOString();
const put = (f, ...rows) => appendFileSync(f, rows.map((r) => `${JSON.stringify({ timestamp: now(), cwd: work, ...r })}\n`).join(''));
const main = (s) => join(proj, `${s}.jsonl`);
const sub = (s, a) => { const d = join(proj, s, 'subagents/workflows/wf_1'); mkdirSync(d, { recursive: true }); return join(d, `${a}.jsonl`); };
const call = (id, input = { command: 'sleep 9' }, name = 'Bash') => ({ type: 'call-started', toolUseId: id, name, input });
const use = (id, input = { command: 'sleep 9' }, name = 'Bash') => ({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] } });
const say = (text, stop = 'tool_use', more = {}) => ({ type: 'assistant', ...more, message: { stop_reason: stop, content: [{ type: 'text', text }] } });
const think = { type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: '' }] } };
const result = (id) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
const user = (content) => ({ type: 'user', message: { content } });
const state = async () => { const c = new AbortController(); const r = await fetch(`${URL_}/events`, { signal: c.signal }); let s = ''; for await (const b of r.body) { s += Buffer.from(b).toString('utf8'); if (s.includes('\n\n')) break; } c.abort(); return JSON.parse(s.slice(s.indexOf('data: ') + 6, s.indexOf('\n\n'))); };
const who = async (id) => { await new Promise((r) => setTimeout(r, 900)); return (await state()).agents.find((a) => a.id === id); };
const tiles = async (sid) => { await new Promise((r) => setTimeout(r, 900)); return (await state()).sessions.find((s) => s.id === sid)?.tiles.map((t) => t.label); };
let server; let err = '';
const boot = async () => { server = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'server.mjs')], { env: { ...process.env, HOME: home, TMPDIR: home, DESK_HOME: home, PATH: home + ":" + process.env.PATH, PORT, DEBUG: '1' } }); server.stderr.on('data', (d) => { err += d; }); for (let i = 0; i < 60; i += 1) { try { await fetch(URL_); return; } catch { await new Promise((r) => setTimeout(r, 100)); } } throw new Error(err); };

before(async () => {
  // 켜기 전에 이미 끝난 작업자
  put(sub('old', 'agent-old'), { ...use('o1'), timestamp: now(120e3) }, { ...result('o1'), timestamp: now(119e3) });
  put(join(proj, 'old/subagents/workflows/wf_1/journal.jsonl'), { type: 'result', agentId: 'old' });
  await boot();
});
after(() => { server.kill(); rmSync(home, { recursive: true, force: true }); });

import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const post = (path, data = {}) => fetch(URL_ + path, { method:'POST', headers:{'x-agent-canvas':'1'}, body:JSON.stringify(data) });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const deskState = {at: Date.now(),chrome:{on:true},rooms:[],asks:[]};
const sockets = new Set();
let opened = '', jpg;
const daemon = createServer((req,res)=>{
  if(req.url==='/events'){
    res.writeHead(200,{'content-type':'text/event-stream'});
    sockets.add(res); res.on('close',()=>sockets.delete(res)); broadcast(); return;
  }
  if(req.url.startsWith('/frame/')&&!req.url.includes('?')){res.setHeader('content-type','image/jpeg');res.end(jpg);return}
  if(req.method==='POST')opened=req.url;
  res.end(JSON.stringify(deskState));
});
const broadcast=()=>{for(const r of sockets)r.write('data: '+JSON.stringify(deskState)+'\n\n')};
after(()=>{daemon.closeAllConnections();daemon.close()});
test('deskd 꺼짐과 연결, 헤더 검사, 열기',async()=>{
  assert.equal((await (await fetch(URL_+'/desk/state')).json()).chrome.on,false);
  await new Promise(resolve=>daemon.listen(join(home,'desk.sock'),resolve));
  assert.deepEqual(await (await fetch(URL_+'/desk/state')).json(),deskState);
  assert.equal((await fetch(URL_+'/desk/do',{method:'POST'})).status,405);
  await post('/desk/ask/a1/open');assert.equal(opened,'/ask/a1/open');
});
test('방 번호를 서버에서 확인하고 부탁을 한 인자로 전달',async()=>{
  writeFileSync(join(home,'hq'),'#!/bin/sh\nprintf "%s\\n" "$@" > "$HOME/args"\n',{mode:0o755});
  put(main('room'),{type:'custom-title',customTitle:'63 작업 화면'},use('1'));await who('room');
  assert.equal((await post('/request',{id:'a',text:'x'})).status,400);
  assert.equal((await post('/request',{id:'room',text:'확인 $(echo hello)'})).status,200);
  assert.equal(readFileSync(join(home,'args'),'utf8'),'63\n부탁\n확인 $(echo hello)\n');
});

import { existsSync } from 'node:fs';
const core=join(process.env.HOME,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright-core/index.mjs');
const chrome=process.env.CANVAS_CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
test('보드 9개, 크롬 6개, 누를 것, 확대, 되감기, 부탁, 녹화, 결과물과 쪽지', {skip:!existsSync(core)||!existsSync(chrome)}, async t=>{
  const {chromium}=await import(core);
  const instance=await chromium.launchServer({executablePath:chrome,headless:true});
  t.after(async()=>{const timeout=setTimeout(()=>instance.kill(),1000);try{await instance.close()}finally{clearTimeout(timeout)}});
  const browser=await chromium.connect(instance.wsEndpoint());
  const cdp=await browser.newBrowserCDPSession();
  const cpu=async()=> (await cdp.send('SystemInfo.getProcessInfo')).processInfo.reduce((sum,p)=>sum+p.cpuTime,0);
  const source=await browser.newPage({viewport:{width:1280,height:900}});
  await source.setContent('<style>body{background:#f5f6f7;color:#323436;font:26px sans-serif;margin:0}header{background:white;padding:24px}section{margin:60px auto;width:72%;padding:45px;background:white}p{border-top:1px solid #ddd;padding:20px}button{background:#313336;color:white;padding:15px 50px;font-size:23px}</style><header>작업실　 /　게시물</header><section><h2>새 게시물</h2><p>제목　　겨울 바다 이야기</p><p>본문　　오늘 촬영한 사진을 골랐어요.</p><p>공개 범위　　전체</p><button>공유하기</button></section>');
  jpg=await source.screenshot({type:'jpeg'});await source.close();
  deskState.rooms=Array.from({length:6},(_,i)=>({id:['winter.notes','ocean.archive','radio.day','daily.paper','music.note','story.room'][i],who:'작업자 '+(i+1),status:'work',doing:'게시물 확인 중',at:Date.now(),since:Date.now(),host:'example.org',title:'새 게시물',w:1280,h:900,frame:1,cursor:{x:240+80*i,y:200+i*65,press:0}}));
  deskState.asks=[{id:'a2',kind:'web',title:'연결 허용',press:'Authorize → Allow Access',who:'작업실',at:Date.now(),until:Date.now()+240000,open:false}];
  const jobs=Array.from({length:8},(_,i)=>({who:'작업자 '+(i+1),room:(70+i)+' '+['사진 정리','영상 자막','게시 일정','원고 편집','자료 조사','시안 검토','음성 확인','앱 점검','화면 테스트'][i],on:'example.org',do:'자료 확인 중'}));
  await Promise.all(jobs.map(job=>post('/say',job)));await wait(200);
  const errors=[];
  const measure=async baseline=>{
    const page=await (await browser.newContext({viewport:{width:1440,height:900}})).newPage();
    page.setDefaultTimeout(3500);page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
    if(baseline)await page.route(URL_+'/',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:execFileSync('git',['show','fbd30ef:public/index.html'])}));
    await page.goto(URL_);await page.waitForSelector('.board');await wait(700);
    assert.equal(await page.locator('.board:not(.room)').count(),9);
    if(!baseline)await page.waitForSelector('.room');
    const timer=setInterval(()=>{
      for(const r of deskState.rooms){r.cursor.x=(r.cursor.x+30)%950;r.frame++}
      broadcast();
    },250);
    t.after(()=>clearInterval(timer));
    const drawn=()=>page.evaluate(()=>typeof painted==='number'?painted:0),first=await drawn();
    const start=await cpu(),at=performance.now();
    const fps=await page.evaluate(()=>new Promise(resolve=>{
      const t=performance.now();let n=0;
      const frame=now=>{n++;if(now-t<3000)requestAnimationFrame(frame);else resolve(n*1000/(now-t))};requestAnimationFrame(frame);
    }));
    clearInterval(timer);
    const usage=(await cpu()-start)*100000/(performance.now()-at);
    console.log({baseline,usage,fps,agents:await page.evaluate(()=>C.size),drawn:(await drawn()-first)*1000/(performance.now()-at)});
    if(baseline)await page.close();
    return {page,usage};
  };
  const before=process.env.CANVAS_SHOTS&&await measure(true),{page,usage}=await measure(false);
  if(before)console.log('CPU 증감',usage-before.usage);
  const run=fn=>page.evaluate(fn);
  assert.equal(await page.locator('.room:not(.idle)').count(),6);
  await page.waitForFunction(()=>document.querySelector('.shot canvas')?.width===1280);
  await page.click('.ask button');await page.mouse.move(0,0);await wait(100);assert.equal(opened,'/ask/a2/open');
  deskState.rooms[0].cursor={x:640,y:450,press:1};broadcast();
  await page.waitForSelector('.ring');await wait(700);
  const off=await run(()=>{ // 커서가 가려는 곳과 크롬 그림 속 실제 자리(가운데)의 차이
    const c=C.get('room:winter.notes'),i=B.get('room:winter.notes').img.getBoundingClientRect(),s=stage.getBoundingClientRect();
    return Math.hypot(view.x+c.tx*view.k+s.x-i.x-i.width/2,view.y+c.ty*view.k+s.y-i.y-i.height/2);
  });
  assert.ok(off<3,'커서 자리 차이 '+off);
  deskState.rooms[5].status='idle';broadcast();await page.waitForSelector('.room.idle');
  for(const [width,height] of [[1800,1095],[390,844],[1440,900]]){
    await page.setViewportSize({width,height});await wait(700);
    if(process.env.CANVAS_SHOTS)await page.screenshot({path:'public/desk-'+width+'.png'});
    assert.ok(await run(()=>document.documentElement.scrollWidth<=innerWidth));
    if(width>390)await t.test(width+' 판의 네 변 여백 8% 이내',async()=>assert.ok(await run(()=>{
      const stageBox=stage.getBoundingClientRect();
      const boxes=[...world.querySelectorAll('.board')].map(e=>e.getBoundingClientRect());
      return boxes.length===15&&['left','right','top','bottom'].every((key,i)=>{
        const edge=(i%2?Math.max:Math.min)(...boxes.map(b=>b[key]));
        return Math.abs(edge-stageBox[key])/(i<2?stageBox.width:stageBox.height)<=.08;
      });
    })));
    if(width>390)assert.ok(await run(()=>document.body.scrollHeight<=innerHeight));
    else assert.ok(await run(()=>{
      const y=(q,f)=>f(...[...document.querySelectorAll(q)].map(e=>e.getBoundingClientRect().top));
      return y('.room:not(.idle)',Math.max)<y('.board:not(.room)',Math.min)&&y('.board',Math.max)<list.getBoundingClientRect().top;
    }));
    if(width>390)await t.test(width+' 판의 빈 띠 8% 이내, 프레임 안 빈틈 2% 이내',async()=>{
      const {band,holes}=await run(()=>{
        const box=[...B.values()].map(b=>b.el.getBoundingClientRect()),top=Math.min(...box.map(b=>b.top)),end=Math.max(...box.map(b=>b.bottom));
        let empty=0;for(let y=top;y<end;y++)if(!box.some(b=>b.top<=y&&b.bottom>=y))empty++;
        const holes=Math.max(...[...B.values()].filter(b=>!b.room).map(b=>1-[...b.tiles.values()].reduce((s,o)=>s+o.w*o.h,0)/(b.w*(b.h-22))));
        return{band:empty/stage.clientHeight,holes};
      });
      console.log({width,band,holes});assert.ok(band<=.08,'빈 띠 '+band);assert.ok(holes<=.02,'프레임 안 빈틈 '+holes);
    });
  }
  await page.locator('.room').first().dblclick();await wait(1400);
  assert.equal(await run(()=>focus),'room:winter.notes');
  assert.ok(await run(()=>B.get(focus).img.getBoundingClientRect().width>650));
  await page.keyboard.press('ArrowRight');assert.equal(await run(()=>focus),'room:ocean.archive');
  await page.keyboard.press('Escape');assert.equal(await run(()=>focus),null);
  await page.locator('.room').first().dblclick();assert.ok(await run(()=>!!focus));
  await page.keyboard.press('0');assert.equal(await run(()=>focus),null);
  await wait(1300);assert.ok(await run(()=>view.k===1&&view.x===0));
  await page.keyboard.press('r');await page.keyboard.press('2');
  assert.ok(await run(()=>getComputedStyle(document.querySelector('.shot canvas')).filter.includes('blur')&&document.body.classList.contains('vertical')));
  await page.keyboard.press('r');
  await run(()=>{slider.value=3598000;slider.dispatchEvent(new Event('input'))});
  assert.ok(await run(()=>replaying&&form.hidden&&[...B.values()].find(b=>b.room).src.startsWith('blob:')));
  assert.ok(await run(()=>timeline.filter(e=>e.kind==='frame').length===6));
  assert.equal(await run(()=>document.querySelector('.ask button').disabled),true);
  await page.click('#speed');await page.click('#play');assert.equal(await run(()=>rate),8);
  await page.click('#now');assert.ok(await run(()=>!replaying));
  await page.locator('.board',{hasText:jobs[0].room}).dblclick();await wait(1300);await page.fill('form input','글 확인');await page.click('form button');
  await page.waitForSelector('.sent');assert.equal(readFileSync(join(home,'args'),'utf8'),'70\n부탁\n글 확인\n');
  await page.keyboard.press('Escape');
  const path=join(work,'sample.jpg');
  put(main('room'),use('send',{command:'hq 70 부탁 "점검"'}),result('send'));
  await page.waitForFunction(()=>document.querySelector('.trail'));
  const video=join(work,'sample.mp4'),hidden=join(work,'secret.jpg');
  execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=gray:s=320x200:d=1','-c:v','libx264','-pix_fmt','yuv420p',video]);
  await post('/say',{...jobs[1],file:video});
  writeFileSync(hidden,jpg);await post('/say',{...jobs[2],file:hidden});
  put(main('room'),use('m1',{recipient:jobs[0].who},'SendMessage'),result('m1'),
    use('m2',{command:'codex queue room-missing'}),result('m2'),
    use('m3',{command:'codex queue room'}),result('m3'),
    use('m4',{command:'agent-run /tmp/70.md'}),result('m4'),
    use('m5',{command:'codex queue 70'}),result('m5'));
  writeFileSync(path,jpg);await post('/say',{...jobs[0],file:path});
  await wait(1000);assert.equal(await page.locator('.pop').count(),0);
  await page.waitForSelector('.pop img');assert.ok(await page.waitForSelector('.pop .trace',{state:'attached'}));await page.click('.pop img');await page.waitForSelector('dialog img');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>{const video=document.querySelector('.pop video');return video?.muted&&!video.paused&&video.currentTime>0});
  assert.equal(await page.locator('.pop img').count(),1);
  const routes=await run(()=>timeline.filter(e=>e.kind==='update').flatMap(e=>JSON.parse(e.json).effects||[]).filter(e=>e.to));
  assert.equal(routes.length,4);assert.ok(routes.every(e=>e.from==='room'&&e.to===routes[0].to));
  assert.ok(await run(()=>document.querySelector('nav .mark')?.title));
  await t.test('누를 것 1·2·3·5건 높이와 다음 페이지',async()=>{
  assert.deepEqual(await run(()=>{
    const rows=Array.from({length:5},(_,i)=>({...currentDesk.asks[0],id:'test'+i}));
    return [1,2,3,5].map(n=>{
      drawAsks(rows.slice(0,n));
      return [$('#asks').offsetHeight,$('#asks .more')?.textContent];
    });
  }),[[48,undefined],[96,undefined],[144,undefined],[144,'+2']]);
  assert.deepEqual(await run(()=>{more.click();const count=asks.size;more.click();return [count,asks.size]}),[2,3]);
  });
  await t.test('맡은 보드 뒤에 선을 긋고 끝나면 이름표 변경',async()=>assert.ok(await run(()=>{
    const [parent,id]=slots;
    const worker=people(id)[0];
    take({sessions:[{...S.get(id),parent}],agents:[{...worker,status:'done',at:Date.now()}],log:[]});
    const board=B.get(id);
    return board.wire?.isConnected&&board.el.classList.contains('finished')&&C.get(worker.id).n.textContent==='끝'&&getComputedStyle(board.wire).stroke==='rgb(255, 255, 255)'&&getComputedStyle(board.el.querySelector('.check')).display==='block';
  })));
  await t.test('끝난 뒤 25초에 보드와 연결선 제거',async()=>{
    const child=await run(()=>{
      const id=slots[1],a=people(id)[0];
      a.at-=25001;retire();return id;
    });
    await page.waitForFunction(id=>!B.has(id)&&![...world.querySelectorAll('.wire')].some(w=>w.child===id),child);
  });
  await t.test('하위 에이전트는 맡긴 프레임 안에서 작은 커서로 일하고, 이름표가 서로 겹치지 않음',async()=>{
    const kids=['표지 고르기','자막 넣기','말투 검수'];
    kids.forEach((name,i)=>{
      const file=sub('room','agent-kid'+i);writeFileSync(file.replace('.jsonl','.meta.json'),JSON.stringify({description:name}));
      writeFileSync(join(work,'kid'+i+'.js'),Array.from({length:20},(_,n)=>'let v'+n+' = '+n+';').join('\n'));
      put(file,use('k'+i,{file_path:join(work,'kid'+i+'.js')},'Read'));
    });
    await page.waitForFunction(()=>[0,1,2].every(i=>C.get('agent-kid'+i)?.fid==='room'));await wait(1200);
    assert.deepEqual(await run(()=>({frames:[...B.keys()].filter(k=>k.startsWith('agent-')).length,small:[...document.querySelectorAll('.cur.sub')].length,crew:people('room').length})),{frames:0,small:3,crew:4});
    const hidden=await run(()=>{const box=[...C.values()].filter(c=>c.box&&c.st!=='idle').map(c=>c.box);let bad=0;box.forEach((a,i)=>box.slice(i+1).forEach(b=>{if(over(a,b)>a[2]*a[3]*.3)bad++}));return bad});
    assert.equal(hidden,0);
    await run(()=>{toggle('list');toggle('feed')});await wait(2200);
    const under=await run(()=>{const l=$('#list').getBoundingClientRect(),f=$('#feed').getBoundingClientRect(),s=stage.getBoundingClientRect();return [...C.values()].filter(c=>c.box&&c.st!=='idle'&&(s.x+c.box[0]<l.right-4||s.x+c.box[0]+c.box[2]>f.left+4)).map(c=>c.n.textContent)});
    assert.deepEqual(under,[]);await run(()=>{toggle('list');toggle('feed')});await wait(300); // 편 판 밑으로 이름표가 들어가지 않는다
  });
  await t.test('짧은 코드의 긴 줄은 줄을 바꾸고, 줄끼리 겹치지 않음',async()=>{
    writeFileSync(join(work,'short.sh'),'export CANVAS_CHROME="'+'/very/long/folder/name'.repeat(8)+'"\nnode --test "$@" test.mjs | grep -v "^#"');
    put(main('room'),use('short',{file_path:join(work,'short.sh')},'Read'));
    await page.waitForFunction(()=>[...document.querySelectorAll('.wrap')].some(x=>x.textContent.includes('CANVAS_CHROME')));
    const tops=await run(()=>[...[...document.querySelectorAll('.wrap')].find(x=>x.textContent.includes('CANVAS_CHROME')).children].map(x=>[x.offsetTop,x.offsetHeight,x.scrollHeight]));
    assert.ok(tops[0][1]>20&&tops[0][1]>=tops[0][2]&&tops[1][0]>=tops[0][0]+tops[0][1],JSON.stringify(tops));
  });
  await t.test('어느 프레임으로 다가가도 판 바깥 빈 곳이 보이지 않음',async()=>{
    const gaps=await run(()=>{const p=inset(),W=stage.clientWidth,H=stage.clientHeight,all=[...B.values()].filter(b=>b.w),x=Math.min(...all.map(b=>b.x)),y=Math.min(...all.map(b=>b.y)),r=Math.max(...all.map(b=>b.x+b.w)),q=Math.max(...all.map(b=>b.y+b.h));
      return all.map(b=>{const v=frameOn([b.id],2.15),wide=(r-x)*v.k>W-p.l-p.r,tall=(q-y)*v.k>H-p.t-p.b;return Math.max(wide?x*v.k+v.x-p.l:0,wide?W-p.r-(r*v.k+v.x):0,tall?y*v.k+v.y-p.t:0,tall?H-p.b-(q*v.k+v.y):0)})});
    assert.ok(gaps.length>=9&&Math.max(...gaps)<=1,JSON.stringify(gaps));
  });
  await t.test('창이 가려지면 그리기를 멈추고, 보이면 다시 그림',async()=>{
    await run(()=>{Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});
    await wait(200);const from=await run(()=>painted);await wait(900);assert.equal(await run(()=>painted),from);
    await run(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
    await page.waitForFunction(n=>painted>n+5,from);
  });
  await t.test('에이전트 색은 새로 열어도 그대로이고 저마다 다름',async()=>{
    const colors=p=>p.evaluate(()=>Object.fromEntries([...A.values()].map(a=>[a.id,C.get(a.id)?.col]))),first=await colors(page);
    const again=await page.context().newPage();await again.goto(URL_);await again.waitForSelector('.cur');await wait(500);
    const second=await colors(again);let same=0;
    for(const id in second)if(first[id]){assert.equal(second[id],first[id]);same++}
    assert.ok(same>=8);assert.ok(new Set(Object.values(first)).size>=Math.min(8,Object.keys(first).length));
    assert.ok(await again.evaluate(()=>PAL.length>=10&&PAL.length<=12&&new Set(PAL).size===PAL.length));
    await again.close();
  });
  await t.test('첫 화면이 그려질 때 프레임이 이미 있음',async()=>{
    const fresh=await page.context().newPage();
    await fresh.addInitScript(()=>{new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.name==='first-contentful-paint')window.shown={at:e.startTime,boards:document.querySelectorAll('.board:not(.room)').length}}).observe({type:'paint',buffered:true})});
    await fresh.goto(URL_);await fresh.waitForFunction(()=>window.shown);const shown=await fresh.evaluate(()=>window.shown);
    console.log('첫 그림',shown);assert.ok(shown.boards>=4);await fresh.close();
  });
  await t.test('자동 카메라가 다가가고, 손을 대면 바로 멈추고, 20초 뒤에 이어 감',async()=>{
    await page.mouse.move(700,450);await run(()=>{setMode('auto');auto.at=-1e5;auto.until=0});
    await page.waitForFunction(()=>auto.close&&view.k>1.05);
    await page.mouse.move(760,480);
    const stop=await run(()=>({k:view.k,x:view.x,still:!flight,wait:auto.until-performance.now(),rest:auto.rest}));
    assert.ok(stop.still&&stop.k>1&&stop.rest===20000&&stop.wait>18000);
    await wait(600);assert.deepEqual(await run(()=>[view.k,view.x]),[stop.k,stop.x]);
    await run(()=>{auto.until=0});await page.waitForFunction(()=>view.k===1&&!flight,null,{timeout:6000});
  });
  await t.test('전시 모드에서도 누를 것이 남고, 움직이면 돌아옴',async()=>{
    await run(()=>{touched=-1e6});await page.waitForSelector('.exhibit');await wait(500);
    assert.ok(await run(()=>{
      const button=document.querySelector('.ask button'),r=button.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return hit===button&&getComputedStyle($('#top')).opacity==='0'&&getComputedStyle($('nav')).opacity==='0'&&getComputedStyle(list).opacity==='0';
    }));
    opened='';await page.click('.ask button');await wait(150);assert.match(opened,/^\/ask\/.+\/open$/);
    await page.mouse.move(400,400);await page.waitForFunction(()=>!document.body.classList.contains('exhibit'));
  });
  await t.test('자동 카메라가 움직이는 동안의 프레임 수와 CPU',async()=>{
    await run(()=>{setMode('auto');auto.until=0;auto.at=-1e5});
    const from=await cpu(),t0=performance.now(),d0=await run(()=>painted);
    const fps=await run(()=>new Promise(done=>{const t=performance.now();let n=0;const f=now=>{n++;now-t<4000?requestAnimationFrame(f):done(n*1000/(now-t))};requestAnimationFrame(f)}));
    console.log('카메라',{fps,usage:(await cpu()-from)*100000/(performance.now()-t0),drawn:(await run(()=>painted)-d0)*1000/(performance.now()-t0)});await run(()=>setMode('all'));
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await run(()=>getComputedStyle(document.querySelector('.cur .tag')).transitionDuration),'0s');
  deskState.asks=[];broadcast();await page.waitForSelector('.ask',{state:'detached'});
  assert.equal(await run(()=>document.querySelector('#asks').offsetHeight),0);
  assert.ok(await run(()=>{
    save('frame','old',new Blob(['a']));timeline[0].at=Date.now()-3600001;trim(Date.now());
    const timeOk=Date.now()-timeline[0].at<3600000;
    save('frame','oversized',new Blob([new Uint8Array(60000001)]));return timeOk&&bytes<=60000000&&!timeline.length;
  }));
  assert.deepEqual(errors,[]);
});

test('도구가 도는 동안 뒤늦은 생각·말 줄이 와도 일하는 중', async () => {
  put(main('a'), call('1'), think, say('볼게요'), use('1'));
  assert.equal((await who('a')).status, 'work');
  put(main('a'), result('1')); assert.equal((await who('a')).status, 'think');
});
test('동시에 부른 도구 중 하나만 끝나면 계속 일하는 중', async () => {
  put(main('b'), use('1'), use('2'), result('2')); assert.equal((await who('b')).status, 'work');
  put(main('b'), result('1')); assert.equal((await who('b')).status, 'think');
});
test('끝났다는 소식 뒤에 늦게 온 줄은 되돌리지 못함', async () => {
  const f = sub('c', 'agent-c1'); put(f, use('1')); await who('agent-c1');
  put(join(proj, 'c/subagents/workflows/wf_1/journal.jsonl'), { type: 'result', agentId: 'c1' }); await who('agent-c1');
  put(f, { ...use('2', {}, 'StructuredOutput'), timestamp: now(1000) }, { ...result('2'), timestamp: now(900) });
  assert.equal((await who('agent-c1')).status, 'done');
});
test('켜기 전에 끝난 작업자는 방금 끝난 것처럼 나오지 않음', async () => { const s = await state(); assert.ok(!s.agents.some((a) => a.id === 'agent-old')); assert.ok(!s.log.some((l) => l.text.includes('끝냄') && l.agent === 'agent-old')); });
test('긴 명령은 11분이 지나도 화면에 남고 시작 시각을 알려 줌', async () => {
  put(main('d'), { ...use('1'), timestamp: now(11 * 60e3) }); put(sub('d', 'agent-d1'), { ...use('1'), timestamp: now(11 * 60e3) });
  await new Promise((r) => setTimeout(r, 5500)); const m = await who('d'); assert.equal(m.status, 'work'); assert.ok(Date.now() - m.since > 10 * 60e3); assert.equal((await who('agent-d1')).status, 'work');
});
test('중단, 오류, 코덱스 중단은 멈춘 것으로 봄', async () => {
  put(main('e'), use('1'), user([{ type: 'text', text: '[Request interrupted by user]' }])); assert.equal((await who('e')).status, 'idle');
  put(main('f'), say('API Error', 'stop_sequence', { isApiErrorMessage: true })); assert.equal((await who('f')).status, 'idle');
  const id = '01a2a7d2-333f-7ac0-aa75-c5ac3d5469dd'; const cx = join(day, `rollout-2026-12-24T20-31-40-${id}.jsonl`);
  put(cx, { type: 'session_meta', payload: { cwd: work, source: 'vscode' } }, { type: 'response_item', payload: { type: 'function_call', name: 'js', call_id: 'x', arguments: '{"title":"보기"}' } }); assert.equal((await who(id)).status, 'work');
  put(cx, { type: 'event_msg', payload: { type: 'turn_aborted' } }); assert.equal((await who(id)).status, 'idle');
});
test('뒤에서 도는 명령은 답을 마친 뒤에도 셈', async () => {
  put(main('g'), use('bg', { command: 'x', run_in_background: true }), result('bg'), say('맡겼어요', 'end_turn')); let a = await who('g'); assert.deepEqual([a.status, a.back], ['idle', 1]);
  put(main('g'), { type: 'queue-operation', operation: 'enqueue', content: '<task-notification><tool-use-id>bg</tool-use-id><status>completed</status>' }); a = await who('g'); assert.equal(a.back, 0);
});
test('로컬 명령은 새 지시가 아니고, 사진 붙인 지시는 새 지시', async () => {
  put(main('h'), say('끝', 'end_turn'), user('<command-name>/model</command-name>'), user('<local-command-stdout>ok</local-command-stdout>')); assert.equal((await who('h')).status, 'idle');
  put(main('h'), user([{ type: 'text', text: '이거 봐줘' }, { type: 'image', source: {} }])); assert.equal((await who('h')).status, 'think');
});
test('cd 로 옮긴 폴더에서 파일을 찾음', async () => {
  writeFileSync(join(work, 'sub/run.mjs'), '1'); put(main('i'), use('1', { command: `cd ${work}/sub && node run.mjs` })); assert.deepEqual(await tiles('i'), ['run.mjs']);
  put(main('i2'), use('1', { command: 'node -e "if(a.right>st.right && x > r.at) go()"' }), use('2', { command: 'echo 1 > new.txt' })); assert.deepEqual(await tiles('i2'), ['터미널', 'new.txt']);
});
test('비밀값과 비밀 파일은 나오지 않음', async () => {
  const key = `sk-ant-${'a1B2'.repeat(8)}`;
  writeFileSync(join(work, 'note.md'), `메일 someone@example.com\n전화 010-1234-5678\nkey ${key}\n`); writeFileSync(join(work, '.env'), 'TOKEN=zzz9'); symlinkSync(join(work, '.env'), join(work, 'plain.txt'));
  put(main('j'), use('1', { file_path: join(work, 'note.md') }, 'Read'), use('2', { file_path: join(work, '.env') }, 'Read'), use('3', { file_path: join(work, 'plain.txt') }, 'Read'), say(`키는 ${key} 예요 someone@example.com`));
  await tiles('j'); const s = await state(); let all = JSON.stringify(s);
  for (const x of s.sessions.find((q) => q.id === 'j').tiles) all += await (await fetch(`${URL_}/preview/${x.key}`)).text();
  for (const bad of [key, 'someone@example.com', '010-1234-5678', 'zzz9']) assert.ok(!all.includes(bad), bad);
});
test('흔한 비밀값과 개인정보 모양을 가림', async () => {
  const bad = { 'Authorization: Bearer fakeBearer1234567890': 'fakeBearer1234567890', 'SECRET_KEY=fakesecretvalue1': 'fakesecretvalue1', 'OPENAI_KEY=sk-fake-short-123': 'sk-fake-short', '비밀번호는 fakepw1234 예요': 'fakepw1234', '인증번호: 987654': '987654', '{"password" : "two words fake"}': 'words fake', 'phone 010.1234.5678': '1234.5678', 'tel +82 10-1234-5678': '1234-5678', 'rrn 900101-1234567': '1234567', 'acct 110-123-456789': '456789', '주소 부산시 해운대구 가짜로 12 3층': '가짜로 12' };
  writeFileSync(join(work, 'many.md'), Object.keys(bad).join('\n')); put(main('k'), use('1', { file_path: join(work, 'many.md') }, 'Read'), say(Object.keys(bad).slice(0, 5).join(' / ')));
  await tiles('k'); const s = await state(); const k = s.sessions.find((q) => q.id === 'k').tiles[0].key; const all = JSON.stringify(s) + await (await fetch(`${URL_}/preview/${k}`)).text();
  for (const v of Object.values(bad)) assert.ok(!all.includes(v), v);
  assert.ok((await (await fetch(`${URL_}/preview/${k}`)).json()).rows.length > 5);
});
test('고친 줄과 명령 한 줄을 보여 줄 때도 비밀값을 가림', async () => {
  const key = `sk-ant-${'c3D4'.repeat(8)}`; const file = join(work, 'edit.js'); const lines = Array.from({ length: 30 }, (_, i) => `const row${i} = ${i};`);
  writeFileSync(file, [...lines.slice(0, 20), `const apiKey = "${key}";`, 'const mail = "someone@example.com";', ...lines.slice(20)].join('\n'));
  writeFileSync(join(work, '.env.local'), 'A=1');
  put(main('q'), use('1', { file_path: file, old_string: 'x', new_string: `const apiKey = "${key}";\nconst mail = "someone@example.com";` }, 'Edit'),
    use('2', { command: 'node render.mjs --size 1080 --out done' }), use('3', { command: `curl -H "Authorization: Bearer ${key}" https://example.com/token` }), use('4', { command: 'send --to someone@example.com --tel 010-1234-5678' }),
    use('5', { file_path: join(work, '.env.local'), old_string: 'A', new_string: 'PASSWORD_LINE=zzz8' }, 'Edit'));
  await tiles('q'); const s = await state(); const mine = s.sessions.find((x) => x.id === 'q'); const all = [];
  for (const x of mine.tiles) all.push(await (await fetch(`${URL_}/preview/${x.key}`)).json());
  const text = JSON.stringify(s) + JSON.stringify(all) + await (await fetch(URL_)).text();
  for (const bad of [key, 'someone@example.com', '010-1234-5678', 'zzz8']) assert.ok(!text.includes(bad), bad);
  const edit = all.find((x) => x.count === 2); assert.equal(edit.rows[edit.first - 1], 'const row19 = 19;'); assert.equal(edit.rows[edit.first + 2], 'const row20 = 20;'); // 앞뒤 줄과 함께
  assert.ok(mine.tiles.find((x) => x.type === 'term').lines.includes('node render.mjs --size 1080 --out done'));
  assert.deepEqual(all.find((x) => x.hidden), { hidden: true });
});
test('깨져서 읽을 수 없는 글은 칸으로 보내지 않음', async () => {
  const bad = join(work, 'broken.txt'); const good = join(work, 'sentences.txt');
  writeFileSync(bad, Array.from({ length: 12 }, (_, i) => `$=-$ [^ u8ŧʉ ▤ J_B T_C%M@ ^ c+4x{${i}ɜ}~ q*;:/ )(`).join('\n'));
  writeFileSync(good, Array.from({ length: 12 }, (_, i) => `${i}번째 줄은 평범한 문장이에요. const v = ${i};`).join('\n'));
  put(main('garble'), use('g1', { file_path: bad }, 'Read'), use('g2', { file_path: good }, 'Read'));
  await tiles('garble'); const got = {}; for (const x of (await state()).sessions.find((x) => x.id === 'garble').tiles) got[x.label] = await (await fetch(`${URL_}/preview/${x.key}`)).json();
  assert.deepEqual(got['broken.txt'], {}); assert.equal(got['sentences.txt'].rows.length, 12);
});
test('숨길 파일은 이름도 내용도 안 보임', async () => {
  const names = ['개인정보.md', '계정.md'.normalize('NFD'), '응모_정보.md', 'api-key.json', 'session.json', 'dm_답장.md', 'prod.env.txt', 'entry-form-demographics.md'];
  for (const [n, f] of names.entries()) { writeFileSync(join(work, f), '내용이보임'); put(main('l'), use(`${n}`, { file_path: join(work, f) }, 'Read')); }
  await tiles('l'); const list = (await state()).sessions.find((q) => q.id === 'l').tiles; assert.ok(list.every((x) => x.label === '가린 파일'));
  for (const x of list) assert.deepEqual(await (await fetch(`${URL_}/preview/${x.key}`)).json(), { hidden: true });
});
test('예전 대화를 다시 열어도 옛 줄이 방금 한 일로 오지 않음', async () => {
  put(main('m'), ...Array.from({ length: 30 }, (_, n) => ({ ...use(`o${n}`, { command: 'old-cmd' }), timestamp: now(39 * 3600e3 - n) })), use('new', { command: 'new-cmd' }));
  await who('m'); const l = (await state()).log.filter((x) => x.agent === 'm'); assert.equal(l.length, 1); assert.match(l[0].text, /new-cmd/);
});
test('직접 붙인 제목을 먼저 쓰고, 제목이 없으면 폴더 이름', async () => {
  put(main('n'), { type: 'ai-title', aiTitle: '자동 제목' }, { type: 'custom-title', customTitle: '내가 붙인 제목' }, { type: 'ai-title', aiTitle: '또 자동' }, use('1')); await who('n');
  const s = await state(); assert.equal(s.sessions.find((q) => q.id === 'n').title, '내가 붙인 제목'); assert.match(s.sessions.find((q) => q.id === 'a').title, /작업 \d+$/);
});
test('읽을 수 없는 기록과 폴더가 있어도 꺼지지 않음', async () => {
  const f = join(proj, 'noread.jsonl'); writeFileSync(f, '{}\n', { mode: 0 }); mkdirSync(join(proj, 'dir.jsonl')); await new Promise((r) => setTimeout(r, 1500));
  assert.equal(server.exitCode, null); assert.equal((await fetch(URL_)).status, 200);
});
test('깨진 요청과 다른 사이트의 요청', async () => {
  for (const u of ['//', '/%', '/preview/%00']) assert.ok((await fetch(`${URL_}${u}`)).status < 500);
  assert.equal((await fetch(`${URL_}/say`, { method: 'POST', body: '{}' })).status, 405);
  assert.equal((await fetch(`${URL_}/say`, { method: 'POST', headers: { 'x-agent-canvas': '1' }, body: 'null' })).status, 400);
  assert.equal((await fetch(`${URL_}/events`, { headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal(server.exitCode, null);
});
test('서버 오류 기록 없음', () => assert.equal(err, ''));

test('첫 지시의 제목과 회차, 뒤늦게 나타난 작업자 연결',async()=>{
  const dir=join(work,'53-shop/shop'),brief=join(work,'briefs/compare.md'),ig=join(work,'30-studio/instagram/post.md');
  for(const file of [brief,ig])mkdirSync(dirname(file),{recursive:true});
  writeFileSync(brief,'WRITE: test\n# 견줘 본 표 만들기\n# 두 번째');
  writeFileSync(ig,'# 가게 새 글 하루 3건');
  put(main('boss'),use('run',{command:'agent-run '+brief}),result('run'));
  put(main('insta'),user(ig+' 08:30 회차'),use('ig'));
  const id='01a2a7d2-333f-7ac0-aa75-c5ac3d5469de';
  put(join(day,'rollout-'+id+'.jsonl'),{type:'session_meta',payload:{cwd:dir,source:'exec'}},
    {type:'event_msg',payload:{type:'user_message',message:brief+' 파일을 읽어'}},
    {type:'event_msg',payload:{type:'task_started'}});
  await who(id);
  const find=key=>sessions.find(s=>s.id===key),{sessions}=await state();
  assert.equal(find(id).title,'53 · 견줘 본 표 만들기');
  assert.equal(find(id).parent,'boss');
  assert.equal(find('insta').title,'30 · 가게 새 글 하루 3건 · 08:30');
});
