#!/usr/bin/env bash
# First-time setup (or manual update) of the HEJ WISŁA GOOOL! Online WebSocket server on web.wyzga.com.
# Usage (as root on VPS):
#   bash setup-vps.sh test   -> installs/updates /opt/legoool-test (branch: test, port 3223)
#   bash setup-vps.sh prod   -> installs/updates /opt/legoool-prod (branch: main, port 3222)
set -euo pipefail

ENV_NAME="${1:-test}"
REPO_URL="https://github.com/wyzga/legoool.git"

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
if [ -d "$DIR/.git" ]; then
  git -C "$DIR" fetch origin "$BRANCH"
  git -C "$DIR" reset --hard "origin/$BRANCH"
else
  git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$DIR"
fi

cd "$DIR"
npm ci --omit=dev
chown -R www-data:www-data "$DIR"

NODE_BIN="$(command -v node)"
echo "==> Using node at $NODE_BIN ($("$NODE_BIN" -v))"
sed "s|/usr/bin/node|${NODE_BIN}|g" "$DIR/deploy/vps/${SVC}.service" > "/etc/systemd/system/${SVC}.service"
systemctl daemon-reload
systemctl enable --now "$SVC"
systemctl restart "$SVC"

sleep 1
echo "==> Health check (127.0.0.1:${PORT}/health):"
curl -fsS "http://127.0.0.1:${PORT}/health" && echo ""
echo "==> Done! Remember to add deploy/vps/nginx-ws.conf to /etc/nginx/sites-available/web-wyzga and reload nginx."
