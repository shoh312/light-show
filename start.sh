#!/usr/bin/env bash
# =====================================================================
#  Yorug'lik shousi - Ubuntu VPS uchun o'rnatish va yangilash skripti
#
#  Birinchi marta:
#     git clone <REPO_URL> light-show && cd light-show && sudo bash start.sh
#  Yangilash:
#     cd light-show && git pull && sudo bash start.sh
#
#  Ixtiyoriy:  sudo DOMAIN=v.rahnamo.tj CERTBOT_EMAIL=siz@mail.com bash start.sh
#
#  Serverdagi boshqa saytlarga tegmaydi: o'z foydalanuvchisi, porti, nginx fayli
#  va (tizimdagi Node eski bo'lsa) o'zining Node.js nusxasi bor.
# =====================================================================
set -euo pipefail
trap 'echo -e "\033[1;31m✘ Xato: start.sh ${LINENO}-qatorda to‘xtadi (buyruq: ${BASH_COMMAND})\033[0m" >&2' ERR

DOMAIN="${DOMAIN:-v.rahnamo.tj}"
SERVICE=light-show
APP_USER=lightshow
APP_DIR=/opt/light-show
NODE_DIR=/opt/light-show-node
ENV_FILE="$APP_DIR/.env"
WEBROOT=/var/www/html
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

G='\033[1;32m'; Y='\033[1;33m'; R='\033[1;31m'; B='\033[1;36m'; N='\033[0m'
step() { echo -e "\n${B}==> $*${N}"; }
ok()   { echo -e "${G}✔ $*${N}"; }
warn() { echo -e "${Y}⚠ $*${N}"; }
die()  { echo -e "${R}✘ $*${N}" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Root sifatida ishga tushiring:  sudo bash start.sh"
[ -f "$SRC_DIR/server/index.js" ] || die "start.sh loyiha papkasida turishi kerak."
[[ "$DOMAIN" =~ ^[a-zA-Z0-9.-]+$ ]] || die "DOMAIN noto'g'ri: $DOMAIN"

# ---------------------------------------------------------------------
step "1/6  Paketlar va Node.js"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq || warn "apt-get update to'liq bajarilmadi, davom etyapman"
apt-get install -y -qq nginx certbot rsync curl openssl dnsutils iproute2 xz-utils ca-certificates >/dev/null

node_ok() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>20||(a===20&&b>=12)?0:1)' 2>/dev/null; }

# Tizimdagi Node'ni yangilamaymiz: undan boshqa loyihalar foydalanayotgan bo'lishi mumkin.
# /root ichidagi (nvm) Node esa xizmat foydalanuvchisiga ko'rinmaydi.
NODE="$(readlink -f "$(command -v node || echo /yoq)" || true)"
if [[ "$NODE" != /usr/* ]] || ! node_ok "$NODE" || ! command -v npm >/dev/null; then
    NODE="$NODE_DIR/bin/node"
    if ! node_ok "$NODE"; then
        case "$(uname -m)" in
            x86_64) ARCH=x64 ;;
            aarch64) ARCH=arm64 ;;
            *) die "Bu protsessor uchun Node.js yo'q: $(uname -m)" ;;
        esac
        BASE=https://nodejs.org/dist/latest-v22.x
        TMP="$(mktemp -d)"
        curl -fsSL "$BASE/SHASUMS256.txt" -o "$TMP/sums"
        TAR="$(grep -oE "node-v[0-9.]+-linux-${ARCH}\.tar\.xz" "$TMP/sums" | head -1)"
        curl -fsSL "$BASE/$TAR" -o "$TMP/$TAR"
        (cd "$TMP" && grep " $TAR\$" sums | sha256sum -c --quiet -) || die "Node.js fayli buzilgan, qayta urinib ko'ring"
        mkdir -p "$NODE_DIR"
        tar -xJf "$TMP/$TAR" -C "$NODE_DIR" --strip-components=1 --no-same-owner
    fi
    export PATH="$NODE_DIR/bin:$PATH"
fi
ok "Node.js $("$NODE" --version)  ($NODE)"

# ---------------------------------------------------------------------
step "2/6  Kodni $APP_DIR ga joylash"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$APP_DIR"
if [ "$SRC_DIR" != "$APP_DIR" ]; then
    rsync -a --delete --chown=root:root --exclude .git --exclude node_modules --exclude .env "$SRC_DIR"/ "$APP_DIR"/
fi
(cd "$APP_DIR" && npm ci --omit=dev --no-audit --no-fund --loglevel=error)
chmod -R a+rX "$APP_DIR"
ok "Kod va kutubxonalar tayyor"

# ---------------------------------------------------------------------
step "3/6  Sozlamalar (.env)"
get_env() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2- | sed "s/^'\(.*\)'\$/\1/" || true; }
set_env() { # qiymatlarda faqat xavfsiz belgilar (domen, port) bo'ladi
    if grep -q "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else echo "$1=$2" >> "$ENV_FILE"; fi
}

if [ ! -f "$ENV_FILE" ]; then
    PASS="${ADMIN_PASSWORD:-$(openssl rand -hex 8)}"
    [[ "$PASS" != *"'"* ]] || die "Parolda ' belgisi bo'lmasin"
    (umask 077; printf "ADMIN_PASSWORD='%s'\n" "$PASS" > "$ENV_FILE")
    ok "Admin paroli yaratildi (oxirida ko'rsatiladi)"
fi

systemctl stop "$SERVICE" >/dev/null 2>&1 || true
PORT="$(get_env PORT)"; PORT="${PORT:-3000}"
while ss -ltnH "sport = :$PORT" | grep -q .; do PORT=$((PORT + 1)); done
set_env PORT "$PORT"
set_env HOST 127.0.0.1                  # tashqaridan faqat nginx orqali
set_env PUBLIC_URL "https://$DOMAIN"    # QR koddagi manzil
chown "root:$APP_USER" "$ENV_FILE"
chmod 640 "$ENV_FILE"
ok "Port $PORT, manzil https://$DOMAIN"

# ---------------------------------------------------------------------
step "4/6  Xizmat (systemd)"
cat > "/etc/systemd/system/${SERVICE}.service" <<EOF
[Unit]
Description=Yorug'lik shousi
After=network.target

[Service]
User=${APP_USER}
WorkingDirectory=${APP_DIR}
ExecStart=${NODE} server/index.js
Restart=always
RestartSec=1
LimitNOFILE=8192
NoNewPrivileges=true
ProtectSystem=full
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null 2>&1
systemctl restart "$SERVICE"

UP=0
for _ in $(seq 1 20); do
    if curl -fs -o /dev/null "http://127.0.0.1:${PORT}/healthz"; then UP=1; break; fi
    sleep 1
done
if [ "$UP" = 0 ]; then
    journalctl -u "$SERVICE" -n 40 --no-pager || true
    die "Ilova ishga tushmadi, yuqoridagi logga qarang."
fi
ok "Ilova ishlayapti"

# ---------------------------------------------------------------------
step "5/6  Nginx va SSL"
NGX="/etc/nginx/sites-available/${SERVICE}"
CERT="/etc/letsencrypt/live/${DOMAIN}/fullchain.pem"
KEY="/etc/letsencrypt/live/${DOMAIN}/privkey.pem"
mkdir -p "$WEBROOT/.well-known/acme-challenge"
systemctl enable --now nginx >/dev/null 2>&1 || true

OTHER="$(grep -RlE "server_name[^;]*[[:space:]]${DOMAIN//./\\.}[[:space:];]" /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null | grep -v "/${SERVICE}\$" || true)"
[ -z "$OTHER" ] || die "$DOMAIN boshqa nginx faylida ham bor: $OTHER. Avval uni o'sha yerdan olib tashlang."

# 300 telefon = nginx'da 600 ulanish; standart 768 chegarasi bunga tor
NGINX_CONF=/etc/nginx/nginx.conf
CONNS="$(grep -oE '^[[:space:]]*worker_connections[[:space:]]+[0-9]+' "$NGINX_CONF" | grep -oE '[0-9]+$' | head -1 || true)"
if [ -n "$CONNS" ] && [ "$CONNS" -lt 4096 ]; then
    cp "$NGINX_CONF" "$NGINX_CONF.light-show.bak"
    sed -i -E 's/^([[:space:]]*worker_connections[[:space:]]+)[0-9]+/\14096/' "$NGINX_CONF"
    grep -q '^[[:space:]]*worker_rlimit_nofile' "$NGINX_CONF" || sed -i '1i worker_rlimit_nofile 16384;' "$NGINX_CONF"
    if nginx -t -q; then
        ok "nginx worker_connections: $CONNS -> 4096 (eski fayl: $NGINX_CONF.light-show.bak)"
    else
        cp "$NGINX_CONF.light-show.bak" "$NGINX_CONF"
        warn "nginx.conf o'zgartirilmadi; worker_connections ni qo'lda 4096 qiling"
    fi
fi

write_nginx() {
    local proxy="
    client_max_body_size 5m;
    location / {
        proxy_pass http://127.0.0.1:${PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$light_show_connection;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
    }"
    local acme="location /.well-known/acme-challenge/ { root ${WEBROOT}; }"
    {
        echo "# start.sh yaratgan; qo'lda o'zgartirsangiz keyingi yangilashda yo'qoladi"
        echo "map \$http_upgrade \$light_show_connection { default upgrade; '' close; }"
        if [ -f "$CERT" ]; then
            cat <<EOF
server {
    listen 80;
    server_name ${DOMAIN};
    ${acme}
    location / { return 301 https://\$host\$request_uri; }
}
server {
    listen 443 ssl;
    server_name ${DOMAIN};
    ssl_certificate     ${CERT};
    ssl_certificate_key ${KEY};
    ssl_protocols TLSv1.2 TLSv1.3;
${proxy}
}
EOF
        else
            cat <<EOF
server {
    listen 80;
    server_name ${DOMAIN};
    ${acme}
${proxy}
}
EOF
        fi
    } > "$NGX"
    ln -sf "$NGX" "/etc/nginx/sites-enabled/${SERVICE}"
    if ! nginx -t -q; then
        rm -f "/etc/nginx/sites-enabled/${SERVICE}" # boshqa saytlar ishlashda davom etsin
        die "nginx sozlamasida xato, $SERVICE sayti o'chirib qo'yildi."
    fi
    systemctl reload nginx
}
write_nginx

if ufw status 2>/dev/null | grep -q "Status: active"; then
    ufw allow 'Nginx Full' >/dev/null && ok "Firewall: 80 va 443 ochildi"
fi

SSL_OK=0
if [ -f "$CERT" ]; then
    SSL_OK=1
else
    SERVER_IP="$(curl -4 -fs --max-time 10 https://api.ipify.org || true)"
    DNS_IP="$(dig +short A "$DOMAIN" 2>/dev/null | grep -E '^[0-9.]+$' | tail -1 || true)"
    if [ -n "$SERVER_IP" ] && [ "$DNS_IP" != "$SERVER_IP" ]; then
        warn "DNS: $DOMAIN -> ${DNS_IP:-topilmadi}, bu serverning IP manzili esa $SERVER_IP"
    fi
    EMAIL_ARGS=(--register-unsafely-without-email)
    [ -z "${CERTBOT_EMAIL:-}" ] || EMAIL_ARGS=(-m "$CERTBOT_EMAIL")
    if CB_OUT="$(certbot certonly --webroot -w "$WEBROOT" -d "$DOMAIN" --non-interactive --agree-tos \
            "${EMAIL_ARGS[@]}" --deploy-hook "systemctl reload nginx" 2>&1)"; then
        SSL_OK=1
        write_nginx
    else
        echo "$CB_OUT" | tail -15
    fi
fi

# ---------------------------------------------------------------------
step "6/6  Tekshirish"
if [ "$SSL_OK" = 0 ]; then
    warn "SSL olinmadi, fonar va Wake Lock ishlamaydi."
    warn "DNS A yozuvini (${DOMAIN} -> ${SERVER_IP:-server IP}) tekshirib, qayta bajaring:  sudo bash start.sh"
    exit 1
fi
sleep 1
if curl -fs --max-time 10 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/healthz" >/dev/null; then
    ok "HTTPS ishlayapti, sertifikat avtomatik yangilanadi"
else
    die "https://$DOMAIN javob bermadi. Log: journalctl -u $SERVICE -n 50; tail /var/log/nginx/error.log"
fi

cat <<EOF

  Ishtirokchi   https://${DOMAIN}
  Katta ekran   https://${DOMAIN}/screen
  Boshqaruv     https://${DOMAIN}/admin
  Admin paroli  $(get_env ADMIN_PASSWORD)

  Parolni almashtirish : sudo nano ${ENV_FILE} && sudo systemctl restart ${SERVICE}
  Loglar               : journalctl -u ${SERVICE} -f
  Yangilash            : git pull && sudo bash start.sh   (telefonlar 5-10 soniyaga uziladi)

EOF
