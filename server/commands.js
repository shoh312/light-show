'use strict';
// Admin'dan kelgan buyruqlarni tekshirish. Telefonlarga faqat shu yerdan o'tgan,
// chegaralangan qiymatlar yuboriladi (jumladan 3 Hz xavfsizlik chegarasi).
const { MAX_HZ, MAX_BPM } = require('../public/shared/effects.js');

class CommandError extends Error {}

function number(value, min, max, name) {
  const n = Number(value);
  if (value === null || value === '' || !Number.isFinite(n)) throw new CommandError(`"${name}" должно быть числом`);
  return Math.min(max, Math.max(min, n));
}

function color(value) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new CommandError('Цвет должен быть в формате #rrggbb');
  }
  return value.toLowerCase();
}

function normalizeEffect(e, zones, nested = false) {
  if (!e || typeof e !== 'object') throw new CommandError('Неверный эффект');
  switch (e.type) {
    case 'blackout': return { type: 'blackout' };
    case 'color': return { type: 'color', color: color(e.color) };
    case 'pulse': return { type: 'pulse', color: color(e.color), periodMs: number(e.periodMs, 1000, 10000, 'periodMs') };
    case 'strobe': return { type: 'strobe', color: color(e.color), hz: number(e.hz, 0.5, MAX_HZ, 'hz') };
    case 'bpm': return { type: 'bpm', color: color(e.color), bpm: number(e.bpm, 30, MAX_BPM, 'bpm') };
    case 'sparkle': return { type: 'sparkle', color: color(e.color), density: number(e.density, 0.02, 0.6, 'density') };
    case 'wave': return {
      type: 'wave',
      color: color(e.color),
      direction: e.direction === 'backward' ? 'backward' : 'forward',
      stepMs: number(e.stepMs, 100, 3000, 'stepMs'),
    };
    case 'split': {
      const colors = {};
      for (const z of zones) colors[z.id] = color((e.colors || {})[z.id] || '#000000');
      return { type: 'split', colors };
    }
    case 'rainbow': return {
      type: 'rainbow',
      stepMs: number(e.stepMs, Math.ceil(1000 / MAX_HZ), 5000, 'stepMs'),
      mix: e.mix === true,
    };
    case 'logo': return {
      type: 'logo',
      text: String(e.text ?? '').slice(0, 120),
      image: e.image !== false,
      flash: e.flash === true,
    };
    case 'countdown':
      if (nested) throw new CommandError('После отсчёта не может идти ещё один отсчёт');
      return {
        type: 'countdown',
        from: Math.round(number(e.from ?? 10, 1, 60, 'from')),
        then: normalizeEffect(e.then || { type: 'blackout' }, zones, true),
      };
    default: throw new CommandError(`Неизвестный эффект: ${String(e.type).slice(0, 30)}`);
  }
}

function normalizeTorch(t) {
  if (t && (t.mode === 'on' || t.mode === 'off')) return { mode: t.mode };
  if (t && t.mode === 'blink') return { mode: 'blink', hz: number(t.hz ?? 1, 0.5, MAX_HZ, 'hz') };
  throw new CommandError('Неверная команда фонарика');
}

function normalizeSound(s) {
  switch (s && s.mode) {
    case 'off': case 'chime': case 'boom': case 'siren': case 'track': return { mode: s.mode };
    case 'beat': return { mode: 'beat', bpm: number(s.bpm, 30, 240, 'bpm') };
    case 'countdown': return { mode: 'countdown', from: Math.round(number(s.from ?? 10, 1, 60, 'from')) };
    default: throw new CommandError('Неверная команда звука');
  }
}

module.exports = { normalizeEffect, normalizeTorch, normalizeSound, CommandError };
