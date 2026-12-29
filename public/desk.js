// 누를 것, 크롬 창, 양옆 판, 단추와 키
const asks=new Map();
const syncForm=()=>{
  const number=S.get(focus)?.title.match(/^\d+/)?.[0];
  form.hidden=!number||replaying;
  if(form.dataset.id!==String(focus)){form.reset();form.dataset.id=focus;form.elements[0].placeholder=number+'번 방에 부탁 남기기'}
};
form.onsubmit=async e=>{
  e.preventDefault();
  const [input,button]=form.elements,id=focus,text=input.value.trim(),b=B.get(id);
  if(!text||replaying||button.disabled)return;
  button.disabled=true;
  try{
    await post('/request',{id,text});
    if(id===focus){
      input.value='';const note=el('div','sent',text);b.el.append(note);
      motion(note,[{transform:'translateY(60px) scale(.7)',opacity:0},{transform:'none',opacity:1}]);setTimeout(()=>note.remove(),1800);
    }
    button.textContent='보내기';
  }catch{button.textContent='다시 보내기'}finally{button.disabled=false}
};

/* 지금 누를 것 */
const countdown=()=>{
  for(const {meta,ask} of asks.values()){
    const sec=Math.ceil((ask.until-clock())/1000);
    put(meta,ask.who+', '+(sec>0?Math.floor(sec/60)+'분 '+sec%60+'초 남음':'시간 만료'));
  }
};
let askPage=0;
const openedAsks=new Set();
const more=el('button','more');
more.onclick=()=>{askPage=askPage+3>=more.items.length?0:askPage+3;drawAsks(more.items)};
const drawAsks=items=>{
  more.items=items;
  if(!replaying)for(const id of openedAsks)if(!items.some(a=>a.id===id))openedAsks.delete(id);
  if(askPage>=items.length)askPage=0;
  if(more.parentNode&&items.length<=3)more.remove();
  const total=items.length;
  items=items.slice(askPage,askPage+3);
  for(const [id,c] of asks)if(!items.some(a=>a.id===id)){c.node.remove();asks.delete(id)}
  for(const ask of items){
    let c=asks.get(ask.id);
    if(!c){
      const node=el('article','ask'),title=el('strong'),steps=el('span'),meta=el('small'),button=el('button','','열기');
      node.style.setProperty('--c',tint('who:'+ask.who));
      node.append(title,steps,meta,button);$('#asks').append(node);
      c={node,title,steps,meta,button};asks.set(ask.id,c);
      button.onclick=async()=>{
        if(replaying)return;
        button.disabled=true;
        try{await post('/desk/ask/'+encodeURIComponent(ask.id)+'/open');openedAsks.add(ask.id);button.classList.add('opened');put(button,'다시 열기')}
        catch{put(button,'열기 실패')}finally{button.disabled=replaying}
      };
    }
    const opened=ask.open||!replaying&&openedAsks.has(ask.id);
    c.button.classList.toggle('opened',opened);
    put(c.button,opened?'다시 열기':'열기');
    c.ask=ask;c.node.title=[ask.title,ask.press,ask.who].join(', ');put(c.title,ask.title);put(c.steps,ask.press);c.button.disabled=replaying;
  }
  if(total>3){put(more,askPage+3>=total?'처음':'+'+(total-askPage-3));if(more!==$('#asks').lastChild)$('#asks').append(more)}
  countdown();
};

/* 크롬 창: 창 하나가 프레임 하나. 커서는 실제로 누르는 자리에 있다 */
// 그림은 캔버스 한 장에 덮어 그린다. <img>의 주소만 바꾸면 웹킷이 지난 그림을 풀어 둔 채 쌓는다(한 시간에 3GB)
const showFrame=async(b,src)=>{
  const turn=b.turn=(b.turn||0)+1,c=b.img;b.src=src;
  if(!src){c.hidden=true;return}
  try{
    const r=await fetch(src);if(!r.ok||turn!==b.turn)return;
    const map=await createImageBitmap(await r.blob());
    if(turn===b.turn){
      if(c.width!==map.width||c.height!==map.height){c.width=map.width;c.height=map.height}
      c.getContext('2d').drawImage(map,0,0);c.hidden=false;
    }
    map.close();
  }catch{}
};
const makeRoom=id=>{
  const node=el('article','room board'),h=el('h2'),name=el('span','',id.slice(5)),meta=el('small'),shot=el('div','body shot'),img=el('canvas');
  img.hidden=true;h.append(name,meta);shot.append(img);node.append(h,shot,el('i','check'));node.tabIndex=0;world.append(node);
  const b={id,room:true,el:node,h,name,meta,body:shot,img,tiles:new Map(),order:[],crew:1};
  B.set(id,b);return b;
};
const drawRoom=b=>{
  const r=b.state;if(!r||!b.w)return;
  b.el.classList.toggle('idle',b.idle);b.el.classList.toggle('quiet',b.idle);b.el.classList.toggle('on',!b.idle);
  if(!b.idle)b.el.style.setProperty('--c',tint(b.who));put(b.meta,b.idle?'쉬는 창':r.doing||r.title||'');
  // 칸을 꽉 채우되 커서가 있는 쪽이 보이게 위아래로 민다
  const w=r.w||1280,h=r.h||900,W=b.w,H=b.h-TITLE,p=r.cursor??{x:w/2,y:0},s=Math.max(W/w,H/h);
  // 커서가 가운데 구역을 벗어날 때만 민다. 그림이 계속 흔들리지 않는다
  const slide=(was,at,size,full)=>was!=null&&b.fit===s&&at+was>size*.12&&at+was<size*.88?was:clamp(size*.5-at,size-full,0);
  const x=slide(b.dx,p.x*s,W,w*s),y=slide(b.dy,p.y*s,H,h*s);b.fit=s;b.dx=x;b.dy=y;
  const css=`width:${w*s}px;height:${h*s}px;transform:translate(${x}px,${y}px)`;if(b.css!==css)b.img.style.cssText=b.css=css;
  const id=b.id;let c=C.get(id);
  if(b.idle||!r.cursor){if(c)leave(id);return}
  const name=clip(r.who||r.id,16);
  c??=makeCursor(id,tint(b.who),name,false);rename(c,name);c.st='work';c.el.classList.add('work');
  if(c.said!==r.doing){const first=c.said===undefined;c.said=r.doing;if(!first&&r.doing)tell(c,r.doing)}
  send(c,b,x+p.x*s,TITLE+y+p.y*s,1.6);
  if(b.press!=null&&p.press&&b.press!==p.press){warmUp(id,2);const [u,v]=[c.tx,c.ty],hit=()=>{ripple(u,v,c.col,64);ripple(u,v,c.col,30)};calm?0:setTimeout(hit,150)}
  b.press=p.press;
};
let roomKey='';
const drawDesk=state=>{
  drawAsks(state.asks);
  const spare=new Set(state.rooms.filter(r=>r.status!=='work'&&r.frame).sort((p,q)=>q.at-p.at).slice(0,4).map(r=>r.id));
  const show=state.rooms.filter(r=>r.status==='work'||spare.has(r.id));
  for(const [id,b] of B)if(b.room&&!show.some(r=>'room:'+r.id===id)){if(focus===id)focus=null;leave(id);wipe(b.el);b.el.remove();B.delete(id)}
  for(const r of show){
    const id='room:'+r.id,b=B.get(id)??makeRoom(id);
    b.state=r;b.shown=true;b.idle=r.status!=='work';b.who='who:'+(r.who||r.id);
    const src=replaying?oldFrame(r.id):r.frame?'/desk/frame/'+encodeURIComponent(r.id)+'?v='+r.frame:null;
    clearTimeout(b.timer);
    if(src!==b.src){
      const set=()=>{if(b.src!==undefined)warmUp(id,.25);b.updated=performance.now();showFrame(b,src)};
      const delay=500-(performance.now()-b.updated);
      if(!replaying&&src&&focus!==id&&show.length>3&&delay>0)b.timer=setTimeout(set,delay);else set();
    }
    b.body.dataset.say=src?'':r.title||r.host||r.doing||'';
    drawRoom(b);
  }
  const key=show.map(r=>r.id+r.status).join('|');
  if(key!==roomKey){roomKey=key;seat();arrange()}
};

/* 왼쪽 목록: 접으면 색과 짧은 이름만, 펴면 제목과 하는 일까지 */
const L=new Map();
const side=()=>{
  const ids=[...slots,...[...S.keys()].filter(i=>rootOf(i)===i&&!slots.includes(i)&&people(i).length&&!retired(i))];let n=0;
  for(const [i,o] of L)if(!ids.includes(i)){o.el.remove();L.delete(i)}
  ids.forEach((i,j)=>{
    const s=S.get(i);if(!s)return;
    const crew=people(i),a=lead(i),live=crew.filter(busy).length;n+=live;
    let o=L.get(i);
    if(!o){
      const e=el('button','who'),mark=el('i'),nm=el('b'),full=el('span'),act=el('em'),subs=el('u');
      e.onclick=()=>look(i);e.append(mark,nm,full,act,subs);o={el:e,nm,full,act,subs};L.set(i,o);
    }
    if(list.children[j]!==o.el)list.insertBefore(o.el,list.children[j]||null);
    if(a)o.el.style.setProperty('--c',color(a));
    put(o.nm,a?tagOf(a):nick(s.title));put(o.full,s.title);put(o.act,a?busy(a)?doing(a):a.status==='done'?'끝':'쉬는 중':'');
    o.el.classList.toggle('idle',!live);o.el.setAttribute('aria-current',focus===i);o.el.title=s.title;
    const kids=crew.filter(x=>x!==a),sig=kids.map(x=>x.id+x.status).join();
    if(o.sig!==sig){o.sig=sig;o.subs.replaceChildren(...kids.map(x=>{const m=el('i',busy(x)?'':'off');m.style.background=color(x);m.title=x.name;return m}))}
  });
  n+=[...B.values()].filter(b=>b.room&&!b.idle).length;
  if(!off)put($('#count'),n?`${n}명이 일하는 중`:'모두 쉬는 중');
};
let sideTimer;const soon=()=>{sideTimer??=setTimeout(()=>{sideTimer=null;side()},400)};
const say=r=>{
  let ref=feed.firstElementChild;while(ref&&ref.at>r.at)ref=ref.nextElementSibling;
  if(ref&&ref.who===r.agent&&ref.txt===r.text){ref.n++;ref.at=r.at;put(ref.querySelector('time'),hm(r.at));put(ref.querySelector('p'),`${r.text} ×${ref.n}`);return}
  const d=el('div','row'),a=A.get(r.agent),top=el('div');d.style.setProperty('--c',tint(r.agent));Object.assign(d,{at:r.at,who:r.agent,txt:r.text,n:1});
  top.append(el('i'),el('b','',a?tagOf(a):nick(S.get(r.session)?.title??'')||r.name),el('time','',hm(r.at)));d.append(top,el('p','',r.text));feed.insertBefore(d,ref);while(feed.childElementCount>90)feed.lastChild.remove();
};
const toggle=(name,on)=>{
  const c=document.body.classList;c.toggle(name,on);
  $('#show'+name).setAttribute('aria-expanded',c.contains(name));
  try{localStorage.setItem('판',['list','feed'].filter(n=>c.contains(n)).join())}catch{}
  arrange();
};
$('#showlist').onclick=()=>toggle('list');$('#showfeed').onclick=()=>toggle('feed');

/* 자료가 올 때 */
const effect=e=>e.to?(rootOf(e.from)!==rootOf(e.to)&&S.get(e.to)?.parent!==e.from&&arc(rootOf(e.from),rootOf(e.to))):landed(e);
let shape='';
const shapeOf=()=>slots.map(i=>+liveOf(i)+':'+crewOf(i)).join();
const settle=()=>{const now=shapeOf();if(now===shape||performance.now()-laid<12e3||auto.close||focus||hand)return false;shape=now;arrange();return true};
const take=m=>{
  lastWord=Date.now();
  const parents=m.sessions.some(s=>B.has(s.id)&&s.parent!==B.get(s.id).parent);
  const ended=m.agents.filter(a=>a.main&&!a.back&&a.action==='답을 마침'&&A.has(a.id)&&busyNow(A.get(a.id))).map(a=>a.session);
  for(const s of m.sessions)S.set(s.id,s);
  for(const a of m.agents)A.set(a.id,a);
  regroup();
  for(const a of m.agents)syncCursor(a);
  if(seat()||parents){shape=shapeOf();arrange()}
  else{
    // 일하기 시작하거나 쉬면 크기가 달라진다. 자주 흔들리지 않게 12초에 한 번만 다시 나눈다
    if(!settle()){new Set([...m.sessions.map(s=>s.id),...m.agents.map(a=>a.session)].map(rootOf)).forEach(draw);links()}
  }
  for(const id of ended){const b=B.get(id);if(b&&!opening&&!people(id).some(busy)){if(!b.done)stamp(b);clearTimeout(b.clean);b.clean=setTimeout(()=>finished(id)||b.el.classList.remove('done','flash'),9e3)}}
  m.log.forEach(say);m.effects?.forEach(effect);(m.pulse||[]).forEach(pulse);soon();
};
const reset=m=>{ // 달라진 것만 바꾼다. 다시 연결돼도 화면이 깜빡이지 않는다
  const s=new Set(m.sessions.map(x=>x.id)),a=new Set(m.agents.map(x=>x.id));
  for(const k of [...A.keys()])if(!a.has(k)){A.delete(k);leave(k)}
  for(const k of [...S.keys()])if(!s.has(k))S.delete(k);
  if(replaying)for(const b of B.values()){b.star=null;for(const o of b.tiles.values())o.rev=null}
  dud.clear();feed.replaceChildren();regroup();take({...m,effects:[],pulse:[]});arrange();
};
const gone=ids=>{
  for(const i of ids){const at=A.get(i),up=at&&S.get(at.session)?.parent;A.delete(i);leave(i,up&&rootOf(up));S.delete(i)}
  regroup();if(seat())arrange();else B.forEach((b,i)=>b.room||draw(i));links();soon();
};
setInterval(()=>{if(off||replaying||document.hidden)return;if(seat()){shape=shapeOf();arrange()}else if(!settle())slots.forEach(draw);side()},5000);

/* 누르기와 키 */
const frameAt=e=>[...B.values()].find(b=>b.el===e.target.closest?.('.board'));
main.addEventListener('dblclick',e=>{const b=frameAt(e);if(b&&!phone()&&!e.target.closest('.pop'))look(b.id)});
main.addEventListener('click',e=>{
  if(e.target.closest('form'))return;
  const b=frameAt(e),node=e.target.closest('.tile'),o=b&&[...b.tiles.values()].find(o=>o.el===node);
  if(!b){if(focus||hand)goHome();return}
  if(node?.classList.contains('pop')&&o?.open)return o.open();
  if(phone())return look(b.id);
  const img=node?.querySelector('canvas,img');
  if(focus===b.id&&img&&o.tile&&!replaying){const big=new Image();big.src='/preview/'+o.key+'?r='+o.tile.rev;dialog.replaceChildren(big);dialog.showModal()}
});
dialog.onclick=()=>dialog.close();dialog.onclose=()=>dialog.replaceChildren();
$('#ratio').onclick=()=>{put($('#ratio'),document.body.classList.toggle('vertical')?'9:16':'16:9')};
$('#record').onclick=()=>{dialog.close();document.body.classList.toggle('recording');document.body.classList.remove('exhibit');arrange()};
addEventListener('keydown',e=>{
  if(e.target.closest?.('input,textarea')&&e.key!=='Escape')return;
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==='Escape'&&!dialog.open||e.key==='0')goHome();
  if(e.key==='['||e.key===']')toggle(e.key==='['?'list':'feed');
  if(e.key==='Enter'){const b=frameAt({target:document.activeElement});if(b)look(b.id)}
  if(e.key.toLowerCase()==='r')$('#record').click();
  if(document.body.classList.contains('recording')&&['1','2'].includes(e.key)&&document.body.classList.contains('vertical')!==(e.key==='2'))$('#ratio').click();
  if(!['ArrowLeft','ArrowRight'].includes(e.key)||dialog.open)return;
  const choices=[...B.values()].filter(b=>b.w&&(b.room?!b.idle:b.live)).sort((p,q)=>p.y-q.y||p.x-q.x).map(b=>b.id);
  if(!choices.length)return;
  const i=choices.indexOf(focus),d=e.key==='ArrowLeft'?-1:1,next=choices[((i<0&&d<0?0:i)+d+choices.length)%choices.length];
  if(next!==focus)look(next);
});
document.body.classList.toggle('app',new URLSearchParams(location.search).get('app')==='1');
try{for(const n of (localStorage.getItem('판')||'').split(',').filter(Boolean)){document.body.classList.add(n);$('#show'+n).setAttribute('aria-expanded',true)}}catch{}
