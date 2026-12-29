const timeline=[],liveSessions=new Map(),liveAgents=new Map(),liveLog=[],samples=new Map();
const slider=$('nav input'),speed=$('#speed'),play=$('#play');
let bytes=0,checkpoint=0,rate=1,playing=false,index=0,lastTick=0;
let currentDesk={rooms:[],asks:[]};
const trim=now=>{
  while(timeline.length&&(bytes>60000000||now-timeline[0].at>3600000)){
    const item=timeline.shift();bytes-=item.size;index=Math.max(0,index-1);
    if(item.url)URL.revokeObjectURL(item.url);
  }
};
const save=(kind,data,blob)=>{
  const at=Date.now(),json=JSON.stringify(data);
  const size=128+json.length*2+(blob?.size||0);
  timeline.push({kind,at,json,size,url:blob&&URL.createObjectURL(blob)});
  bytes+=size;trim(at);
};
// 커서 자리는 프레임 안에서의 비율(천분율)로 적어 창 크기가 달라져도 맞는다
const share=c=>{const b=B.get(c.fid);return[Math.round((c.x-b.x)/b.w*1000),Math.round((c.y-b.y)/b.h*1000)]};
const snapshot=()=>({points:replaying?[]:[...C].filter(([,c])=>c.r&&B.get(c.fid)?.w).map(([id,c])=>[id,...share(c)]),sessions:[...liveSessions.values()],agents:[...liveAgents.values()],log:liveLog.slice(),desk:currentDesk});
const capture=()=>{
  if(Date.now()-checkpoint<10000)return;
  checkpoint=Date.now();save('all',snapshot());
};
const oldFrame=id=>{
  for(let i=index-1;i>=0;i--){
    const item=timeline[i];
    if(item.kind==='frame'&&item.at<=position&&JSON.parse(item.json)===id)return item.url;
  }
};
const sample=async r=>{
  if(!r.frame||Date.now()-(samples.get(r.id)||0)<10000)return;
  samples.set(r.id,Date.now());
  try{
    const response=await fetch('/desk/frame/'+encodeURIComponent(r.id));
    if(response.ok&&response.headers.get('content-type')?.startsWith('image/'))save('frame',r.id,await response.blob());
  }catch{}
};
const marks=[];
const mark=(at,title)=>{
  const node=el('i','mark');node.title=title;$('#track').append(node);marks.push({at,node});
};
const receive=(kind,data)=>{
  if(kind==='update'){
    for(const a of data.agents)if(a.status==='done'&&liveAgents.get(a.id)?.status!=='done')
      mark(a.at, data.sessions.find(s=>s.id===a.session)?.title||liveSessions.get(a.session)?.title||a.name);
    for(const e of data.effects||[])if(e.key)mark(Date.now(),e.label);
  }
  if(kind==='desk'){
    currentDesk=data;data.rooms.forEach(sample);
  }else if(kind==='gone'){
    for(const id of data){liveSessions.delete(id);liveAgents.delete(id)}
  }else{
    if(kind==='all'){liveSessions.clear();liveAgents.clear();liveLog.length=0}
    for(const s of data.sessions)liveSessions.set(s.id,s);
    for(const a of data.agents)liveAgents.set(a.id,a);
    liveLog.push(...data.log);if(liveLog.length>90)liveLog.splice(0,liveLog.length-90);
  }
  if(kind==='all'){checkpoint=Date.now();save('all',{...snapshot(),restart:true})}else save(kind,data);
  if(!replaying)applyEvent(kind,data);
};
const applyEvent=(kind,data)=>{
  if(kind==='desk')drawDesk(data);
  if(kind==='all'){reset(data);if(replaying)restorePointers(data.points||[],true);drawDesk(data.desk||currentDesk)}
  if(kind==='gone')gone(data);
  if(kind==='update')take(data);
};
const seek=target=>{
  const first=timeline.findIndex(e=>e.kind==='all');if(first<0)return;
  replaying=true;position=Math.max(target,timeline[first].at);
  document.body.classList.add('past');document.body.classList.remove('exhibit');goHome();arrange();
  index=timeline.findLastIndex(e=>e.kind==='all'&&e.at<=position);
  advance(true);side();
};
const advance=seeking=>{
  let desk;
  while(index<timeline.length&&timeline[index].at<=position){
    const {kind,json}=timeline[index++],data=JSON.parse(json);
    if(kind==='frame'){desk=true;continue}
    if(kind==='points'){restorePointers(data,seeking);continue}
    if(kind==='preview'){
      for(const [id,b] of B){
        const key=data.split('?')[0],tile=b.tiles.get(key);
        if(tile||dud.delete(key)){if(tile)tile.rev=null;draw(id)}
      }
      continue;
    }
    if(kind==='all'&&!seeking&&!data.restart)continue;
    if(kind==='desk'||kind==='all')desk=false;
    applyEvent(kind,seeking&&kind==='update'?{...data,effects:[],pulse:[]}:data);
  }
  if(desk)for(const b of B.values())if(b.room){
    const src=oldFrame(b.id.slice(5));if(src&&b.src!==src)showFrame(b,src);
  }
};
const pause=()=>{playing=false;put(play,'재생')};
const live=()=>{
  pause();replaying=false;document.body.classList.remove('past');
  for(const c of C.values()){c.held=null;c.next=0}
  goHome();arrange();applyEvent('all',snapshot());side();slider.value=slider.max;
};
$('#now').onclick=live;
slider.oninput=()=>{pause();seek(Date.now()-3600000+Number(slider.value));beat()};
speed.onclick=()=>{rate=rate===1?8:rate===8?30:1;put(speed,rate+'배')};
play.onclick=()=>{
  if(playing)return pause();
  if(!replaying)seek(Date.now()-3600000);
  playing=true;lastTick=performance.now();put(play,'일시정지');
};
const beat=()=>{
  const now=Date.now(),time=performance.now();
  if(playing){
    position+=(time-lastTick)*rate;lastTick=time;
    if(position>=now)live();else advance(false);
  }
  if(replaying)slider.value=3600000-(now-position);
  if(replaying)slider.style.setProperty('--played',100*slider.value/3600000+'%');
  put($('output'),hm(clock()));
};
setInterval(()=>{if(!document.hidden&&(playing||Date.now()-beaten>240)){beaten=Date.now();beat()}},50);
let beaten=0;
setInterval(()=>{
  if(document.hidden)return;
  countdown();retire();
  for(const {at,node} of marks)node.style.left=100-(Date.now()-at)/36000+'%';
  while(marks.length&&Date.now()-marks[0].at>3600000)marks.shift().node.remove();
},250);
setInterval(()=>{capture();trim(Date.now());if(replaying&&timeline.length&&position<timeline[0].at)seek(timeline[0].at)},1000);
const es=new EventSource('/events');
es.onopen=()=>{off=false;document.body.classList.remove('off');side()};
let edition='';
es.addEventListener('edition',e=>{if(edition&&edition!==e.data)location.reload();edition=e.data});
es.onerror=()=>{off=true;document.body.classList.add('off');put($('#count'),hm(lastWord)+'에 연결이 끊겼어요')};

for(const kind of ['all','gone','message'])es.addEventListener(kind,e=>receive(kind==='message'?'update':kind,JSON.parse(e.data)));
const connectDesk=()=>{
  const source=new EventSource('/desk/events');
  const update=e=>receive('desk',JSON.parse(e.data));
  source.onmessage=update;source.addEventListener('state',update);
  source.onerror=()=>{
    source.close();
    if(currentDesk.rooms.length||currentDesk.asks.length)receive('desk',{rooms:[],asks:[]});
    setTimeout(connectDesk,3000);
  };
};
connectDesk();

const previewFor=async tile=>{
  const key=tile.key+'?r='+tile.rev;
  if(replaying){
    for(let i=index-1;i>=0;i--){
      const entry=timeline[i];
      if(entry.kind==='preview'&&JSON.parse(entry.json)===key)return fetch(entry.url);
    }
    return Response.json({});
  }
  const response=await fetch('/preview/'+key);
  if(response.ok)save('preview',key,await response.clone().blob());
  return response;
};
// 첫 화면에 실려 온 글도 되감기에 남긴다
const keepText=(tile,data)=>{const key=tile.key+'?r='+tile.rev;if(BOOT.texts[key]){delete BOOT.texts[key];save('preview',key,new Blob([JSON.stringify(data)],{type:'application/json'}))}};
const recordPointers=()=>{
  if(replaying||calm||off||document.hidden)return;
  const points=[];
  for(const [id,c] of C){
    if(!c.r||!B.get(c.fid)?.w)continue;
    const [x,y]=share(c);
    if(x===c.savedX&&y===c.savedY)continue;
    c.savedX=x;c.savedY=y;
    points.push([id,x,y]);
  }
  if(points.length)save('points',points);
};
const restorePointers=(points,jump)=>{
  for(const [id,x,y] of points){
    const c=C.get(id),a=A.get(id),b=a&&B.get(rootOf(a.session));if(!c||!b?.w)continue;
    c.held=[x,y];send(c,b,x/1000*b.w,y/1000*b.h);
    if(jump||calm){c.x=c.tx;c.y=c.ty;c.vx=c.vy=0;c.drawn=0;wake()}
  }
};
setInterval(recordPointers,250);
// 서버가 첫 화면 자료를 함께 실어 보낸다. 빈 껍데기가 먼저 뜨지 않는다.
if(BOOT)receive('all',BOOT);
setTimeout(()=>{opening=false},1600);
