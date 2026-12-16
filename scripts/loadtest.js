'use strict';
/*
 * Yuklama testi: N ta soxta telefonni ulab, yetib borish kechikishi va sinxronlikni o'lchaydi.
 *
 *   npm run loadtest                                  (server shu kompyuterda ishlab turibdi)
 *   npm run loadtest -- --url https://show.example.uz --clients 300 --rounds 20
 *
 * Har bir soxta telefonning soati ataylab +-5 soniyagacha noto'g'ri qilinadi: sinxronlash
 * algoritmi (public/shared/sync.js, telefondagi bilan bir xil kod) buni tuzatishi kerak.
 * DIQQAT: test haqiqiy buyruqlar yuboradi, shou paytida ishga tushirmang.
 */
const { parseArgs } = require('node:util');
const { io } = require('socket.io-client');
const { ServerClock, Timeline } = require('../public/shared/sync.js');
const { config } = require('../server/config'); // .env ni ham o'qiydi

const { values: args } = parseArgs({ options: {
  url: { type: 'string', default: `http://localhost:${config.port}` },
  clients: { type: 'string', default: '300' },
  rounds: { type: 'string', default: '20' },
  password: { type: 'string', default: process.env.ADMIN_PASSWORD },
} });
const url = args.url.replace(/\/+$/, '');
const N = Number(args.clients), ROUNDS = Number(args.rounds);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
const ms = (x) => `${x.toFixed(1)} ms`.padStart(10);
const connected = (s) => new Promise((ok, fail) => { s.once('connect', ok); s.once('connect_error', fail); });

async function createPhone(i, zones) {
  const skew = (Math.random() - 0.5) * 10000; // noto'g'ri telefon soati
  const socket = io(url, { transports: ['websocket'], forceNew: true });
  const phone = { socket, skew, timeline: new Timeline(), receivedAt: null };
  phone.clock = new ServerClock(() => socket.timeout(5000).emitWithAck('time'), () => performance.now() + skew);
  socket.on('state', (state) => {
    phone.receivedAt = performance.now();
    phone.timeline.receive(state);
  });
  await connected(socket);
  const res = await socket.emitWithAck('join', { id: `loadtest-${process.pid}-${i}`, zone: zones[i % zones.length].id, torch: i % 2 === 0 });
  phone.timeline.receive(res.state, true);
  await phone.clock.sync(9, true);
  return phone;
}

async function main() {
  if (!args.password) throw new Error('Admin paroli kerak: .env da ADMIN_PASSWORD yoki --password');
  const { zones } = await (await fetch(`${url}/api/config`)).json();
  const login = await fetch(`${url}/api/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: args.password }),
  });
  if (!login.ok) throw new Error(`Admin kirishi: ${(await login.json()).error}`);
  const cookie = login.headers.get('set-cookie').split(';')[0];

  const admin = io(`${url}/admin`, { transports: ['websocket'], extraHeaders: { cookie } });
  let stats = null;
  admin.on('init', (d) => { stats = d.stats; });
  admin.on('stats', (s) => { stats = s; });
  await connected(admin);

  console.log(`\n${N} ta soxta telefon ulanmoqda: ${url}`);
  const started = performance.now();
  const phones = [];
  for (let i = 0; i < N; i += 25) {
    const batch = Array.from({ length: Math.min(25, N - i) }, (_, k) => createPhone(i + k, zones));
    phones.push(...await Promise.all(batch));
  }
  console.log(`Ulandi: ${phones.length} ta, ${((performance.now() - started) / 1000).toFixed(1)} s`);
  await sleep(500);
  console.log(`Server hisobi: jami ${stats.total}, fonarli ${stats.torch}, zonalar ${JSON.stringify(stats.zones)}`);

  const delivery = [], execution = [], spreads = [];
  let late = 0, lost = 0;
  for (let r = 0; r < ROUNDS; r++) {
    phones.forEach((p) => { p.receivedAt = null; });
    const color = `#${(r * 654321 % 0xffffff).toString(16).padStart(6, '0')}`;
    const t0 = performance.now();
    admin.emit('run', { effect: { type: 'color', color } });
    await sleep(700);
    const moments = [];
    for (const p of phones) {
      if (p.receivedAt === null) { lost++; continue; }
      // Telefon o'z (noto'g'ri) soati bo'yicha rejalagan payt haqiqiy vaqtda qachonga to'g'ri keladi
      const planned = p.timeline.at('effect', Infinity).at - p.clock.offset - p.skew;
      if (p.receivedAt > planned) late++;
      const executed = Math.max(planned, p.receivedAt);
      delivery.push(p.receivedAt - t0);
      execution.push(executed - t0);
      moments.push(executed);
    }
    if (moments.length) spreads.push(Math.max(...moments) - Math.min(...moments));
  }
  admin.emit('stop');
  await sleep(300);
  phones.forEach((p) => p.socket.close());
  admin.close();

  if (!delivery.length) throw new Error('Hech bir telefon buyruq olmadi');
  console.log(`\n${ROUNDS} ta buyruq, ${delivery.length} ta yetkazish`);
  console.log(`${''.padEnd(34)} ${'o\'rtacha'.padStart(10)} ${'p95'.padStart(10)} ${'maks'.padStart(10)}`);
  const row = (name, a) => console.log(`${name.padEnd(34)} ${ms(avg(a))} ${ms(pct(a, 0.95))} ${ms(Math.max(...a))}`);
  row('Yetib borish (admin -> telefon)', delivery);
  row('Bajarilish (admin -> telefon)', execution);
  row('Telefonlar orasidagi farq', spreads);

  const checks = [
    [`Barcha ${N} telefon ulandi`, phones.length === N && stats.total >= N],
    ['O\'rtacha kechikish < 200 ms', avg(delivery) < 200],
    ['Bajarilish < 500 ms (maks)', Math.max(...execution) < 500],
    ['Telefonlar orasidagi farq < 50 ms (p95)', pct(spreads, 0.95) < 50],
    [`Yo'qolgan buyruq yo'q (${lost})`, lost === 0],
    [`Vaqtidan kech kelgan buyruq < 1% (${late})`, late / delivery.length < 0.01],
  ];
  console.log('');
  for (const [name, ok] of checks) console.log(`  [${ok ? ' OK ' : 'XATO'}] ${name}`);
  console.log('');
  process.exit(checks.every(([, ok]) => ok) ? 0 : 1);
}

main().catch((err) => { console.error(`XATO: ${err.message}`); process.exit(1); });
