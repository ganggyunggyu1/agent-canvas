// 커서. 어느 칸에서 무엇을 하는지는 실제 기록이고, 칸 안에서 훑고 따라가는 움직임만 꾸밈이다.
const ghosts=new Set();
const ruler=document.createElement('canvas').getContext('2d');
const measure=(text,sub)=>{ruler.font=`650 ${sub?10.5:12}px P,"Apple SD Gothic Neo",sans-serif`;return Math.ceil(ruler.measureText(text).width)+(sub?11:15)};
document.fonts?.ready.then(()=>{for(const c of C.values()){c.w=measure(c.n.textContent,c.sub);c.aw=0}relabel()});
const ARROW='<svg viewBox="0 0 20 22"><path d="M2.3 2 L6.6 18.6 Q7.300 20.200 8.400 18.800 L11.400 12.500 L18 10.100 Q19.400 9.200 18.100 8.200 L3.900 1 Q2.300 .5 2.300 2 Z"/></svg>';
const makeCursor=(id,col,name,sub,b)=>{
  const e=el('div','cur'+(sub?' sub':'')),tag=el('div','tag'),n=el('b'),act=el('span');
  e.innerHTML=ARROW;tag.append(n,act);e.append(tag);e.style.setProperty('--c',col);curs.append(e);
  const c={id,el:e,tag,n,act,col,sub,w:0,h:sub?16:20,vx:0,vy:0,next:0,line:hash(id)%5,stiff:52,damp:11.5};
  // 처음 켤 때는 한가운데 떼로 모여 있다가 흩어지고, 나중에 온 커서는 화면 밖에서 날아 들어온다
  const W=stage.clientWidth,H=stage.clientHeight,h=hash(id);
  let p;
  if(calm||replaying)p=null;
  else if(opening)p=[W*.5+(h%240-120),H*.52+((h>>8)%130-65)];
  else{const s=h%4,u=(h>>4)%100/100;p=s===0?[-60,H*u]:s===1?[W+60,H*u]:s===2?[W*u,-50]:[W*u,H+50]}
  if(p){c.x=(p[0]-view.x)/view.k;c.y=(p[1]-view.y)/view.k;e.style.transform=`translate3d(${p[0]}px,${p[1]}px,0)`}
  C.set(id,c);rename(c,name);return c;
};
const rename=(c,name)=>{if(c.n.textContent!==name){put(c.n,name);c.w=measure(name,c.sub)}};
function syncCursor(a){
  const c=C.get(a.id)??makeCursor(a.id,color(a),tagOf(a),!a.main);
  rename(c,a.status==='done'?'끝':tagOf(a));
  if(c.st!==a.status||c.tile!==a.tile){c.next=0;c.st=a.status;c.tile=a.tile;c.phase=0}
  if(c.said!==a.action){
    const first=c.said===undefined;c.said=a.action;
    if(!first&&!opening&&(a.status==='work'||a.status==='done'))tell(c,a.action);
  }
  const cls='cur'+(c.sub?' sub':'')+' '+(a.back&&!busyNow(a)?'think':a.status)+(c.say?' say':'');
  if(c.el.className!==cls)c.el.className=cls;
  return c;
}
const busyNow=a=>a.status==='work'||a.status==='think';
const tell=(c,text)=>{ // 하는 일은 바뀔 때만 잠깐
  put(c.act,clip(text,24));c.aw=measure(c.act.textContent,true)+4;c.say=true;c.el.classList.add('say');clearTimeout(c.hush);
  c.hush=setTimeout(()=>{c.say=false;c.el.classList.remove('say')},2600);label(c);
};
const leave=(id,to)=>{
  const c=C.get(id);if(!c)return;C.delete(id);clearTimeout(c.hush);
  const home=to&&B.get(to),p=home&&lead(to)&&C.get(lead(to).id);
  if(p){c.tx=p.x;c.ty=p.y}else if(c.x!=null){c.tx=c.x+(c.x*view.k+view.x>stage.clientWidth/2?1:-1)*90/view.k;c.ty=c.y-50/view.k}
  c.stiff=30;c.damp=9;c.gone=true;ghosts.add(c);c.el.classList.add('gone');wake();
  setTimeout(()=>{ghosts.delete(c);c.el.remove()},calm?0:650);
};

/* 이름표 자리: 다른 이름표, 프레임 이름, 화면 끝을 피해 네 모서리 가운데 하나에 붙는다 */
const over=(a,b)=>{const x=Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]),y=Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]);return x>0&&y>0?x*y:0};
let titles=[],vl=0,vw=0,vh=0; // 이름표가 들어갈 수 있는 왼쪽, 오른쪽, 아래 끝
const spots=(c,tx,ty)=>{
  const k=goal.k,x=goal.x+tx*k,y=goal.y+ty*k,w=Math.max(c.w,c.say?c.aw:0),h=c.h+(c.say?18:0),d=c.sub?10:13;
  let best=null;
  for(const [i,[dx,dy,up]] of [[d,d+2,0],[d,-h-1,1],[-w-1,d+2,0],[-w-1,-h-1,1]].entries()){
    const box=[x+dx-2,y+dy-2,w+4,h+4];
    let cost=i*14+Math.max(0,vl+8-box[0])*40+Math.max(0,box[0]+box[2]-vw+8)*40+Math.max(0,6-box[1])*40+Math.max(0,box[1]+box[3]-vh+6)*40;
    for(const o of C.values()){
      if(o===c||!o.box||o.st==='idle')continue;
      cost+=over(box,o.box)*(o.sub?1:2)+(over(box,[o.box[4]-1,o.box[5]-1,15,17])?70:0);
    }
    for(const t of titles)cost+=over(box,t)*1.2;
    if(!best||cost<best.cost)best={cost,dx,dy,up,box:[...box,x,y]};
  }
  return best;
};
const label=(c,best=c.tx!=null&&spots(c,c.tx,c.ty))=>{
  if(!best)return;
  c.box=best.box;
  const at=`translate(${best.dx}px,${best.dy}px)`;
  if(c.at!==at){c.at=at;c.tag.style.transform=at;c.tag.classList.toggle('left',best.dx<0);c.tag.classList.toggle('up',!!best.up)}
};
const relabel=()=>{
  const edge=inset();vl=edge.l>14?edge.l-12:0;vw=stage.clientWidth-(edge.r>14?edge.r-10:0);vh=stage.clientHeight;
  titles=[...B.values()].filter(b=>b.w).map(b=>[goal.x+b.x*goal.k,goal.y+b.y*goal.k+(goal.k-1)*TITLE,Math.min(b.w*goal.k,wide(b.name?.textContent??'')*12+8),TITLE-2]);
  for(const c of C.values())c.box=null;
  for(const c of C.values())label(c);
};

/* 다음에 갈 곳 */
const send=(c,b,x,y,pace=1)=>{
  c.fid=b.id;c.r=[clamp(x,4,b.w-8),clamp(y,TITLE+4,b.h-8)];
  c.tx=b.x+c.r[0];c.ty=b.y+c.r[1];c.stiff=52*pace;c.damp=11.5*Math.sqrt(pace)*(pace<.5?1.25:1);
  if(c.x==null||calm){c.x=c.tx;c.y=c.ty;c.vx=c.vy=0;c.drawn=''}
  label(c);wake();
};
const rnd=(a,b)=>a+Math.random()*(b-a);
const plan=(a,c,now)=>{
  const b=B.get(rootOf(a.session));
  if(!b?.w){c.el.classList.add('hid');c.box=null;c.fid=null;return}
  c.el.classList.remove('hid');
  if(a.status==='idle'&&!a.back){
    const i=people(b.id).filter(x=>x.status==='idle').indexOf(a);
    send(c,b,b.w-26-i*16,b.h-28);c.next=now+6e4;return;
  }
  const o=b.tiles.get(a.tile),work=a.status==='work';
  if(!o){
    const boss=c.sub&&C.get(lead(b.id)?.id);
    if(boss&&boss!==c&&boss.r){ // 부모 곁을 떼로 다닌다
      const crew=people(b.id),i=crew.indexOf(a),turn=i*2.4+now/9e3,far=44+i%3*24;
      send(c,b,boss.r[0]+Math.cos(turn)*far*1.4,boss.r[1]+Math.sin(turn)*far,.6);
    }else send(c,b,b.w*rnd(.25,.6),TITLE+(b.h-TITLE)*rnd(.3,.65),.5);
    c.next=now+rnd(1500,3200);return;
  }
  const at=(x,y,p)=>send(c,b,o.x+clamp(x,6,o.w-10),TITLE+o.y+clamp(y,8,o.h-10),p);
  if(o.typing){follow(b,o);c.next=now+300;return}
  if(!work){ // 생각할 때는 머물러 있다가 가끔 조금 움직인다
    if(c.r&&c.phase){at(c.r[0]-o.x+rnd(-26,26),c.r[1]-o.y-TITLE+rnd(-16,16),.35)}
    else{const s=o.spot?.(o.lines?'end':0);s?at(s[2]+14,s[1]+4,.7):at(o.w*rnd(.3,.7),o.h*rnd(.35,.7),.7)}
    c.phase=1;c.next=now+rnd(2600,5200);return;
  }
  const write=/고치|쓰는|만드|넣|채우/.test(a.action);
  if(o.lines?.length){
    if(write){
      const fresh=o.lines.map((l,i)=>l.fresh?i:-1).filter(i=>i>=0),i=c.phase&&fresh.length?fresh[Math.random()*fresh.length|0]:'end',s=o.spot(i);
      at(s[2]+3,s[1]);c.phase=1;c.next=now+rnd(900,1900);return;
    }
    // 읽을 때는 줄 앞으로 갔다가 줄 끝까지 천천히 훑는다
    if(!c.phase){c.line=(c.line+1)%o.lines.length;if(!o.lines[c.line].text.trim())c.line=(c.line+1)%o.lines.length;const s=o.spot(c.line);at(s[0],s[1]);c.phase=1;c.next=now+520}
    else{const s=o.spot(c.line);at(Math.max(s[2],s[0]+30),s[1],.16);c.phase=0;c.next=now+rnd(950,1500)}
    return;
  }
  if(o.spot){const s=o.spot(0);c.phase=!c.phase;c.phase?at(s[2]+8,s[1]+rnd(-4,6)):at(rnd(s[0]+10,Math.max(s[0]+30,s[2])),s[1]+rnd(-3,14),.5);c.next=now+rnd(1100,2300);return}
  // 그림 위에서는 모서리와 안쪽을 오간다
  const points=[[o.w-8,o.h-8],[8,8],[o.w-8,8],[o.w*rnd(.25,.75),o.h*rnd(.25,.75)],[o.w*rnd(.3,.7),o.h*rnd(.3,.7)]];
  let best=null;
  for(const p of points){const s=spots(c,b.x+o.x+p[0],b.y+TITLE+o.y+p[1]),v=s.cost+Math.random()*60;if(!best||v<best[0])best=[v,p]}
  at(...best[1],rnd(.5,1.1));c.next=now+rnd(1100,2600);
};
const follow=(b,o)=>{
  const s=o.spot?.(o.caret??'end');if(!s)return;
  for(const a of people(b.id))if(a.tile===o.key&&a.status==='work'){const c=C.get(a.id);if(c)send(c,b,o.x+Math.min(s[2]+3,o.w-8),TITLE+o.y+s[1],2.2)}
};
const decide=()=>{
  if(document.hidden||off&&!replaying)return;
  const now=performance.now();
  for(const a of A.values()){
    const c=C.get(a.id);if(!c)continue;
    const b=c.fid&&B.get(c.fid);if(c.fid&&!b||c.fid===null)c.next=0; // 프레임이 사라졌거나 아직 없다
    if(b&&c.r&&(b.x+c.r[0]!==c.tx||b.y+c.r[1]!==c.ty)){c.next=0} // 프레임이 자리를 옮겼다
    if(replaying&&c.held){const f=B.get(rootOf(a.session));if(f)send(c,f,c.held[0]/1e3*f.w,c.held[1]/1e3*f.h);continue}
    if(now>=c.next&&!(calm&&c.r&&c.next))plan(a,c,now);
  }
};
setInterval(decide,120);

/* 그리기. 움직이는 것이 있을 때만 돌고, 창이 가려지면 멈춘다 */
let ticking=false,prev=0,painted=0;
const wake=()=>{if(!ticking&&!document.hidden){ticking=true;prev=performance.now()-16;requestAnimationFrame(tick)}};
const tick=now=>{
  if(document.hidden){ticking=false;return}
  if(now-prev<12){requestAnimationFrame(tick);return}
  const dt=Math.min(.034,(now-prev)/1e3);prev=now;painted++;
  const moved=camera(now);let going=moved;
  for(const set of [C.values(),ghosts])for(const c of set){
    if(c.x==null||c.tx==null)continue;
    const ax=c.tx-c.x,ay=c.ty-c.y,rest=Math.abs(ax)+Math.abs(ay)<.25&&Math.abs(c.vx)+Math.abs(c.vy)<2;
    if(rest){c.vx=c.vy=0}
    else{c.vx+=(ax*c.stiff-c.vx*c.damp)*dt;c.vy+=(ay*c.stiff-c.vy*c.damp)*dt;c.x+=c.vx*dt;c.y+=c.vy*dt;going=true}
    if(rest&&!moved&&c.drawn)continue;
    c.drawn=1;c.el.style.transform=`translate3d(${(view.x+c.x*view.k).toFixed(1)}px,${(view.y+c.y*view.k).toFixed(1)}px,0)`;
  }
  if(going)requestAnimationFrame(tick);else ticking=false;
};
document.addEventListener('visibilitychange',()=>{ticking=false;if(!document.hidden)wake()});

/* 물결, 도구가 끝난 순간, 쪽지 */
const ripple=(x,y,c,size=44)=>{
  if(calm||document.hidden)return;
  const r=el('i','ring'),s=size/view.k;
  r.style.cssText=`left:${x-s/2}px;top:${y-s/2}px;width:${s}px;height:${s}px;border-width:${2/view.k}px;color:${c}`;
  world.append(r);r.animate([{transform:'scale(.15)',opacity:1},{transform:'scale(1)',opacity:0}],{duration:620,easing:'cubic-bezier(.1,.6,.3,1)'}).onfinish=()=>r.remove();
};
const pulse=p=>{
  const a=A.get(p.agent),c=C.get(p.agent);if(!a||!c||c.x==null)return;
  warmUp(rootOf(a.session),1);if(calm||!c.fid)return;
  const arrow=c.el.firstChild;arrow.animate([{transform:'scale(1)'},{transform:'scale(.72)',offset:.35},{transform:'none'}],{duration:260});
  ripple(c.x,c.y,c.col,30);
};
const spotOf=id=>{const c=C.get(lead(id)?.id),b=B.get(id);return c?.x!=null&&c.fid===id?[c.x,c.y,c.col]:b?.w?[b.x+b.w/2,b.y+b.h/2,'#fff']:null};
const arc=(from,to)=>{
  const p=spotOf(from),q=spotOf(to);if(!p||!q)return;
  warmUp(from,2);warmUp(to,2);
  const [x,y,c]=p,[u,v]=q,dx=u-x,dy=v-y,bend=Math.min(.22,60/Math.hypot(dx,dy)+.1),d=`M${x} ${y}Q${(x+u)/2-dy*bend} ${(y+v)/2+dx*bend-20} ${u} ${v}`;
  const path=document.createElementNS(NS,'path');path.setAttribute('class','trail');path.setAttribute('d',d);path.setAttribute('pathLength','1');path.style.stroke=c;lines.append(path);
  const hit=()=>{const t=B.get(to);if(!t)return;t.el.style.setProperty('--hail',c);t.el.classList.remove('hail');void t.el.offsetWidth;t.el.classList.add('hail');setTimeout(()=>t.el.classList.remove('hail'),1200)};
  if(calm){path.style.strokeDasharray='none';hit();setTimeout(()=>path.remove(),1200);return}
  const dot=el('i','spark');dot.style.cssText=`offset-path:path("${d}");background:${c};width:${9/view.k}px;height:${9/view.k}px`;world.append(dot);
  path.animate([{strokeDashoffset:1},{strokeDashoffset:0}],{duration:460,easing:'ease-out',fill:'forwards'});
  dot.animate([{offsetDistance:'0%'},{offsetDistance:'100%'}],{duration:900,delay:160,easing:'cubic-bezier(.5,0,.2,1)',fill:'both'}).onfinish=()=>{dot.remove();ripple(u,v,c,60);hit()};
  path.animate([{opacity:1},{opacity:1,offset:.75},{opacity:0}],{duration:1700,fill:'forwards'}).onfinish=()=>path.remove();
};
