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
# branch on their own (deploy/vps/auto-update.sh; log: journalctl -u legoool-autoupdate).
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

# The checkout is owned by www-data (chown below): let root's git work in it
GIT=(git -c "safe.directory=$DIR")

echo "==> Installing/updating $SVC ($BRANCH) in $DIR ..."
if [ -d "$DIR/.git" ]; then
  "${GIT[@]}" -C "$DIR" fetch origin "$BRANCH"
  "${GIT[@]}" -C "$DIR" reset --hard "origin/$BRANCH"
else
  git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$DIR"
fi

cd "$DIR"
npm ci --omit=dev
chown -R www-data:www-data "$DIR"

NODE_SRC="$(readlink -f "$(command -v node)")"
install -m 755 "$NODE_SRC" "$NODE_WWW"
echo "==> Node for www-data: $NODE_WWW ($("$NODE_WWW" -v), copied from $NODE_SRC)"
if ! runuser -u www-data -- "$NODE_WWW" -v > /dev/null; then
  echo "!! www-data cannot run $NODE_WWW" >&2
  exit 1
fi

install -m 644 "$DIR/deploy/vps/${SVC}.service" "/etc/systemd/system/${SVC}.service"

# Automatic updates (every minute, both environments): installed as a copy, swapped in atomically so a
# running update never has its own script rewritten under it
install -m 755 "$DIR/deploy/vps/auto-update.sh" /usr/local/sbin/.legoool-autoupdate.new
mv -f /usr/local/sbin/.legoool-autoupdate.new /usr/local/sbin/legoool-autoupdate
install -m 644 "$DIR/deploy/vps/legoool-autoupdate.service" /etc/systemd/system/legoool-autoupdate.service
install -m 644 "$DIR/deploy/vps/legoool-autoupdate.timer" /etc/systemd/system/legoool-autoupdate.timer

systemctl daemon-reload
systemctl enable "$SVC"
systemctl restart "$SVC"
systemctl enable --now legoool-autoupdate.timer > /dev/null

echo "==> Health check (127.0.0.1:${PORT}/health):"
for _ in $(seq 1 15); do
  if curl -fs "http://127.0.0.1:${PORT}/health"; then
    echo ""
    echo "==> Done!"
    exit 0
  fi
  sleep 1
done
echo "!! $SVC did not answer on :$PORT. Last log lines:" >&2
journalctl -u "$SVC" -n 30 --no-pager >&2
exit 1
