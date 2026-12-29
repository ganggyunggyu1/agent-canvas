// 작업 화면의 자료와 색, 이름. 다른 파일이 함께 쓴다.
const $=q=>document.querySelector(q);
const stage=$('#stage'),world=$('#world'),curs=$('#cursors'),main=$('main'),list=$('#list'),feed=$('#feed'),form=$('form'),dialog=$('dialog'),lines=$('#lines');
const S=new Map(); // 작업
const A=new Map(); // 에이전트
const B=new Map(); // 판 위의 프레임. 작업은 작업 ID, 크롬 창은 'room:이름'
const C=new Map(); // 커서
let slots=[],focus=null,replaying=false,position=0,off=false,lastWord=Date.now();
const motionless=matchMedia('(prefers-reduced-motion:reduce)');
let calm=motionless.matches;
motionless.onchange=()=>{calm=motionless.matches;if(typeof goHome==='function')goHome()};
const phone=()=>innerWidth<=760&&!document.body.classList.contains('recording');
const clock=()=>replaying?position:Date.now();
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
// 캔버스는 화면에서 떼어도 한참 그림을 쥐고 있다. 버리는 자리에서 바로 비운다
const wipe=node=>{for(const c of node.querySelectorAll('canvas'))c.width=0};
const put=(e,x)=>{if(e.textContent!==x)e.textContent=x};
const hash=s=>{let h=7;for(const c of String(s))h=(h*31+c.charCodeAt(0))>>>0;return h};
const hm=t=>new Date(t).toTimeString().slice(0,8);
const mix=(a,b,t)=>a+(b-a)*t,clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const LABEL={claude:'클로드',codex:'코덱스',gpt:'GPT'};
const post=async(path,data={})=>{
  const response=await fetch(path,{method:'POST',headers:{'x-agent-canvas':'1','content-type':'application/json'},body:JSON.stringify(data)});
  if(!response.ok||(await response.json()).error)throw Error(response.status);
};
const motion=(node,frames,duration=450,more={})=>!calm&&node.animate(frames,{duration,easing:'cubic-bezier(.2,.8,.25,1)',...more});

/* 색: 화면에서 색을 가진 것은 에이전트뿐이다. OKLCH 밝기 .73~.86에서 고른 열두 색. 초록은 '끝'에만 쓴다. */
const PAL=['#ff8798','#fe8d70','#ffa154','#fcc50e','#cede07','#04e5b4','#00d7e0','#38c3ff','#77a6fe','#ab94fe','#e77cf8','#ff7ccb'];
let paint={};
try{paint=JSON.parse(localStorage.getItem('색')||'{}')}catch{}
let paintTimer;
const savePaint=()=>{paintTimer??=setTimeout(()=>{
  paintTimer=null;
  const keys=Object.keys(paint);for(const k of keys.slice(0,Math.max(0,keys.length-600)))delete paint[k];
  try{localStorage.setItem('색',JSON.stringify(paint))}catch{}
},200)};
// 이름이나 ID에서 색이 정해진다. 지금 화면에 같은 색이 있으면 가장 덜 쓰인 색을 고르고 기억해 둔다.
const tint=id=>{
  if(paint[id]!=null)return PAL[paint[id]];
  const used=PAL.map(()=>0);
  for(const a of A.values())if(a.id!==id&&paint[a.id]!=null)used[paint[a.id]]+=busy(a)?1:.35;
  for(const b of B.values())if(b.who&&!b.idle&&b.who!==id&&paint[b.who]!=null)used[paint[b.who]]++;
  let best=hash(id)%PAL.length;
  for(let i=1;i<PAL.length;i++){const c=(hash(id)+i*5)%PAL.length;if(used[c]<used[best])best=c}
  paint[id]=best;savePaint();return PAL[best];
};
const color=a=>tint(a.id);

/* 이름: '코덱스'가 열 개면 누가 누군지 모른다. 맡은 작업의 앞부분을 이름표로 쓴다. */
const clip=(text,max=12)=>{
  let out='';
  for(const w of text.split(/\s+/)){if(out&&(out+' '+w).length>max)break;out=(out?out+' ':'')+w}
  return out.length>max+2?out.slice(0,max)+'…':out;
};
const nick=title=>clip(title.replace(/^\d+\s*(·|\.|\s)\s*/,'').split(/\.\s|[(:]|,\s/)[0].replace(/\s*·\s*/g,' ').trim());
const tagOf=a=>{const s=S.get(a.session);return a.kind==='gpt'||!a.main||!s?.title?clip(a.name||'작업자',14):nick(s.title)||LABEL[a.kind]};

const busy=a=>a.status==='work'||a.status==='think'||a.back>0;
const doing=a=>{
  if(a.back>0&&a.status!=='work'&&a.status!=='think')return`뒤에서 명령 ${a.back}개 도는 중`;
  const m=a.since?Math.floor((clock()-a.since)/6e4):0;return m?`${a.action} · ${m}분`:a.action;
};

/* 하위 에이전트는 프레임을 따로 갖지 않고 맡긴 쪽의 프레임에서 함께 일한다 */
const isSub=s=>s.sub||s.id.startsWith('agent-');
const rootOf=id=>{let s=S.get(id),n=0;while(s?.parent&&S.has(s.parent)&&isSub(s)&&n++<6)s=S.get(s.parent);return s?.id??id};
let crews=new Map();
const regroup=()=>{
  crews=new Map();
  for(const a of A.values()){const r=rootOf(a.session);if(!crews.has(r))crews.set(r,[]);crews.get(r).push(a)}
  for(const c of crews.values())c.sort((p,q)=>q.main-p.main);
};
const people=id=>crews.get(id)??[];
const alive=s=>people(s.id).some(busy);
const lead=id=>people(id).find(a=>a.session===id)??people(id)[0];

/* 얼마나 바쁜가: 실제 사건이 있을 때 오르고 12초마다 반으로 준다. 카메라가 이 값을 보고 다가간다. */
const heats=new Map();
const heatOf=id=>{const h=heats.get(id);return h?h.v*2**((h.t-performance.now())/12e3):0};
const warmUp=(id,v)=>heats.set(id,{v:heatOf(id)+v,t:performance.now()});
