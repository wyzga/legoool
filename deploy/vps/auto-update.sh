#!/usr/bin/env bash
# HEJ WISŁA GOOOL! Online — automatic server updates (run every minute by legoool-autoupdate.timer).
# Installed by setup-vps.sh as /usr/local/sbin/legoool-autoupdate (a copy, so a checkout reset never
# rewrites the script while it runs). Log: journalctl -u legoool-autoupdate
#
# For each installed environment (/opt/legoool-test -> branch test, /opt/legoool-prod -> branch main):
#   - fetch the branch; nothing new -> nothing to do
#   - new commits that touch the server (server/, src/game/, src/fortress/, roster, packages, deploy/vps/) -> run that
#     commit's setup-vps.sh (checkout, npm ci, unit files, restart, health check)
#   - new commits that don't -> just move the checkout forward (no restart, no dropped matches)
#   - prod waits for activeMatches == 0 before a restart, at most PROD_MAX_WAIT seconds
#   - prod does not restart at all while the Strefa is open (/health strefaOpen), at most STREFA_MAX_WAIT seconds
set -uo pipefail

PROD_MAX_WAIT="${PROD_MAX_WAIT:-1800}"
STREFA_MAX_WAIT="${STREFA_MAX_WAIT:-21600}" # a venue's tournament (/health strefaOpen): up to 6 h without a restart
STATE_DIR="${STATE_DIR:-/var/lib/legoool-autoupdate}"
SERVER_PATHS=(server src/game src/fortress public/assets/roster.json package.json package-lock.json deploy/vps)

# systemd's PATH has no user-installed Node / npm: put the directory of the real node binary first
if NODE_REAL="$(readlink -f "$(command -v node 2>/dev/null)" 2>/dev/null)" && [ -x "$NODE_REAL" ]; then
  export PATH="$(dirname "$NODE_REAL"):$PATH"
fi

mkdir -p "$STATE_DIR"
exec 9> "$STATE_DIR/lock"
flock -n 9 || exit 0

log() { echo "[$1] $2"; }

update_env() {
  local env="$1" dir="$2" branch="$3" port="$4"
  [ -d "$dir/.git" ] || return 0
  # root runs git here: the checkout (and .git) belong to root, never to the service user
  local git=(git -C "$dir")
  [ "$(stat -c %U "$dir/.git")" = "root" ] || chown -R root:root "$dir"
  if ! "${git[@]}" fetch -q origin "$branch"; then
    log "$env" "git fetch failed"
    return 1
  fi
  local local_sha remote_sha
  local_sha="$("${git[@]}" rev-parse HEAD)"
  remote_sha="$("${git[@]}" rev-parse FETCH_HEAD)"
  local pending="$STATE_DIR/$env.pending"
  if [ "$local_sha" = "$remote_sha" ]; then
    rm -f "$pending"
    return 0
  fi

  local changed
  changed="$("${git[@]}" diff --name-only "$local_sha" "$remote_sha" -- "${SERVER_PATHS[@]}" 2>/dev/null || echo "?")"
  if [ -z "$changed" ]; then
    "${git[@]}" reset -q --hard "$remote_sha"
    rm -f "$pending"
    log "$env" "${local_sha:0:7} -> ${remote_sha:0:7}: no server changes, checkout updated without a restart"
    return 0
  fi

  if [ "$env" = "prod" ]; then
    local health active now since
    health="$(curl -fs --max-time 3 "http://127.0.0.1:$port/health" || true)"
    # STREFA open (a venue's tournament, or its plan near): no restart at all, up to STREFA_MAX_WAIT
    # (its own clock: the 30-min wait for matches below starts only once the Strefa has closed)
    if printf '%s' "$health" | grep -q '"strefaOpen":true'; then
      now="$(date +%s)"
      [ -f "$pending.strefa" ] || echo "$now" > "$pending.strefa"
      since="$(cat "$pending.strefa")"
      if [ $((now - since)) -lt "$STREFA_MAX_WAIT" ]; then
        log "$env" "${remote_sha:0:7} waiting: the Strefa is open (a tournament), no restart ($((now - since)) s)"
        return 0
      fi
      log "$env" "waited ${STREFA_MAX_WAIT} s for the Strefa, updating anyway"
    else
      rm -f "$pending.strefa"
    fi
    active="$(printf '%s' "$health" | grep -o '"activeMatches":[0-9]*' | cut -d: -f2)"
    if [ -n "$active" ] && [ "$active" -gt 0 ]; then
      now="$(date +%s)"
      [ -f "$pending" ] || echo "$now" > "$pending"
      since="$(cat "$pending")"
      if [ $((now - since)) -lt "$PROD_MAX_WAIT" ]; then
        log "$env" "${remote_sha:0:7} waiting: $active match(es) in progress ($((now - since)) s)"
        return 0
      fi
      log "$env" "waited ${PROD_MAX_WAIT} s, updating with $active match(es) in progress"
    fi
  fi

  log "$env" "${local_sha:0:7} -> ${remote_sha:0:7}: server changes, running setup-vps.sh"
  local script
  script="$(mktemp)"
  if "${git[@]}" show "$remote_sha:deploy/vps/setup-vps.sh" > "$script" && bash "$script" "$env"; then
    rm -f "$pending" "$pending.strefa"
    log "$env" "updated to ${remote_sha:0:7}"
  else
    log "$env" "update FAILED (see the lines above)"
  fi
  rm -f "$script"
}

update_env test "${LEGOOOL_TEST_DIR:-/opt/legoool-test}" test 3223
update_env prod "${LEGOOOL_PROD_DIR:-/opt/legoool-prod}" main 3222
exit 0
