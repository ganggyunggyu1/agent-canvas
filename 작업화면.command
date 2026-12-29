#!/bin/zsh
# 두 번 누르면 작업 화면을 켜고 브라우저로 연다. 끄기: 작업화면.command stop / 브라우저 없이 켜기: 작업화면.command quiet
cd "${0:A:h}"
URL=http://127.0.0.1:${PORT:-5660}; PIDFILE=.server.pid
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
running() { [[ -f $PIDFILE ]] && ps -o command= -p "$(<$PIDFILE)" 2>/dev/null | grep -q 'server.mjs'; }
if [[ $1 == stop ]]; then running && kill "$(<$PIDFILE)" && echo "껐어요."; rm -f $PIDFILE; exit 0; fi
if ! running; then
  nohup node "$PWD/server.mjs" > .server.log 2>&1 &!
  echo $! > $PIDFILE
  for _ in {1..40}; do curl -s -o /dev/null $URL && break; sleep 0.25; done
fi
if running; then echo "켜져 있어요. $URL"; [[ $1 == quiet ]] || open $URL; else echo "켜지 못했어요."; cat .server.log; exit 1; fi
