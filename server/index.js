'use strict';
// Kirish nuqtasi: HTTP sahifalar, API va Socket.IO ulanishlari.
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const express = require('express');
const compression = require('compression');
const QRCode = require('qrcode');
const { Server } = require('socket.io');
const { config, lanAddresses, ROOT } = require('./config');
const { createAuth } = require('./auth');
const { Show, now } = require('./show');
const { CommandError } = require('./commands');

const app = express();
const server = config.tls
  ? https.createServer({ cert: fs.readFileSync(config.tls.cert), key: fs.readFileSync(config.tls.key) }, app)
  : http.createServer(app);
const io = new Server(server, {
  serveClient: false,
  maxHttpBufferSize: 16 * 1024,
  // Uzilgan telefonni tez sezish uchun (standart ~45 soniya juda uzoq)
  pingInterval: 5000,
  pingTimeout: 8000,
});
const adminIo = io.of('/admin');

const auth = createAuth(config.adminPassword);
const show = new Show(config);
let uploadedLogo = null; // { type, data } - faqat xotirada
let logoUrl = config.logo || '';
let track = null; // { url, data } - musiqa, faqat xotirada
const photos = []; // foto-devor: [{ id, type, data }], faqat xotirada
let photoSeq = 0;
const PHOTO_CAP = 200; // eng so'nggi shuncha rasm saqlanadi (xotira ~3 MB)

/* ---------- HTTP ---------- */

app.disable('x-powered-by');
app.set('trust proxy', 'loopback'); // shu mashinadagi nginx / cloudflared
app.use(compression());

const page = (file) => (req, res) => res.sendFile(path.join(ROOT, 'public', file));
app.get('/screen', page('screen.html'));
app.get('/admin', page('admin.html'));
app.get('/vendor/socket.io.js', (req, res) =>
  res.sendFile(path.join(path.dirname(require.resolve('socket.io/package.json')), 'client-dist', 'socket.io.min.js')));
app.use(express.static(path.join(ROOT, 'public')));

app.get('/healthz', (req, res) => res.json({ ok: true, clients: show.participants.size }));

app.get('/api/config', (req, res) => {
  const { eventName, zones, presetColors, finalText } = config;
  res.json({ eventName, zones, presetColors, finalText, logoUrl });
});

/** QR uchun manzil: config'dagi URL, bo'lmasa /screen qaysi manzildan ochilgan bo'lsa o'sha. */
function joinUrl(req) {
  if (config.publicUrl) return config.publicUrl;
  const lan = lanAddresses()[0];
  if (lan && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(req.hostname)) return `http://${lan.address}:${config.port}`;
  return `${req.protocol}://${req.get('host')}`;
}

app.get('/api/qr', async (req, res) => {
  const url = joinUrl(req);
  const qr = (text) => QRCode.toString(text, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
  let wifi = null;
  if (config.wifi) {
    // Telefon kameralari tushunadigan standart: WIFI:T:WPA;S:nom;P:parol;;
    const esc = (s) => s.replace(/([\\;,:"])/g, '\\$1');
    const { ssid, password } = config.wifi;
    const text = password ? `WIFI:T:WPA;S:${esc(ssid)};P:${esc(password)};;` : `WIFI:T:nopass;S:${esc(ssid)};;`;
    wifi = { ssid, password, svg: await qr(text) };
  }
  res.set('Cache-Control', 'no-store').json({ url, svg: await qr(url), wifi });
});

app.post('/api/login', express.json({ limit: '1kb' }), auth.login);

/** Rasm turini fayl boshidagi baytlardan aniqlaydi (brauzer yuborgan turga ishonmaymiz). */
function imageType(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

app.post('/api/logo', auth.requireAdmin, express.raw({ type: () => true, limit: '1mb' }), (req, res) => {
  const type = Buffer.isBuffer(req.body) && imageType(req.body);
  if (!type) return res.status(400).json({ error: 'Только картинки PNG, JPEG или WebP' });
  uploadedLogo = { type, data: req.body };
  logoUrl = `/logo?v=${Date.now()}`;
  io.to('show').emit('logo', logoUrl);
  adminIo.emit('logo', logoUrl);
  res.json({ logoUrl, bytes: req.body.length });
});

app.post('/api/track', auth.requireAdmin, express.raw({ type: () => true, limit: '4mb' }), (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Файл пустой' });
  track = { url: `/track?v=${Date.now()}`, data: req.body };
  io.to('show').emit('track', track.url);
  adminIo.emit('track', track.url);
  res.json({ ok: true });
});

// Ishtirokchi old kamerasidan bitta rasm: ruxsat telefonning o'zida so'raladi.
// Shaxsiy ma'lumot yo'q, faqat kichraytirilgan rasm. Auth yo'q (lokal tadbir).
app.post('/api/photo', express.raw({ type: () => true, limit: '300kb' }), (req, res) => {
  const type = Buffer.isBuffer(req.body) && imageType(req.body);
  if (!type) return res.status(400).json({ error: 'Только картинки' });
  const id = ++photoSeq;
  photos.push({ id, type, data: req.body });
  if (photos.length > PHOTO_CAP) photos.shift();
  io.to('screens').emit('photo', { id });
  res.json({ ok: true, id });
});

app.get('/photo/:id', (req, res) => {
  const p = photos.find((x) => x.id === Number(req.params.id));
  if (!p) return res.sendStatus(404);
  res.set({ 'Content-Type': p.type, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  res.send(p.data);
});

app.get('/track', (req, res) => {
  if (!track) return res.sendStatus(404);
  res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  res.send(track.data);
});

app.get('/logo', (req, res) => {
  if (!uploadedLogo) return res.sendStatus(404);
  res.set({ 'Content-Type': uploadedLogo.type, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  res.send(uploadedLogo.data);
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 413 ? 'Файл слишком большой' : 'Ошибка в запросе' });
});

/* ---------- Socket.IO ---------- */

// Statistika soniyasiga ko'pi bilan 4 marta yuboriladi: 300 kishi birdan kirsa ham yuk bo'lmaydi
let statsTimer = null;
function statsChanged() {
  statsTimer ??= setTimeout(() => {
    statsTimer = null;
    const stats = show.stats();
    adminIo.emit('stats', stats);
    io.to('screens').emit('count', stats.total);
  }, 250);
}

function broadcast(state) {
  io.to('show').emit('state', state);
  adminIo.emit('state', state);
}

/** Soatni moslash uchun ping: klient so'raydi, server o'z vaqtini qaytaradi. */
const answerTime = (socket) => socket.on('time', (reply) => typeof reply === 'function' && reply(now()));

io.on('connection', (socket) => {
  let clientId = null;
  answerTime(socket);

  socket.on('join', (data, reply) => {
    if (typeof reply !== 'function') return;
    clientId = show.join(socket.id, data);
    socket.join('show');
    statsChanged();
    reply({ state: show.state, logoUrl, trackUrl: track?.url });
  });

  // Fonar holati ruxsat oynasidan keyin, kechroq ma'lum bo'ladi
  socket.on('torch', (ok) => {
    const p = show.participants.get(clientId);
    if (p?.socketId !== socket.id) return;
    p.torch = ok === true;
    statsChanged();
  });

  socket.on('screen', (reply) => {
    if (typeof reply !== 'function') return;
    socket.join(['show', 'screens']);
    reply({ state: show.state, logoUrl, count: show.participants.size, photos: photos.map((p) => p.id) });
  });

  socket.on('disconnect', () => {
    if (clientId === null) return;
    show.leave(socket.id, clientId);
    statsChanged();
  });
});

adminIo.use((socket, next) =>
  next(auth.isAdmin(socket.handshake.headers.cookie) ? undefined : new Error('unauthorized')));

adminIo.on('connection', (socket) => {
  answerTime(socket);
  socket.emit('init', { state: show.state, stats: show.stats(), logoUrl, trackUrl: track?.url });

  socket.on('run', (command, reply) => {
    const answer = typeof reply === 'function' ? reply : () => {};
    try {
      broadcast(show.run(command));
      answer({ ok: true });
    } catch (err) {
      // Kutilmagan xato ham shou paytida serverni to'xtatmasin
      if (!(err instanceof CommandError)) console.error(err);
      answer({ ok: false, error: err.message });
    }
  });

  socket.on('stop', (reply) => {
    broadcast(show.stop());
    if (typeof reply === 'function') reply({ ok: true });
  });

  socket.on('clearPhotos', () => {
    photos.length = 0;
    io.to('screens').emit('photos-clear');
  });
});

/* ---------- Ishga tushirish ---------- */

server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.error(`XATO: ${config.port}-port band. .env da PORT=3001 kabi boshqa port bering.`);
  process.exit(1);
});

// HTTPS'ni dasturning o'zi berganda operator sahifalari DNS'ga bog'liq bo'lmasligi uchun
// alohida localhost manzili ham ochiladi (faqat shu kompyuterdan ko'rinadi)
if (config.tls) {
  const localServer = http.createServer(app);
  io.attach(localServer);
  localServer.on('error', (err) => {
    console.error(`XATO: localhost:${config.localPort} ochilmadi (${err.code})`);
    process.exit(1);
  });
  localServer.listen(config.localPort, '127.0.0.1');
}

server.listen(config.port, config.host, () => {
  const local = `http://localhost:${config.tls ? config.localPort : config.port}`;
  console.log(`\n  ${config.eventName}\n`);
  console.log(`  Katta ekran:  ${local}/screen`);
  console.log(`  Boshqaruv:    ${local}/admin`);
  if (config.passwordGenerated) console.log(`  Admin paroli: ${config.adminPassword}  (vaqtinchalik; .env da ADMIN_PASSWORD ni belgilang)`);
  else if (config.tls) console.log(`  Admin paroli: ${config.adminPassword}  (.env faylida)`);
  if (config.publicUrl) console.log(`  Ishtirokchi:  ${config.publicUrl}`);
  else {
    console.log('  Ishtirokchi (telefon uchun):');
    lanAddresses().forEach((a, i) => console.log(`    http://${a.address}:${config.port}  [${a.name}]${i ? '' : '  <- QR kodda'}`));
  }
  console.log('');
});
