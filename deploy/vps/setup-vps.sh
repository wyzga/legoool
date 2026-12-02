#!/usr/bin/env bash
# First-time setup (or manual update) of the HEJ WISŁA GOOOL! Online WebSocket server on web.wyzga.com.
# Usage (as root on VPS):
#   bash setup-vps.sh test   -> installs/updates /opt/legoool-test (branch: test, port 3223)
#   bash setup-vps.sh prod   -> installs/updates /opt/legoool-prod (branch: main, port 3222)
#
# The services run as www-data, which cannot reach a Node installed under /root (nvm, /root/.hermes, ...):
# the script copies the current Node binary to /usr/local/bin/node-www (world-executable) and the units
# start that. Re-run the script after upgrading Node to refresh the copy.
#
# It also installs legoool-autoupdate.timer: every minute both installed environments follow their
# branch on their own (deploy/vps/auto-update.sh; log: journalctl -u legoool-autoupdate). Only the prod
# run installs that updater, so an old test branch can never replace it.
#
# Security: the checkout belongs to root and is read-only for the service (www-data only reads it; the
# server writes nothing), .git is root-only, and npm runs no package scripts. The root updater runs git
# in it every minute, so nothing the service user can write may ever end up in there. The units are
# sandboxed (systemd hardening); if the service does not come up after a unit change, the previous unit
# is put back.
set -euo pipefail

ENV_NAME="${1:-test}"
REPO_URL="https://github.com/wyzga/legoool.git"
NODE_WWW="/usr/local/bin/node-www"

if [ "$ENV_NAME" = "prod" ]; then
  BRANCH="main"
  DIR="/opt/legoool-prod"
  SVC="legoool-ws"
  PORT="3222"
else
  BRANCH="test"
  DIR="/opt/legoool-test"
  SVC="legoool-test-ws"
  PORT="3223"
fi

echo "==> Installing/updating $SVC ($BRANCH) in $DIR ..."
# older installs handed the checkout to www-data: take it back before git runs in it as root
[ -d "$DIR" ] && chown -R root:root "$DIR"
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" fetch origin "$BRANCH"
  git -C "$DIR" reset --hard "origin/$BRANCH"
else
  git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$DIR"
fi

cd "$DIR"
npm ci --omit=dev --ignore-scripts
chown -R root:root "$DIR"
chmod -R u+rwX,go+rX,go-w "$DIR"
chmod 700 "$DIR/.git"

NODE_SRC="$(readlink -f "$(command -v node)")"
install -m 755 "$NODE_SRC" "$NODE_WWW"
echo "==> Node for www-data: $NODE_WWW ($("$NODE_WWW" -v), copied from $NODE_SRC)"
if ! runuser -u www-data -- "$NODE_WWW" -v > /dev/null; then
  echo "!! www-data cannot run $NODE_WWW" >&2
  exit 1
fi

UNIT="/etc/systemd/system/${SVC}.service"
UNIT_BAK="${UNIT}.prev"
UNIT_CHANGED=0
if ! cmp -s "$DIR/deploy/vps/${SVC}.service" "$UNIT"; then
  [ -f "$UNIT" ] && cp -f "$UNIT" "$UNIT_BAK"
  install -m 644 "$DIR/deploy/vps/${SVC}.service" "$UNIT"
  UNIT_CHANGED=1
fi

# Automatic updates (every minute, both environments): installed as a copy, swapped in atomically so a
# running update never has its own script rewritten under it. Prod only (see the top).
if [ "$ENV_NAME" = "prod" ]; then
  install -m 755 "$DIR/deploy/vps/auto-update.sh" /usr/local/sbin/.legoool-autoupdate.new
  mv -f /usr/local/sbin/.legoool-autoupdate.new /usr/local/sbin/legoool-autoupdate
  install -m 644 "$DIR/deploy/vps/legoool-autoupdate.service" /etc/systemd/system/legoool-autoupdate.service
  install -m 644 "$DIR/deploy/vps/legoool-autoupdate.timer" /etc/systemd/system/legoool-autoupdate.timer
fi

healthy() {
  for _ in $(seq 1 15); do
    if curl -fs "http://127.0.0.1:${PORT}/health"; then
      echo ""
      return 0
    fi
    sleep 1
  done
  return 1
}

systemctl daemon-reload
systemctl enable "$SVC"
systemctl restart "$SVC"
if [ "$ENV_NAME" = "prod" ] || [ -f /etc/systemd/system/legoool-autoupdate.timer ]; then
  systemctl enable --now legoool-autoupdate.timer > /dev/null
fi

echo "==> Health check (127.0.0.1:${PORT}/health):"
if healthy; then
  echo "==> Done!"
  exit 0
fi
echo "!! $SVC did not answer on :$PORT. Last log lines:" >&2
journalctl -u "$SVC" -n 30 --no-pager >&2
# a new unit (e.g. a sandbox setting this system does not take) must not leave the game offline
if [ "$UNIT_CHANGED" = "1" ] && [ -f "$UNIT_BAK" ]; then
  echo "!! putting the previous $SVC unit back" >&2
  cp -f "$UNIT_BAK" "$UNIT"
  systemctl daemon-reload
  systemctl restart "$SVC"
  healthy && echo "==> $SVC is back up on the previous unit" >&2
fi
exit 1
