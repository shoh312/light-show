'use strict';
/*
 * Internetsiz zal rejimi: shu kompyuterda HTTPS sayt + DNS server.
 *   node scripts/local.js [--ip 192.168.1.10]
 * Windows'da local.cmd orqali ishga tushiring: u firewall'ni ham sozlaydi.
 *
 * certs/ da VPS'dan olingan haqiqiy sertifikat bo'lishi kerak (local.cmd cert).
 * Domen nomi sertifikatning o'zidan o'qiladi.
 */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseArgs } = require('node:util');
const { startDns } = require('./local-dns');

const ROOT = path.join(__dirname, '..');
const { values: args } = parseArgs({ options: {
  ip: { type: 'string' },
  certs: { type: 'string', default: path.join(ROOT, 'certs') },
} });

function die(text) {
  console.error(`\n  XATO: ${text}\n`);
  process.exit(1);
}

/* ---------- Sertifikat ---------- */

const certFile = path.join(args.certs, 'fullchain.pem');
const keyFile = path.join(args.certs, 'privkey.pem');
if (!fs.existsSync(certFile) || !fs.existsSync(keyFile)) die('certs/ da sertifikat yo\'q. Avval bajaring:  local.cmd cert');
const cert = new crypto.X509Certificate(fs.readFileSync(certFile));
if (!cert.checkPrivateKey(crypto.createPrivateKey(fs.readFileSync(keyFile)))) die('fullchain.pem va privkey.pem bir-biriga mos emas. local.cmd cert ni qayta bajaring.');
const domain = /DNS:([^,\s]+)/.exec(cert.subjectAltName || '')?.[1];
if (!domain) die('Sertifikatda domen nomi topilmadi');
const daysLeft = Math.floor((new Date(cert.validTo) - Date.now()) / 864e5);
if (daysLeft < 0) die(`Sertifikat muddati tugagan (${cert.validTo}). Internet bor joyda:  local.cmd cert`);

/* ---------- Sozlamalar: server/config.js shu o'zgaruvchilarni o'qiydi ---------- */

const envFile = path.join(ROOT, '.env');
if (!fs.existsSync(envFile)) {
  fs.writeFileSync(envFile, `ADMIN_PASSWORD=${crypto.randomBytes(5).toString('hex')}\n`, { mode: 0o600 });
}
Object.assign(process.env, { TLS_CERT: certFile, TLS_KEY: keyFile, PORT: '443', PUBLIC_URL: `https://${domain}` });

const { config, lanAddresses } = require('../server/config');
const addresses = lanAddresses();
// Kabel Wi-Fi'dan ishonchliroq
const ip = args.ip || (addresses.find((a) => /^(ethernet|eth|en)/i.test(a.name)) || addresses[0])?.address;
if (!ip) die('Tarmoq topilmadi. Kompyuterni routerga kabel bilan ulang.');
if (!addresses.some((a) => a.address === ip)) die(`Bu kompyuterda ${ip} manzili yo'q. Borlari: ${addresses.map((a) => a.address).join(', ')}`);
config.host = ip;

/* ---------- 80-port: HTTPS'ga yo'naltirish va telefonlarning "internet bormi" tekshiruvi ---------- */

// Javob bo'lmasa telefon Wi-Fi'ni "internetsiz" deb tashlab, mobil tarmoqqa o'tib ketadi
const ANDROID_CHECK = ['connectivitycheck.gstatic.com', 'connectivitycheck.android.com', 'clients3.google.com',
  'connect.rom.miui.com', 'connectivitycheck.platform.hicloud.com'];
const APPLE_CHECK = ['captive.apple.com'];

const redirect = http.createServer((req, res) => {
  const host = (req.headers.host || '').split(':')[0].toLowerCase();
  if (ANDROID_CHECK.includes(host)) return res.writeHead(204).end();
  if (APPLE_CHECK.includes(host)) {
    return res.writeHead(200, { 'Content-Type': 'text/html' })
      .end('<HTML><HEAD><TITLE>Success</TITLE></HEAD><BODY>Success</BODY></HTML>');
  }
  res.writeHead(302, { Location: `https://${domain}${req.url}` }).end();
});

async function main() {
  await new Promise((ok, fail) => redirect.once('error', fail).listen(80, ip, ok));
  await startDns({ ip, names: new Set([domain, ...ANDROID_CHECK, ...APPLE_CHECK]) });
  require('../server/index.js');

  if (daysLeft < 7) console.log(`\n  DIQQAT: sertifikat ${daysLeft} kundan keyin tugaydi. Internet bor joyda:  local.cmd cert`);
  console.log(`\n  Sertifikat: ${domain}, yana ${daysLeft} kun`);
  console.log(`  Routerda:   DHCP > DNS server = ${ip}  (ikkinchi DNS bo'sh)`);
}

main().catch((err) => die(err.code === 'EADDRINUSE' || err.code === 'EACCES'
  ? `${ip} da ${err.port || 53}-port band (${err.syscall}). Dastur allaqachon ishlab turgan bo'lishi mumkin.` : err.message));
