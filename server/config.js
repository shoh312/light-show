'use strict';
// config.json va .env ni o'qish, hamda tarmoq manzilini aniqlash.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));

if (!Array.isArray(config.zones) || !config.zones.length || config.zones.some((z) => !z.id || !z.name)) {
  throw new Error('config.json: "zones" ichida kamida bitta { id, name } bo\'lishi kerak');
}
if (new Set(config.zones.map((z) => z.id)).size !== config.zones.length) {
  throw new Error('config.json: zona id lari takrorlanmasligi kerak');
}

config.port = Number(process.env.PORT || config.port || 3000);
// TZ talabi: buyruqdan bajarilguncha 500 ms dan oshmasin, shuning uchun 450 gacha
config.leadMs = Math.min(450, Math.max(50, Number(config.leadMs) || 300));
config.host = process.env.HOST || undefined; // VPS'da 127.0.0.1: faqat nginx orqali kiriladi
// Internetsiz zal rejimi (scripts/local.js): HTTPS ni dasturning o'zi beradi
config.tls = process.env.TLS_CERT ? { cert: process.env.TLS_CERT, key: process.env.TLS_KEY } : null;
config.localPort = 3000; // shu rejimda operator kompyuteri uchun qo'shimcha http://localhost
config.publicUrl = (process.env.PUBLIC_URL || config.publicUrl || '').trim().replace(/\/+$/, '');

// Katta ekrandagi Wi-Fi QR kodi uchun (.env da, git'ga tushmaydi)
config.wifi = process.env.WIFI_SSID ? { ssid: process.env.WIFI_SSID, password: process.env.WIFI_PASSWORD || '' } : null;

config.passwordGenerated = !process.env.ADMIN_PASSWORD;
config.adminPassword = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('hex');

/** Lokal IPv4 manzillar; virtual adapterlar (WSL, Docker, VPN) ro'yxat oxirida turadi. */
function lanAddresses() {
  const isVirtual = (name) => /virtual|vethernet|wsl|docker|vmware|vbox|hyper-v|tun|tap|vpn|^br-/i.test(name);
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => list.map((a) => ({ name, ...a })))
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .sort((a, b) => isVirtual(a.name) - isVirtual(b.name))
    .map((a) => ({ name: a.name, address: a.address }));
}

module.exports = { config, lanAddresses, ROOT };
