#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tmp=$(cd "$tmp" && pwd -P)
repo="$tmp/source tree"
mkdir -p "$repo/mac"
cp build.sh "$repo/mac/"
touch "$repo/server.mjs"
check_root() {
  local actual
  actual=$(bash "$repo/mac/build.sh" --print-root)
  [[ "$actual" == "$1" ]] || { echo "서버 경로 오류: $actual"; exit 1; }
  printf %s "$actual" > "$tmp/root.txt"
}
check_root "$repo"
cat > "$tmp/main.swift" <<'SWIFT'
print(Service.configured().map(\.name).joined(separator:","))
SWIFT
swiftc Services.swift "$tmp/main.swift" -o "$tmp/check"
[[ $("$tmp/check") == server ]]
[[ $("$tmp/check" --dump) == server,deskd ]]
echo "PASS 저장소 서버 단독 실행과 시험용 서비스 선택"
mkdir -p "$tmp/live/desk"
touch "$tmp/live/server.mjs"
check_root "$tmp/live"
[[ $("$tmp/check") == server ]]
touch "$tmp/live/desk/deskd.mjs"
[[ $("$tmp/check") == server,deskd ]]
echo "PASS live 서버 우선 선택과 deskd 파일 확인"
if [[ ${1:-} == --paths-only ]]; then exit 0; fi

app="작업 화면.app"
bin="$app/Contents/MacOS/Canvas"
[[ -x "$bin" && -x agent-desk && -x agent-tidy ]] || { echo "실행 파일 없음"; exit 1; }
codesign --verify --strict "$app"
plutil -lint "$app/Contents/Info.plist"
[[ $(du -sk "$app" agent-desk agent-tidy | awk '{s+=$1} END{print s}') -lt 20480 ]]
./agent-tidy --self-test
node test.mjs "$bin" "$@"
