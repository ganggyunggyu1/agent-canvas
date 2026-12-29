// 프레임 자리와 프레임 안의 모자이크
const TITLE=22,GX=12,GY=8,MEDIA=/\.(png|jpe?g|webp|gif|heic|mp4|mov|webm|m4v)$/i,PROSE=/\.(md|txt|mdx)$/i;
const dud=new Map(); // 보여 줄 수 없는 칸 -> 그때의 rev

/* 누가 자리를 갖나: 한 번 잡은 자리는 지키고, 새 작업은 빈자리나 쉬는 작업 자리에 들어간다 */
const capacity=()=>clamp(Math.floor(stage.clientWidth*stage.clientHeight/66e3),phone()?9:4,14);
function seat(){
  const root=s=>s&&rootOf(s.id)===s.id&&!(isSub(s)&&!people(s.id).length);
  const ok=s=>root(s)&&!retired(s.id)&&(alive(s)||clock()-s.at<18e4||s.id===focus);
  const max=Math.max(4,capacity()-[...B.values()].filter(b=>b.room&&!b.idle).length*(phone()?0:.6)|0);
  let next=slots.filter(i=>S.has(i)&&ok(S.get(i)));
  const rank=(p,q)=>(q.id===focus)-(p.id===focus)||alive(q)-alive(p)||q.at-p.at;
  for(const s of [...S.values()].filter(s=>!next.includes(s.id)&&ok(s)&&(s.tiles.length||alive(s))).sort(rank)){
    if(next.length<max){next.push(s.id);continue}
    if(!alive(s)&&s.id!==focus)break;
    const out=next.map(i=>S.get(i)).filter(x=>x.id!==focus&&!finished(x.id)&&(s.id===focus||!alive(x))).sort((p,q)=>rank(q,p))[0];
    if(out)next[next.indexOf(out.id)]=s.id;
  }
  if(next.length>max)next=next.sort((p,q)=>rank(S.get(p),S.get(q))).slice(0,max);
  // 몇 개 안 될 때는 조금 전까지 일하던 작업도 남겨 판을 채운다
  if(next.length<4)next.push(...[...S.values()].filter(s=>root(s)&&s.tiles.length&&!retired(s.id)&&!next.includes(s.id)).sort((p,q)=>q.at-p.at).slice(0,4-next.length).map(s=>s.id));
  if(next.join()===slots.join())return false;slots=next;return true;
}
const finished=id=>{const l=people(id).filter(a=>a.session===id);return l.find(a=>a.status==='done'&&!a.back&&!people(id).some(busy))};
const expired=id=>clock()-finished(id)?.at>=25000;
const retired=id=>expired(id)&&(!B.has(id)||B.get(id).retired);
const retire=()=>{
  for(const [id,b] of B){
    if(b.room||!expired(id)||b.leaving)continue;
    b.leaving=true;
    const p=B.get(b.parent),dx=p?p.x+p.w/2-b.x-b.w/2:0,dy=p?p.y+p.h/2-b.y-b.h/2:0;
    if(focus===id)goHome();
    motion(b.el,[{translate:'0',scale:1},{translate:dx+'px '+dy+'px',scale:.03,opacity:0}]);
    for(const a of people(id))leave(a.id,b.parent);
    setTimeout(()=>{b.leaving=false;b.retired=expired(id);if(seat())arrange()},calm?0:440);
  }
};

/* 자리 잡기: 줄마다 폭과 높이를 무게대로 나눠 판을 빈틈없이 채운다 */
const inset=()=>{
  const c=document.body.classList;
  if(phone())return{l:10,r:10,t:10,b:10};
  if(c.contains('recording')||c.contains('exhibit'))return{l:14,r:14,t:10,b:14};
  return{l:c.contains('list')?262:104,r:c.contains('feed')?308:14,t:c.contains('app')?6:46,b:c.contains('past')?46:18};
};
// 크기를 정하는 것: 일하는 중인지(조용해지고 45초까지는 일하는 것으로 본다), 몇 명인지, 그림이 있는지
const liveOf=id=>alive(S.get(id))||clock()-S.get(id).at<45e3;
const crewOf=id=>{const n=people(id).filter(busy).length;return n>6?8:n>3?5:n>1?2.5:1};
const weigh=b=>b.room?(b.idle?.42:1.15):(b.live?1:.42)+(b.media?.3:0)+Math.min(1.1,(b.crew-1)*.15);
const strips=(items,W,H)=>{
  const n=items.length,sum=[0];items.forEach((b,i)=>sum.push(sum[i]+b.weight));
  const best=[0],cut=[0],total=sum[n];
  for(let j=1;j<=n;j++){
    best[j]=Infinity;
    for(let i=Math.max(0,j-7);i<j;i++){
      const s=sum[j]-sum[i],h=s/total*H-TITLE;let cost=h<110?(110-h)*.4:0;
      for(let q=i;q<j;q++){const r=Math.log((items[q].weight/s*W-GX)/Math.max(20,h)/1.5);cost+=items[q].weight*r*r*(r<0?1.6:1)}
      if(best[i]+cost<best[j]){best[j]=best[i]+cost;cut[j]=i}
    }
  }
  const rows=[];for(let j=n;j>0;j=cut[j])rows.unshift(items.slice(cut[j],j));
  return rows;
};
let all={x:0,y:0,k:1},laid=0;
function arrange(){
  const W=stage.clientWidth,H=stage.clientHeight,small=phone();
  if(!W)return;
  for(const [id,b] of B)if(!b.room&&!slots.includes(id)){wipe(b.el);b.el.remove();B.delete(id)}
  const order=[],kids=id=>slots.filter(i=>S.get(i)?.parent===id),add=id=>{if(!order.includes(id)){order.push(id);kids(id).forEach(add)}};
  slots.filter(i=>!slots.includes(S.get(i)?.parent)).forEach(add);slots.forEach(add);
  for(const id of order){
    if(!B.has(id))B.set(id,makeFrame(id));
    const b=B.get(id);b.parent=S.get(id).parent;b.live=liveOf(id);b.crew=crewOf(id);
    b.media=tilesOf(id).some(t=>MEDIA.test(t.label)&&dud.get(t.key)!==t.rev);
  }
  const rooms=[...B.values()].filter(b=>b.room&&b.shown);
  // 쉬는 것은 맨 아랫줄에 모은다. 무게가 가벼워 그 줄은 낮아진다
  const boards=order.map(i=>B.get(i)),items=[...rooms.filter(b=>!b.idle),...boards.filter(b=>b.live),...boards.filter(b=>!b.live),...rooms.filter(b=>b.idle)];
  for(const b of items)b.weight=weigh(b);
  const p=inset(),fw=W-p.l-p.r,fh=H-p.t-p.b;
  let y=p.t;
  const rows=small?items.map(b=>[b]):strips(items,fw,fh+GY),total=items.reduce((s,b)=>s+b.weight,0);
  for(const row of rows){
    const s=row.reduce((v,b)=>v+b.weight,0),h=small?(row[0].idle?150:250):s/total*(fh+GY)-GY;let x=p.l;
    for(const b of row){
      const w=b.weight/s*(fw+GX)-GX;
      seatFrame(b,Math.round(x),Math.round(y),Math.round(x+w)-Math.round(x),Math.round(y+h)-Math.round(y));
      x+=w+GX;
    }
    y+=h+(small?14:GY);
  }
  laid=performance.now();
  $('#tall').style.height=small?y+20+'px':'0';
  $('#none').style.display=items.length?'none':'grid';
  for(const b of items)b.room?drawRoom(b):draw(b.id);
  links();aim();relabel();
}
// 느린 연결에서는 camera.js보다 먼저 불릴 수 있어서 모두 받은 뒤에 켠다
addEventListener('load',()=>new ResizeObserver(()=>arrange()).observe(stage));
const seatFrame=(b,x,y,w,h)=>{
  const was=b.w&&{x:b.x,y:b.y,w:b.w,h:b.h};
  if(was&&was.x===x&&was.y===y&&was.w===w&&was.h===h)return;
  Object.assign(b,{x,y,w,h});b.mosaic='';
  b.el.style.cssText+=`;left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
  if(!was){if(!opening)motion(b.el,[{transform:'scale(.94)',opacity:0},{transform:'none',opacity:1}],380)} // 처음 켤 때는 다 그려진 채로 나온다
  else if(!replaying&&!opening)motion(b.el,[{transformOrigin:'0 0',transform:`translate(${was.x-x}px,${was.y-y}px) scale(${was.w/w},${was.h/h})`},{transformOrigin:'0 0',transform:'none'}],520);
};
let opening=true;
const makeFrame=id=>{
  const node=el('section','board'),h=el('h2'),name=el('span'),meta=el('small'),body=el('div','body'),mark=el('i','check');
  h.append(name,meta);node.append(h,body,mark);world.append(node);node.tabIndex=0;
  return{id,el:node,h,name,meta,body,tiles:new Map(),order:[],shuffled:0};
};

/* 프레임 안: 그림이 먼저, 가장 최근 것이 가장 크다. 지금 만지는 칸은 꼭 보인다 */
const tilesOf=id=>{const out=[];for(const s of S.values())if(s.id===id||s.parent&&rootOf(s.id)===id)out.push(...s.tiles);return out};
const pick=b=>{
  const crew=people(b.id).filter(a=>a.status==='work'||a.status==='think'),hot=new Set(crew.map(a=>a.tile)),area=b.w*(b.h-TITLE);
  const room=clamp(Math.floor(area/26e3),1,6);
  let tiles=tilesOf(b.id).filter(t=>dud.get(t.key)!==t.rev&&(t.label!=='가린 파일'));
  const rich=tiles.filter(t=>t.type!=='app');if(rich.length>=2)tiles=tiles.filter(t=>t.type!=='app'||hot.has(t.key));
  const star=t=>b.star&&b.star.key===t.key&&clock()<b.star.until,media=t=>MEDIA.test(t.label);
  tiles.sort((p,q)=>star(q)-star(p)||media(q)-media(p)||q.at-p.at);
  const show=tiles.slice(0,room);
  for(const t of tiles.slice(room))if(hot.has(t.key)&&crew.some(a=>a.tile===t.key&&a.status==='work')){const j=show.findLastIndex(x=>!hot.has(x.key)&&!star(x));if(j>=0)show.splice(j,1,t)}
  // 지금 만지는 칸은 구석의 작은 칸으로 밀리지 않게 두 번째까지 올린다
  const at=show.findIndex(t=>hot.has(t.key));
  if(at>1)show.splice(1,0,...show.splice(at,1));
  return show;
};
const slice=(x,y,w,h,list,out=[])=>{
  if(!list.length)return out;
  if(w*h<15e3*list.length)list=list.slice(0,Math.max(1,Math.floor(w*h/15e3)));
  const [t,...rest]=list,gap=2;
  if(!rest.length){out.push([t,x,y,w,h]);return out}
  const base=(t.type==='file'?[0,1,.6,.56,.54]:[0,1,.46,.4,.38])[Math.min(4,list.length)],ar=t.ar;
  const across=ar?w/h>ar*1.15:w>h*1.12;
  if(across){const cw=Math.round(ar?clamp(h*ar/w,.36,.7)*w:w*base);out.push([t,x,y,cw,h]);return slice(x+cw+gap,y,w-cw-gap,h,rest,out)}
  const ch=Math.round(ar?clamp(w/ar/h,.4,.68)*h:h*base);out.push([t,x,y,w,ch]);return slice(x,y+ch+gap,w,h-ch-gap,rest,out);
};
function draw(id){
  const s=S.get(id),b=B.get(id);if(!s||!b||!b.w)return;
  const crew=people(id),n=crew.filter(busy).length,a=lead(id);
  b.el.classList.toggle('quiet',!n);
  put(b.name,s.title);
  const since=Math.min(...crew.map(x=>x.since||Infinity)),min=since<Infinity?Math.floor((clock()-since)/6e4):0;
  put(b.meta,finished(id)?'끝':!n?'쉬는 중':min?`${min}분째`:n>1?`${n}명`:LABEL[s.kind]);
  const show=pick(b),want=show.map(t=>t.key),set=new Set(want);
  // 새 칸은 빠진 칸의 자리를 물려받는다. 크기 순서를 새로 매기는 것은 5초에 한 번, 새 결과물이 왔을 때는 바로
  const turn=b.order.join()!==want.join(),ripe=performance.now()-b.shuffled>5000||b.star?.key===want[0]&&b.order[0]!==want[0];
  if(turn&&(ripe||!b.order.length||Math.abs(b.order.length-want.length)>1)){b.order=want;b.shuffled=performance.now()}
  else if(turn){
    const fresh=want.filter(k=>!b.order.includes(k));
    b.order=[...b.order.map(k=>set.has(k)?k:fresh.shift()).filter(Boolean),...fresh];
    b.later??=setTimeout(()=>{b.later=null;draw(id)},5100-(performance.now()-b.shuffled));
  }
  const by=new Map(show.map(t=>[t.key,t])),order=b.order.map(k=>by.get(k)).filter(Boolean);
  for(const t of order)t.ar=b.tiles.get(t.key)?.ar;
  const key=order.map(t=>t.key+(t.ar||0).toFixed(1)).join('|')+b.w+'x'+b.h;
  if(b.mosaic!==key){
    b.mosaic=key;
    for(const [k,o] of b.tiles)if(!set.has(k)){wipe(o.el);o.el.remove();b.tiles.delete(k)}
    for(const [t,x,y,w,h] of slice(0,0,b.w,b.h-TITLE,order)){
      let o=b.tiles.get(t.key);const fresh=!o;
      if(!o){o={el:el('div','tile'),rev:null,key:t.key};b.tiles.set(t.key,o);b.body.append(o.el)}
      const was=!fresh&&{x:o.x,y:o.y,w:o.w,h:o.h};
      if(was&&was.x===x&&was.y===y&&was.w===w&&was.h===h)continue;
      Object.assign(o,{x,y,w,h});o.el.style.cssText+=`;left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
      if(o.fit)o.fit();
      if(opening)continue;
      if(fresh)motion(o.el,[{transform:'scale(.7)',opacity:0},{transform:'scale(1.03)',opacity:1,offset:.7},{transform:'none',opacity:1}],420);
      else if(!replaying)motion(o.el,[{transformOrigin:'0 0',transform:`translate(${was.x-x}px,${was.y-y}px)`+(o.ar?` scale(${was.w/w},${was.h/h})`:'')},{transformOrigin:'0 0',transform:'none'}],460);
    }
  }
  b.el.classList.toggle('bare',!b.tiles.size);
  if(!b.tiles.size){b.body.dataset.say=a?doing(a):''}
  let on=null;
  for(const [k,o] of b.tiles){
    const t=by.get(k);if(!t)continue;
    const u=crew.find(x=>x.tile===k&&x.status==='work')??crew.find(x=>x.tile===k&&x.status==='think');
    o.el.classList.toggle('used',!!u);o.el.classList.toggle('held',u?.status==='think');
    if(u){o.el.style.setProperty('--c',color(u));if(u.status==='work')on??=u}
    const sig=t.type==='file'?t.rev:t.lines.join('|');
    if(o.rev!==sig){o.rev=sig;o.tile=t;fill(b,o,t)}
  }
  b.el.classList.toggle('on',!!on);if(on)b.el.style.setProperty('--c',color(on));
}

/* 칸 채우기 */
const wide=text=>{let n=0;for(const c of text)n+=c.charCodeAt(0)>0x2e80?.93:/[A-Z0-9_]/.test(c)?.62:/[il.,'|:; ]/.test(c)?.28:.53;return n};
const words=(o,t,under=t.type==='web'&&t.lines.length?t.label:'')=>{ // 명령과 웹은 큰 글씨 한 줄로
  const big=t.lines.at(-1)||t.label,old=t.lines.slice(0,-1).filter(l=>!l.startsWith('명령 돌리는 중')),node=el('div','word'),b=el('b','',big),past=old.map(l=>el('p','',l));
  node.append(...past,b);if(under)node.append(el('small','',under));
  o.el.className='tile text'+(/^[\x00-\x7f…×]+$/.test(big)&&/[|/=$;&>-]/.test(big)?' cmd':'')+(o.el.classList.contains('used')?' used':'');
  wipe(o.el);o.el.replaceChildren(node);o.line=null;
  const cmd=o.el.classList.contains('cmd');
  o.fit=()=>{
    const w=o.w-26,h=o.h-(under?46:26);
    b.style.fontSize=clamp(Math.min(Math.sqrt(w*h*.5/(Math.max(3,wide(big))*1.3)),w/Math.max(4,...big.split(/[\s/]+/).map(wide))*.95),12,cmd?clamp(o.w*.055,13,30):clamp(o.w*.125,20,62))+'px';
    let room=o.h-26-(parseFloat(b.style.fontSize)*1.3*Math.ceil(wide(big)*parseFloat(b.style.fontSize)/w))-(under?20:0);
    past.toReversed().forEach(p=>{room-=19;p.hidden=room<0});
  };
  o.fit();o.spot=()=>[14,o.h-24-parseFloat(b.style.fontSize)*.7,Math.min(o.w-20,wide(big)*parseFloat(b.style.fontSize))];
};
const LH=13.5,CW=5.72,PH=16;
const code=(b,o,t,j)=>{
  const prose=PROSE.test(t.label),pre=el('div','code'+(prose?' prose':'')+(j.rows.length<4?' wrap':'')),name=el('small','',t.label);
  const from=j.first??-1,to=from+(j.count||0),now=j.at&&clock()-j.at<15e3&&!replaying&&!calm&&!opening;
  o.el.className='tile file'+(o.el.classList.contains('used')?' used':'');
  wipe(o.el);o.el.replaceChildren(name,pre);
  o.typing=null;o.lines=[];
  o.fit=()=>{
    const fit=Math.max(1,Math.floor((o.h-29)/(prose?PH:LH)));
    // 새로 넣은 줄의 끝이 칸의 아래쪽 3분의 2쯤에 오게 자른다
    const start=from<0?Math.max(0,j.rows.length-fit):clamp(to-Math.ceil(fit*.72),0,Math.max(0,j.rows.length-fit));
    if(o.start===start&&o.shown===fit&&o.pre===pre)return;
    o.start=start;o.shown=fit;o.pre=pre;
    pre.replaceChildren(...j.rows.slice(start,start+fit).map((r,i)=>{const at=i+start,fresh=at>=from&&at<to;return el('div',(fresh?'new':/^\s*(\/\/|#|\*|\/\*|<!--)/.test(r)?'dim':'')||null,(prose?r.replace(/\*\*|`|^#+\s*/g,'').replace(/^\|\s*/,'').replace(/\s*\|\s*/g,'  '):r)||' ')}));
    o.lines=[...pre.children].map((n,i)=>({n,text:n.textContent,fresh:i+start>=from&&i+start<to}));
  };
  o.start=null;o.fit();
  o.spot=i=>{ // i번째 줄의 왼쪽과 오른쪽 끝
    const fresh=o.lines.map((l,n)=>l.fresh?n:-1).filter(n=>n>=0);
    const n=i==='end'?(fresh.at(-1)??o.lines.length-1):clamp(i,0,o.lines.length-1),l=o.lines[n];
    if(!l)return[20,o.h/2,40];
    const text=l.n.textContent,x=12+(text.length-text.trimStart().length)*(prose?3:CW);
    return[x,23+n*(prose?PH:LH)+7,Math.min(o.w-14,12+(prose?wide(text)*11:[...text].reduce((s,c)=>s+(c.charCodeAt(0)>0x2e80?9.5:CW),0)))];
  };
  if(now&&o.typed!==j.at){o.typed=j.at;type(b,o)}
};
/* 고친 글자를 커서가 따라가며 쳐 넣는다. 글자는 실제로 넣은 것이고 속도만 보기 좋게 맞췄다 */
let typists=0;
const type=(b,o)=>{
  const fresh=o.lines.filter(l=>l.fresh&&l.text.trim());
  if(!fresh.length||typists>=2||document.hidden)return;
  typists++;const total=fresh.reduce((s,l)=>s+l.text.length,0),time=clamp(total*13,700,2600),t0=performance.now(),mine=o.typing={};
  fresh.forEach(l=>l.n.textContent=' ');
  const step=()=>{
    if(o.typing!==mine||!o.el.isConnected){typists--;return}
    let left=Math.round(total*Math.min(1,(performance.now()-t0)/time)),at=fresh.at(-1);
    for(const l of fresh){const text=left>=l.text.length?l.text:l.text.slice(0,Math.max(0,left))||' ';if(l.n.textContent!==text)l.n.textContent=text;if(left<l.text.length&&left>=0){at=l;left=-1;break}left-=l.text.length}
    o.caret=o.lines.indexOf(at);
    if(performance.now()-t0<time)setTimeout(step,66);else{typists--;o.typing=null}
  };
  step();
};
async function fill(b,o,t){
  if(t.type!=='file'){words(o,t);return}
  const mine=o.job=(o.job||0)+1,drop=()=>{dud.set(t.key,t.rev);if(!replaying&&MEDIA.test(t.label)&&!o.again){o.again=1;setTimeout(()=>{if(dud.get(t.key)===t.rev){dud.delete(t.key);draw(b.id)}},5e3)}
    if(b.tiles.size>1||tilesOf(b.id).some(x=>dud.get(x.key)!==x.rev)){b.mosaic='';draw(b.id)}else words(o,{...t,type:'term',lines:[lead(b.id)?.action||t.label]})};
  if(!o.el.firstChild)words(o,{...t,lines:[t.label]});
  try{
    const ready=!replaying&&BOOT?.texts?.[t.key+'?r='+t.rev],r=ready?null:await previewFor(t);if(mine!==o.job)return;
    if(r?.headers.get('content-type')?.startsWith('image/')){
      const blob=await r.blob(),map=await createImageBitmap(blob).catch(()=>null);
      let node;
      if(map){node=el('canvas');node.width=map.width;node.height=map.height;node.getContext('2d').drawImage(map,0,0);map.close();node.setAttribute('role','img');node.ariaLabel=t.label}
      else{const u=URL.createObjectURL(blob);node=new Image();node.alt=t.label;node.src=u;await node.decode();setTimeout(()=>URL.revokeObjectURL(u),2e3)}
      if(mine!==o.job||o.el.classList.contains('pop')){if(map)node.width=0;return}
      picture(b,o,t,node);return;
    }
    const j=ready||await r.json();if(mine!==o.job)return;
    if(ready&&!replaying)keepText(t,ready);
    if(j.rows?.length>3||j.rows?.some(r=>r.length>70||/^\s*[{[]/.test(r)))code(b,o,t,j);else if(j.rows?.length)words(o,{...t,lines:j.rows.map(r=>r.trim())},t.label);else drop();
  }catch{if(mine===o.job)drop()}
}
const picture=(b,o,t,node)=>{
  const first=!o.ar;
  o.ar=(node.naturalWidth||node.videoWidth||node.width||16)/(node.naturalHeight||node.videoHeight||node.height||10);
  o.fit=null;
  o.el.classList.remove('text','cmd','file');o.el.classList.add('shot-tile');
  wipe(o.el);o.el.replaceChildren(node,el('small','',t.label));o.spot=null;o.lines=null;
  if(first&&!opening)motion(node,[{opacity:0},{opacity:1}],300);
  if(first)setTimeout(()=>draw(b.id));
};

/* 새 결과물: 칸이 톡 튀어나오고 에이전트 색 테두리가 한 바퀴 그려진다 */
const landed=e=>{
  const id=rootOf(e.session),b=B.get(id);if(!b)return;
  dud.delete(e.key);b.star={key:e.key,until:clock()+9e3};b.mosaic='';draw(id);
  const o=b.tiles.get(e.key);if(!o)return;
  const media=full=>{
    const node=el(e.video?'video':'img');
    if(e.video){node.muted=true;node.autoplay=true;node.playsInline=true;node.loop=true}
    if(full&&e.video)node.controls=true;
    node.src='/output/'+e.key+'?r='+e.rev;return node;
  };
  const node=media(),a=people(id).find(x=>x.tile===e.key)??lead(id);
  o.job=(o.job||0)+1;o.el.classList.add('pop');if(a)o.el.style.setProperty('--c',color(a));
  const ready=()=>{picture(b,o,o.tile??{label:e.label},node);
    motion(o.el,[{transform:'scale(.72)'},{transform:'scale(1.07)',offset:.55},{transform:'scale(.985)',offset:.8},{transform:'none'}],620);trace(o.el,a?color(a):'#fff')};
  node.addEventListener(e.video?'loadeddata':'load',ready,{once:true});
  o.open=()=>{dialog.replaceChildren(media(true));dialog.showModal()};
  warmUp(id,5);
  setTimeout(()=>{o.el.classList.remove('pop');if(e.video&&o.el.isConnected&&B.get(id)?.tiles.get(e.key)===o){o.rev=null;draw(id)}},6000);
};
const trace=(node,c)=>{
  if(calm)return;
  const NS='http://www.w3.org/2000/svg',svg=document.createElementNS(NS,'svg'),r=document.createElementNS(NS,'rect');
  svg.setAttribute('class','trace');r.setAttribute('pathLength','1');for(const [k,v] of [['x',1.5],['y',1.5]])r.setAttribute(k,v);
  r.style.cssText='width:calc(100% - 3px);height:calc(100% - 3px)';svg.style.color=c;svg.append(r);node.append(svg);
  r.animate([{strokeDashoffset:1},{strokeDashoffset:0}],{duration:900,easing:'cubic-bezier(.6,0,.2,1)',fill:'forwards'});
  svg.animate([{opacity:1},{opacity:1,offset:.75},{opacity:0}],{duration:1900,fill:'forwards'}).onfinish=()=>svg.remove();
};
/* 끝: 테두리가 초록으로 한 번 켜지고 체크가 찍힌다 */
const stamp=b=>{
  b.el.classList.add('done');
  if(!calm){b.el.classList.remove('flash');void b.el.offsetWidth;b.el.classList.add('flash');motion(b.el.querySelector('.check'),[{transform:'scale(2.2)',opacity:0},{transform:'scale(.9)',opacity:1,offset:.6},{transform:'none',opacity:1}],420)}
};

/* 맡긴 작업과 맡은 작업을 잇는 가는 선 */
const NS='http://www.w3.org/2000/svg';
const links=()=>{
  for(const wire of lines.querySelectorAll('.wire'))if(!B.has(wire.child))wire.remove();
  for(const [id,b] of B){
    if(b.room)continue;
    const p=B.get(b.parent),done=!!finished(id);
    if(!done)b.retired=false;
    b.el.classList.toggle('finished',done);
    if(done&&b.done===false)stamp(b);
    if(!done&&(b.done||people(id).some(busy)))b.el.classList.remove('done','flash');
    const returning=done&&b.done===false,first=!b.wire?.isConnected&&p;b.done=done;
    if(!p){b.wire?.remove();b.wire=null;continue}
    if(first){b.wire=document.createElementNS(NS,'path');b.wire.setAttribute('class','wire');b.wire.child=id;lines.append(b.wire)}
    const [x,y]=[p.x+Math.min(p.w,60),p.y+TITLE/2],[u,v]=[b.x+6,b.y+TITLE/2],m=(y+v)/2;
    b.wire.setAttribute('d',`M${x} ${y}C${x} ${m} ${u} ${m} ${u} ${v}`);
    if(!opening&&(returning||first&&!done)&&typeof arc==='function')setTimeout(()=>returning?arc(id,b.parent):arc(b.parent,id),300);
  }
};
