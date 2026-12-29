import {createServer} from 'node:http'
import {rmSync} from 'node:fs'
const path = process.env.DESK_HOME + '/desk.sock'
rmSync(path, {force:true})
const clients = new Set()
const state = {chrome:{on:true}, rooms:[{status:'work',id:'sample'}], asks:[]}
const emit = res => res.write('event: state\r\ndata: '+JSON.stringify(state)+'\r\n\r\n')
createServer((req,res)=>{
  if(req.url==='/events'){
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    clients.add(res)
    req.on('close',()=>clients.delete(res))
    return emit(res)
  }
  if(req.url==='/ask') state.asks.push({id:'a1',title:'연결을 허용해 주세요',kind:'web',
    who:'시험 작업자',press:'Authorize → Allow Access',until:Date.now()+300000})
  if(req.url==='/ask/a1/done') state.asks=[]
  if(req.url==='/disconnect') for(const c of clients)c.end()
  else clients.forEach(emit)
  res.end('{"id":"a1"}')
}).listen(path)
