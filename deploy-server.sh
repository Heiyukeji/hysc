#!/usr/bin/env bash
set -euo pipefail

ARCHIVE="${1:-/tmp/cloudfox-support-server.zip}"
APP_DIR=/opt/cloudfox-support
DATA_DIR=/var/lib/cloudfox-support
ENV_FILE=/etc/cloudfox-support.env
SERVICE_FILE=/etc/systemd/system/cloudfox-support.service

if [[ "$(id -u)" -ne 0 ]]; then
  echo "请用 root 运行此脚本。" >&2
  exit 1
fi
if [[ ! -f "$ARCHIVE" ]]; then
  echo "找不到部署包：$ARCHIVE" >&2
  exit 1
fi
if [[ -e "$APP_DIR" || -e "$SERVICE_FILE" ]]; then
  echo "部署目录或服务已存在。为保护现有数据，脚本没有覆盖；请先检查 $APP_DIR 和 $SERVICE_FILE。" >&2
  exit 1
fi

read -r -s -p '请设置客服后台管理员密码（长度不限，不会显示）：' ADMIN_PASSWORD
echo
if [[ -z "$ADMIN_PASSWORD" ]]; then
  echo "密码不能为空。" >&2
  unset ADMIN_PASSWORD
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl unzip
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs

id cloudfox-support >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin cloudfox-support
install -d -o root -g root -m 0755 "$APP_DIR"
install -d -o cloudfox-support -g cloudfox-support -m 0750 "$DATA_DIR"
unzip -q "$ARCHIVE" -d "$APP_DIR"
chown -R root:root "$APP_DIR"
chmod -R a+rX "$APP_DIR"

umask 077
printf 'NODE_ENV=production\nPORT=4173\nHOST=127.0.0.1\nCLOUDFOX_DATA_DIR=%s\nADMIN_PASSWORD=%s\n' "$DATA_DIR" "$ADMIN_PASSWORD" > "$ENV_FILE"
unset ADMIN_PASSWORD
chmod 0600 "$ENV_FILE"

cat > "$SERVICE_FILE" <<'UNIT'
[Unit]
Description=Cloudfox human customer support
After=network.target

[Service]
Type=simple
User=cloudfox-support
Group=cloudfox-support
EnvironmentFile=/etc/cloudfox-support.env
WorkingDirectory=/opt/cloudfox-support
ExecStart=/usr/bin/node /opt/cloudfox-support/server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/cloudfox-support

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now cloudfox-support
sleep 2
if ! curl -fsS http://127.0.0.1:4173/api/health >/dev/null; then
  journalctl -u cloudfox-support -n 60 --no-pager
  exit 1
fi
echo "客服服务已启动，健康检查通过。管理密码保存在权限为 600 的 $ENV_FILE。"
echo "下一步：在宝塔网站中为 99.hy88.de 添加反向代理，目标填写 http://127.0.0.1:4173，然后申请 HTTPS 证书。"
