#!/usr/bin/env bash
# Smoke test of the full stack (compose.app.yml) in its own compose project, which is removed at the end.
#
#   bash scripts/smoke.sh                 build the images and test them
#   SMOKE_BUILD=0 bash scripts/smoke.sh   test images that already exist (TEG_API_IMAGE, TEG_MIGRATOR_IMAGE, TEG_WEB_IMAGE)
#
# Environment: SMOKE_WEB_PORT (default 18080), SMOKE_TIMEOUT (seconds, default 180).
# Needs: Docker with Compose v2, and curl.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Fixed on purpose: the teardown removes this project's volumes, so it must never be a project that holds data.
readonly PROJECT=teg-smoke
export TEG_WEB_BIND=127.0.0.1
export TEG_WEB_PORT="${SMOKE_WEB_PORT:-18080}"
readonly BASE="http://127.0.0.1:${TEG_WEB_PORT}"
readonly WAIT="${SMOKE_TIMEOUT:-180}"

tmp="$(mktemp -d)"

compose() { docker compose -p "$PROJECT" -f compose.app.yml "$@"; }

cleanup() {
  local status=$?
  if [[ $status -ne 0 ]]; then
    compose ps -a || true
    compose logs --no-color --tail=100 || true
  fi
  compose down --volumes --remove-orphans || true
  rm -rf "$tmp"
  exit "$status"
}
trap cleanup EXIT

fail() {
  echo "SMOKE FAIL: $*" >&2
  exit 1
}

pass() { echo "SMOKE ok: $*"; }

# request METHOD PATH [JSON]: leaves the answer in STATUS, HEADERS and BODY.
request() {
  local args=(--silent --show-error --max-time 30 --request "$1"
    --dump-header "$tmp/headers" --output "$tmp/body" --write-out '%{http_code}')
  if [[ $# -ge 3 ]]; then
    args+=(--header 'Content-Type: application/json' --data "$3")
  fi
  : >"$tmp/headers"
  : >"$tmp/body"
  STATUS="$(curl "${args[@]}" "${BASE}$2")" || fail "$1 $2: no answer"
  HEADERS="$(<"$tmp/headers")"
  BODY="$(<"$tmp/body")"
}

expect_status() { [[ $STATUS == "$1" ]] || fail "$2: expected HTTP $1, got $STATUS. Body: ${BODY:0:500}"; }
expect_body() { [[ $BODY == *"$1"* ]] || fail "$2: the body does not contain '$1'. Body: ${BODY:0:500}"; }
expect_header() { [[ ${HEADERS,,} == *"${1,,}"* ]] || fail "$2: missing header '$1'. Headers: $HEADERS"; }

compose down --volumes --remove-orphans
if [[ ${SMOKE_BUILD:-1} == 1 ]]; then
  compose build
fi
compose up --detach --no-build --wait --wait-timeout "$WAIT"

request GET /
expect_status 200 'GET /'
expect_body '<app-root' 'GET /'
expect_header 'Cache-Control: no-cache' 'GET /'
pass 'the web serves index.html, not cached'

[[ $BODY =~ src=\"(main-[A-Za-z0-9_-]+\.js)\" ]] || fail 'index.html does not reference a hashed main-*.js'
asset="/${BASH_REMATCH[1]}"

request GET /games/smoke-deep-link
expect_status 200 'SPA fallback'
expect_body '<app-root' 'SPA fallback'
expect_header 'Cache-Control: no-cache' 'SPA fallback'
pass 'a client route falls back to index.html'

request GET "$asset"
expect_status 200 "GET $asset"
expect_header 'Cache-Control: public, max-age=31536000, immutable' "GET $asset"
pass "hashed assets are cached for good ($asset)"

request GET /chunk-MISSING0.js
expect_status 404 'a missing asset'
pass 'a missing asset is a 404, not index.html'

request POST /api/games '{"participants":[{"name":"Smoke","kind":"Human","color":"Azul"},{"name":"Robot","kind":"Bot","color":"Rojo"}]}'
expect_status 201 'POST /api/games'
[[ $BODY =~ \"id\":\"([0-9a-fA-F-]{36})\" ]] || fail "POST /api/games: no game id. Body: ${BODY:0:500}"
game="${BASH_REMATCH[1]}"
pass "a game is created through the web proxy ($game)"

request GET "/api/games/$game"
expect_status 200 'GET the game'
expect_body "\"id\":\"$game\"" 'GET the game'
expect_body '"name":"Smoke"' 'GET the game'
pass 'the game is read back from the database'

echo 'SMOKE PASSED'
