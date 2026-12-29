import {spawn,execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,existsSync,copyFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
const dir=mkdtempSync('./check-')
const port=createServer().listen(0,'127.0.0.1')
await once(port,'listening')
const env={...process.env,DESK_HOME:dir,PORT:String(port.address().port),HOME:process.cwd()+'/'+dir,TMPDIR:process.cwd()+'/'+dir}
port.close()
const deadline=Date.now()+48000
const waitFor=async (label,check)=>{
  while(Date.now()<deadline){
    if(check()){console.log('PASS',label);return}
    await sleep(120)
  }
  throw Error(label)
}
const front=(...args)=>execFileSync('./front',args,{encoding:'utf8',timeout:3000}).trim()
const focus=()=>front().split(' 손쉼')[0]
const before=focus()
const read=()=>JSON.parse(readFileSync(dir+'/dump.json','utf8'))
const post=path=>execFileSync('/usr/bin/curl',['-fsS','-m','2','--unix-socket',dir+'/desk.sock','-X','POST','http://localhost/'+path])
const live=process.argv.includes('--desktop')
const app=spawn(process.argv[2],[live?'--test-ui':'--dump'],{env,stdio:'inherit'})
const stop=async child=>{
  if(!child || child.exitCode!==null || child.signalCode)return
  const done=once(child,'exit')
  child.kill('SIGTERM')
  await Promise.race([done,sleep(3000,null,{ref:false}).then(()=>child.kill('SIGKILL'))])
  await done
}
let display
try{
  await waitFor('첫 상태',()=>existsSync(dir+'/dump.json')&&read().connected&&read().badge==='')
  assert.equal(focus(),before)
  console.log('PASS 앞 앱과 위 창, 마우스 유지')
  post('ask')
  await waitFor('메뉴 숫자 1',()=>read().badge===' 1')
  const lostAt=Date.now()
  post('disconnect')
  await waitFor('연결 끊김',()=>!read().connected)
  await waitFor('다시 연결',()=>read().connected&&read().badge===' 1')
  console.log('재연결',Date.now()-lostAt,'ms')
  assert.ok(Date.now()-lostAt<4000)
  const url='http://127.0.0.1:'+env.PORT+'/?app=1'
  await waitFor('WKWebView 주소와 제목',()=>read().title==='작업 화면'&&read().url===url)
  await waitFor('panel',()=>existsSync(dir+'/panel.png'))
  copyFileSync(dir+'/panel.png','panel.png')
  if(process.argv.includes('--capture')){
    const driver=await import(env.DESK_PLAYWRIGHT || 'playwright')
    const chromium=driver.chromium ?? driver.default.chromium
    const browser=await chromium.launch({headless:true,env,timeout:8000})
    try{
      const page=await browser.newPage({viewport:{width:1120,height:720}})
      await page.goto(url,{timeout:6000})
      await page.getByText('연결을 허용해 주세요',{exact:true}).first().waitFor({timeout:4000})
      await page.screenshot({path:'canvas-web.png',timeout:4000})
      await page.close()
    }finally{await browser.close()}
    assert.ok(readFileSync('canvas-web.png').length>4096)
  }
  post('ask/a1/done')
  await waitFor('메뉴 숫자 0',()=>read().badge==='')
  for(const key of ['server','deskd']){
    const pid=read()[key]
    assert.ok(pid>1)
    process.kill(pid,'SIGKILL')
    await waitFor(key+' 재시작',()=>read()[key]>1&&read()[key]!==pid&&read().connected)
  }
  if(live){
    const beforeScreens=front().split("|").length
    const positions=front('--positions')
    display=spawn('./agent-desk',[],{env:{...env,DESK_TEST:'1'}})
    await waitFor('가상 화면',()=>front().includes('2560x1440')&&front('--positions')===positions && front().split('|').length>beforeScreens)
    await stop(display)
    await sleep(1500)
    assert.equal(front('--positions'),positions)
    console.log('PASS 종료 뒤 창 위치')
  } else console.log('SKIP 실제 메뉴 막대와 화면 배치 (--desktop)')
}finally{
  await stop(display)
  await stop(app)
  rmSync(dir,{recursive:true,force:true})
}
