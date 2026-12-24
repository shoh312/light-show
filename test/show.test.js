'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { frame, torchOn, notes } = require('../public/shared/effects.js');
const { Timeline, ServerClock } = require('../public/shared/sync.js');
const { normalizeEffect, normalizeTorch, CommandError } = require('../server/commands');
const { Show } = require('../server/show');

const zones = ['A', 'B', 'C', 'D', 'E'].map((id) => ({ id, name: id }));
const who = (i, n = 5, seed = 42) => ({ zone: zones[i].id, zoneIndex: i, zoneCount: n, seed });

/** 1 soniyalik har qanday oynadagi eng ko'p yonishlar soni (qorong'idan yorug'ga o'tish). */
function maxFlashes(isOn) {
  const ups = [];
  for (let t = 1; t < 20000; t++) if (isOn(t) && !isOn(t - 1)) ups.push(t);
  return Math.max(0, ...ups.map((u, i) => ups.slice(i).filter((x) => x < u + 999).length));
}

test('hech bir effekt 3 Hz dan tez miltillamaydi, hatto server tekshiruvisiz ham', () => {
  const color = '#ffffff';
  const extreme = [
    { type: 'strobe', color, hz: 50 }, { type: 'bpm', color, bpm: 9999 }, { type: 'pulse', color, periodMs: 1 },
    { type: 'wave', color, stepMs: 1, direction: 'forward' }, { type: 'sparkle', color, density: 0.5 },
  ];
  for (const raw of extreme) {
    for (const effect of [raw, normalizeEffect(raw, zones)]) {
      for (const n of [1, 5]) {
        const rate = maxFlashes((t) => frame(effect, t, who(0, n)).rgb[0] > 127);
        assert.ok(rate >= 1 && rate <= 3, `${raw.type}: ${rate} Hz`);
      }
    }
  }
  assert.equal(normalizeEffect(extreme[0], zones).hz, 3);
  assert.ok(maxFlashes((t) => torchOn({ mode: 'blink', hz: 99 }, t)) <= 3);
  assert.equal(normalizeTorch({ mode: 'blink', hz: 99 }).hz, 3);
});

test('to\'lqin zonalardan ketma-ket o\'tadi', () => {
  const order = (direction) => {
    const effect = { type: 'wave', color: '#ffffff', stepMs: 400, direction };
    return [0, 1, 2, 3, 4].map((step) => zones.findIndex((_, i) => frame(effect, step * 400 + 10, who(i)).rgb[0] === 255));
  };
  assert.deepEqual(order('forward'), [0, 1, 2, 3, 4]);
  assert.deepEqual(order('backward'), [4, 3, 2, 1, 0]);
});

test('sanoq 10 dan 0 gacha boradi va tanlangan effektga o\'tadi', () => {
  const e = normalizeEffect({ type: 'countdown', then: { type: 'logo', text: 'X', flash: true } }, zones);
  assert.equal(frame(e, 0, who(0)).digit, 10);
  assert.equal(frame(e, 10999, who(0)).digit, 0);
  const flash = frame(e, 11000, who(0));
  assert.deepEqual([flash.digit, flash.rgb, flash.logoOpacity], [null, [255, 255, 255], 0]);
  const end = frame(e, 13000, who(0));
  assert.deepEqual([end.rgb, end.logoOpacity, end.logo.text], [[0, 0, 0], 1, 'X']);
});

test('uchqunda so\'ralgan ulushdagi telefonlar yonadi', () => {
  const e = { type: 'sparkle', color: '#ffffff', density: 0.2 };
  let lit = 0;
  for (let s = 0; s < 5000; s++) if (frame(e, 6000, who(0, 5, s * 7919)).rgb[0] > 0) lit++;
  const expected = 0.2 * 350 / 600; // ulush x slotning yoniq qismi
  assert.ok(Math.abs(lit / 5000 - expected) < 0.03, `${lit / 5000} o'rniga ${expected}`);
});

test('ovoz notalari bo\'laklab so\'ralganda ham takrorlanmaydi va tushib qolmaydi', () => {
  const all = (sound, end) => {
    const list = [];
    for (let t = -300; t < end; t += 37) list.push(...notes(sound, t, t + 37));
    return list;
  };
  assert.equal(all({ mode: 'beat', bpm: 120 }, 9900).length, 20);
  const count = all({ mode: 'countdown', from: 10 }, 30000);
  assert.equal(count.length, 12);
  assert.deepEqual(count.at(-1), { t: 11000, kind: 'boom' });
  assert.equal(all({ mode: 'siren' }, 5000).length, 1);
});

test('sanoq to\'xtatilsa uning ovozi ham to\'xtaydi, zarba esa davom etadi', () => {
  const show = new Show({ zones, leadMs: 300 });
  const color = { type: 'color', color: '#ffffff' };
  show.run({ effect: { type: 'countdown' }, sound: { mode: 'countdown' } });
  assert.equal(show.run({ effect: color }).sound.mode, 'off');
  show.run({ sound: { mode: 'beat', bpm: 120 } });
  assert.equal(show.run({ effect: color }).sound.mode, 'beat');
  assert.equal(show.stop().sound.mode, 'off');
});

test('noto\'g\'ri buyruqlar rad etiladi va holatni buzmaydi', () => {
  const show = new Show({ zones, leadMs: 300 });
  const before = show.state;
  for (const bad of [null, {}, { effect: { type: 'x' } }, { effect: { type: 'color', color: 'red' } },
    { effect: { type: 'color', color: '#ffffff' }, torch: { mode: 'zzz' } },
    { effect: { type: 'countdown', then: { type: 'countdown' } } }]) {
    assert.throws(() => show.run(bad), CommandError);
  }
  assert.equal(show.state, before);
});

test('navbat: buyruq vaqti kelganda bajariladi, STOP navbatni tozalaydi', () => {
  const show = new Show({ zones, leadMs: 300 });
  const tl = new Timeline();
  tl.receive(show.state, true);
  const red = show.run({ effect: { type: 'color', color: '#ff0000' } });
  tl.receive(red);
  tl.receive(show.run({ torch: { mode: 'on' } }));
  assert.equal(tl.at('effect', red.effect.at - 1).type, 'blackout');
  assert.equal(tl.at('effect', red.effect.at).color, '#ff0000');
  tl.receive(show.run({ effect: { type: 'color', color: '#00ff00' } }));
  tl.receive(show.stop());
  assert.equal(tl.at('effect', Infinity).type, 'blackout');
  assert.equal(tl.at('torch', Infinity).mode, 'off');
});

test('qayta ulangan telefon ikki marta sanalmaydi', () => {
  const show = new Show({ zones, leadMs: 300 });
  show.join('s1', { id: 'p', zone: 'B', torch: true });
  show.join('s2', { id: 'p', zone: 'B', torch: true });
  show.leave('s1', 'p'); // eski ulanish keyinroq yopildi
  assert.deepEqual(show.stats(), { total: 1, zones: { A: 0, B: 1, C: 0, D: 0, E: 0 }, torch: 1 });
  show.leave('s2', 'p');
  assert.equal(show.stats().total, 0);
});

test('soat farqi notekis tarmoqda ham aniq topiladi', async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let n = 0;
  const clock = new ServerClock(async () => {
    await wait(5);
    const t = performance.now() + 123456;
    if (n++ % 4 === 0) await wait(80); // ba'zi javoblar kechikadi
    return t;
  });
  await clock.sync(9, true);
  assert.ok(Math.abs(clock.offset - 123456) < 12, `xato ${clock.offset - 123456}`);
});

test('raduga: 24 xil rang, 3 Hz dan tez almashmaydi, mix da telefonlar har xil', () => {
  const { frame, wheel, RAINBOW_COLORS } = require('../public/shared/effects.js');
  const { normalizeEffect } = require('../server/commands.js');
  const zones = [{ id: 'A' }];
  const e = normalizeEffect({ type: 'rainbow', stepMs: 10, mix: false }, zones);
  assert.ok(e.stepMs >= 1000 / 3, 'stepMs 3 Hz chegarasigacha ko\'tarilishi kerak');
  const colors = new Set();
  for (let i = 0; i < RAINBOW_COLORS; i++) colors.add(wheel(i));
  assert.equal(colors.size, RAINBOW_COLORS);
  const who = (seed) => ({ zone: 'A', zoneIndex: 0, zoneCount: 1, seed });
  // bitta slot ichida rang o'zgarmaydi
  assert.deepEqual(frame(e, 0, who(1)).rgb, frame(e, e.stepMs - 1, who(1)).rgb);
  assert.notDeepEqual(frame(e, 0, who(1)).rgb, frame(e, e.stepMs, who(1)).rgb);
  // mix: bir vaqtda turli telefonlarda turli ranglar
  const m = normalizeEffect({ type: 'rainbow', stepMs: 500, mix: true }, zones);
  const seen = new Set();
  for (let s = 0; s < 50; s++) seen.add(frame(m, 1000, who(s * 7919)).rgb.join());
  assert.ok(seen.size > 10, `mix da ranglar xilma-xil bo'lishi kerak (${seen.size})`);
});
