'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Resolver } = require('node:dns').promises;
const { answer, startDns } = require('../scripts/local-dns');

test('lokal DNS: kerakli nom shu kompyuterga, qolganlari NXDOMAIN', async () => {
  const socket = await startDns({ ip: '127.0.0.1', names: new Set(['v.example.tj']), port: 0 });
  try {
    const r = new Resolver({ timeout: 1000, tries: 1 });
    r.setServers([`127.0.0.1:${socket.address().port}`]);
    assert.deepEqual(await r.resolve4('V.Example.tj'), ['127.0.0.1']);
    await assert.rejects(r.resolve6('v.example.tj'), { code: 'ENODATA' });
    await assert.rejects(r.resolve4('google.com'), { code: 'ENOTFOUND' });
  } finally { socket.close(); }
});

test('lokal DNS buzilgan paketdan yiqilmaydi', () => {
  for (let n = 0; n < 5000; n++) {
    const junk = Buffer.from(Array.from({ length: n % 60 }, () => Math.random() * 256));
    if (junk.length > 6) { junk[2] &= 0x7f; junk[4] = 0; junk[5] = 1; }
    answer(junk, new Set(), '1.2.3.4');
  }
});
