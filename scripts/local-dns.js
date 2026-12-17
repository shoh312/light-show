'use strict';
/*
 * Internetsiz zal uchun kichik DNS server (UDP). Berilgan nomlarni shu kompyuterga
 * yo'naltiradi, qolgan hammasiga darhol "bunday nom yo'q" deydi, shunda telefonlar kutib qolmaydi.
 */
const dgram = require('node:dgram');

const TYPE_A = 1;

/** So'rovdan birinchi savolni o'qiydi: { name, type, end } yoki buzilgan bo'lsa null. */
function parseQuestion(msg) {
  if (msg.length < 17 || msg[2] & 0x80 || msg.readUInt16BE(4) !== 1) return null;
  const labels = [];
  let pos = 12;
  while (msg[pos]) {
    const len = msg[pos];
    if (len > 63 || pos + 1 + len >= msg.length) return null;
    labels.push(msg.toString('latin1', pos + 1, pos + 1 + len));
    pos += 1 + len;
  }
  if (pos + 5 > msg.length) return null;
  return { name: labels.join('.').toLowerCase(), type: msg.readUInt16BE(pos + 1), end: pos + 5 };
}

/** @param names  Set: `ip` ga yo'naltiriladigan nomlar */
function answer(msg, names, ip) {
  const q = parseQuestion(msg);
  if (!q) return null;
  const known = names.has(q.name);
  const hasA = known && q.type === TYPE_A;
  const head = Buffer.from(msg.subarray(0, 12));
  head[2] = 0x84 | (msg[2] & 0x01);      // javob, vakolatli, RD bayrog'i qaytariladi
  head[3] = 0x80 | (known ? 0 : 3);      // 3 = NXDOMAIN
  head.writeUInt16BE(hasA ? 1 : 0, 6);
  head.writeUInt32BE(0, 8);              // authority va additional bo'sh
  const parts = [head, msg.subarray(12, q.end)];
  if (hasA) {
    // nomga havola, A, IN, TTL 60 s, 4 bayt manzil
    parts.push(Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, ...ip.split('.').map(Number)]));
  }
  return Buffer.concat(parts);
}

function startDns({ ip, names, port = 53 }) {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    socket.once('error', reject);
    socket.on('message', (msg, from) => {
      const reply = answer(msg, names, ip);
      if (reply) socket.send(reply, from.port, from.address, () => {});
    });
    socket.bind(port, ip, () => {
      socket.off('error', reject);
      socket.on('error', (err) => console.error('DNS:', err.message));
      resolve(socket);
    });
  });
}

module.exports = { answer, startDns };
