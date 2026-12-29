#!/usr/bin/env node
// 이 맥에 기록이 안 남는 AI(웹 ChatGPT 등)를 작업 화면에 띄운다. 실제로 시킨 일만 적는다.
// node say.mjs --who GPT --room "해돋이 문구" --on chatgpt.com --do "문구 쓰는 중" [--file 결과.txt] [--status work|think|idle|done]
const o = {}; const a = process.argv.slice(2);
for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1];
const r = await fetch(`http://127.0.0.1:${process.env.PORT ?? 5660}/say`, { method: 'POST', headers: { 'x-agent-canvas': '1' }, body: JSON.stringify(o) });
console.log(r.status, await r.text());
