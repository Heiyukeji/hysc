#!/usr/bin/env bash
set -euo pipefail
ARCHIVE="${1:-/tmp/cloudfox-support-update.zip}"
APP_DIR=/opt/cloudfox-support
SERVICE=cloudfox-support
if [[ "$(id -u)" -ne 0 ]]; then echo '请用 root 运行。' >&2; exit 1; fi
if [[ ! -f "$ARCHIVE" || ! -f "$APP_DIR/server.js" || ! -d "$APP_DIR/public" ]]; then echo '更新包或现有客服程序不存在。' >&2; exit 1; fi
STAGE="$(mktemp -d /tmp/cloudfox-update.XXXXXX)"
trap 'rm -rf "$STAGE"' EXIT
unzip -q "$ARCHIVE" -d "$STAGE"
[[ -f "$STAGE/server.js" && -f "$STAGE/public/app.js" ]] || { echo '更新包结构不正确。' >&2; exit 1; }
node --check "$STAGE/server.js"
cp -a "$APP_DIR/server.js" "$APP_DIR/server.js.before-update"
cp "$STAGE/server.js" "$APP_DIR/server.js"
cp -a "$STAGE/public/." "$APP_DIR/public/"
chown -R root:root "$APP_DIR/server.js" "$APP_DIR/public"
node --check "$APP_DIR/server.js"
systemctl restart "$SERVICE"
systemctl is-active --quiet "$SERVICE"
for attempt in {1..10}; do
  if curl -fsS --max-time 2 http://127.0.0.1:4173/api/health >/dev/null; then echo '客服程序已更新并正常运行。'; exit 0; fi
  sleep 1
done
echo '服务已重启，但健康检查未通过。请检查 systemctl status cloudfox-support。' >&2
exit 1
