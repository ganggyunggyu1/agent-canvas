// 카메라. '자동'은 전체를 보다가 10초마다 가장 바쁜 곳으로 다가갔다가 돌아온다.
let view={x:0,y:0,k:1},goal={x:0,y:0,k:1},flight=null,mode='auto',hand=false;
const auto={at:performance.now(),until:0,close:null,last:null,wide:10e3,near:6500,rest:20e3};
const camera=now=>{ // 한 장면을 그릴 때마다 부른다. 움직였으면 참
  if(!flight)return false;
  const {from,to,t0,time}=flight;
  if(flight.free){ // 손으로 밀 때는 손을 바로 따라간다
    const e=calm?1:.34;let far=0;
    for(const p of ['x','y','k']){const d=to[p]-view[p];view[p]+=d*e;far+=Math.abs(d)*(p==='k'?200:1)}
    if(far<.4){view={...to};flight=null}
  }else{
    const t=calm?1:Math.min(1,(now-t0)/time),e=t<.5?8*t**4:1-(-2*t+2)**4/2;
    const k=from.k*(to.k/from.k)**e,u=Math.abs(to.k-from.k)<1e-3?e:(k-from.k)/(to.k-from.k);
    view={k,x:mix(from.x,to.x,u),y:mix(from.y,to.y,u)};
    if(t>=1){view={...to};flight=null}
  }
  world.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.k})`;
  if(!flight){world.style.willChange='';world.style.setProperty('--z',(1/view.k).toFixed(3))}
  return true;
};
const fly=(to,time=1300,free=false)=>{
  if(['x','y','k'].every(p=>Math.abs(to[p]-goal[p])<.01)&&!flight&&Math.abs(view.k-to.k)<1e-3&&Math.abs(view.x-to.x)<.1)return;
  goal=to;flight={from:{...view},to,t0:performance.now(),time,free};world.style.willChange='transform';
  if(!free)world.style.setProperty('--z',(1/to.k).toFixed(3));
  document.body.classList.toggle('near',!phone()&&(to.k>all.k*1.04||Math.abs(to.x-all.x)>40)); // 다가가면 접힌 목록 뒤에 판을 깐다
  relabel();wake();
};
const frameOn=(ids,max=3)=>{
  const list=ids.map(i=>B.get(i)).filter(b=>b?.w);if(!list.length)return{...all};
  const W=stage.clientWidth,H=stage.clientHeight,p=inset(),x=Math.min(...list.map(b=>b.x)),y=Math.min(...list.map(b=>b.y)),r=Math.max(...list.map(b=>b.x+b.w)),q=Math.max(...list.map(b=>b.y+b.h));
  const l=Math.max(p.l,40),e=Math.max(p.r,40),t=p.t+8,b=Math.max(p.b,24),k=Math.min(max,(W-l-e)/(r-x),(H-t-b)/(q-y));
  // 가장자리 프레임을 잡아도 바깥 빈 곳이 보이지 않게 판의 끝에서 멈춘다
  const every=[...B.values()].filter(b=>b.w),stop=(v,lo,hi,from,to)=>(to-from)*k>hi-lo?clamp(v,hi-to*k,lo-from*k):v;
  return{k,
    x:stop(l+(W-l-e)/2-(x+r)/2*k,p.l,W-p.r,Math.min(...every.map(b=>b.x)),Math.max(...every.map(b=>b.x+b.w))),
    y:stop(t+(H-t-b)/2-(y+q)/2*k,p.t,H-p.b,Math.min(...every.map(b=>b.y)),Math.max(...every.map(b=>b.y+b.h)))};
};
const aim=(time=1100)=>{ // 자리가 바뀌거나 볼 곳이 바뀌었을 때
  if(focus&&!B.has(focus))focus=null;
  main.classList.toggle('focused',!!focus);syncForm();
  if(phone()){world.style.transform='';view={x:0,y:0,k:1};goal={...view};flight=null;world.style.setProperty('--z','1')
    for(const b of B.values())b.el.classList.toggle('large',b.id===focus);wake();showMode();return}
  if(focus)fly(frameOn([focus]),time);
  else if(auto.close)fly(frameOn(auto.close,2.15),time);
  else if(!hand)fly({...all},time);
  showMode();
};
const goHome=()=>{hand=false;focus=null;auto.close=null;auto.at=performance.now();aim();side()};
const look=id=>{
  hand=false;auto.close=null;focus=focus===id?null:id;
  if(focus&&!B.has(focus)&&seat())arrange();else aim();side();
};
const showMode=()=>{
  for(const m of ['auto','all','follow'])$('#'+m).setAttribute('aria-pressed',mode===m);
  $('#auto').classList.toggle('held',mode==='auto'&&performance.now()<auto.until);
  $('#all').classList.toggle('back',!!(focus||hand||auto.close));
};
const setMode=m=>{mode=m;auto.until=m==='auto'?0:auto.until;auto.last=null;goHome();if(m==='auto')auto.at=performance.now()-auto.wide+1200};
$('#auto').onclick=()=>setMode('auto');$('#all').onclick=()=>setMode('all');$('#follow').onclick=()=>setMode('follow');

/* 사람이 손을 대면 그 자리에서 멈추고, 20초 동안 가만있으면 이어 간다 */
let touched=performance.now(),lastX=null,lastY=null;
const touch=()=>{
  touched=performance.now();
  if(document.body.classList.contains('exhibit')){document.body.classList.remove('exhibit');arrange()}
  if(mode!=='auto')return;
  auto.until=touched+auto.rest;
  if(auto.close){if(flight){goal={...view};flight=null;world.style.willChange='';world.style.setProperty('--z',(1/view.k).toFixed(3));relabel()}auto.close=null;hand=true}
  showMode();
};
addEventListener('pointermove',e=>{const far=lastX===null?0:Math.abs(e.clientX-lastX)+Math.abs(e.clientY-lastY);if(lastX===null||far>2){lastX=e.clientX;lastY=e.clientY;if(far)touch()}},{passive:true});
for(const k of ['pointerdown','keydown','wheel','touchstart'])addEventListener(k,touch,{passive:true,capture:true});
const grab=()=>{if(focus){focus=null;main.classList.remove('focused');syncForm()}hand=true;auto.close=null};
const zoomAt=(e,times)=>{
  const r=stage.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,k=clamp(goal.k*times,.4,5);
  fly({x:x-(x-goal.x)*k/goal.k,y:y-(y-goal.y)*k/goal.k,k},0,true);
};
stage.addEventListener('wheel',e=>{
  if(phone())return;
  e.preventDefault();grab();
  if(e.ctrlKey||e.metaKey)zoomAt(e,Math.exp(-e.deltaY*.01));
  else fly({...goal,x:goal.x-e.deltaX,y:goal.y-e.deltaY},0,true);
  showMode();
},{passive:false});
// 앱 창(WebKit)은 오므리기를 다른 이름으로 알려 준다
let pinch=1;
stage.addEventListener('gesturestart',e=>{e.preventDefault();pinch=1;touch()});
stage.addEventListener('gesturechange',e=>{if(phone())return;e.preventDefault();grab();zoomAt(e,e.scale/pinch);pinch=e.scale;touch();showMode()});

const busiest=()=>[...B.values()].filter(b=>b.w&&(b.room?!b.idle:b.live)).map(b=>({b,v:(heatOf(b.id)+.2)*(b.id===auto.last?.3:1)*(b.media||b.room?1.35:1)})).sort((p,q)=>q.v-p.v);
const director=()=>{
  const now=performance.now(),c=document.body.classList;
  if(document.hidden||off&&!replaying)return;
  const typingNow=form.contains(document.activeElement)&&form.elements[0].value;
  if(now-touched>60e3&&!phone()&&!c.contains('exhibit')&&!c.contains('recording')&&!c.contains('past')&&!typingNow&&!dialog.open){c.add('exhibit');arrange()}
  if(calm||phone()||dialog.open||typingNow)return;
  if(mode==='follow'){
    const top=busiest()[0];
    if(top&&now-auto.at>6000&&focus!==top.b.id){auto.at=now;auto.last=focus=top.b.id;aim();side()}
    return;
  }
  if(mode!=='auto'||now<auto.until)return;
  if($('#auto').classList.contains('held'))showMode();
  if(hand||focus){goHome();return}
  if(auto.close){if(now-auto.at>auto.near){auto.close=null;auto.at=now;fly({...all},1500);showMode()}return}
  if(now-auto.at<auto.wide)return;
  const [one,two]=busiest();auto.at=now;
  if(!one||B.size<3)return;
  const pair=two&&two.v>one.v*.6&&frameOn([one.b.id,two.b.id],2.15).k>1.7;
  const ids=pair?[one.b.id,two.b.id]:[one.b.id],to=frameOn(ids,2.15);
  if(to.k<1.25)return;
  auto.last=one.b.id;auto.close=ids;fly(to,1700);showMode();
};
setInterval(director,250);
