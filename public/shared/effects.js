/*
 * Effektlar yadrosi: "shu effekt boshlanganiga N ms bo'lganda, shu telefon qanday
 * ko'rinishi kerak?" degan savolga javob beradigan sof funksiyalar.
 *
 * Holat saqlanmaydi: natija faqat umumiy server vaqtidan hisoblanadi. Shuning uchun
 * telefonlar bir-biridan "drift" qilmaydi va kechikib qo'shilgan telefon ham darhol
 * to'g'ri kadrni ko'rsatadi. Fayl brauzerda ham, Node'da ham ishlaydi.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Effects = factory();
})(this, function () {
  'use strict';

  // XAVFSIZLIK (fotosensitiv epilepsiya): bitta telefon soniyasiga 3 martadan ko'p
  // miltillamaydi. Server ham, klient ham shu qiymat bilan cheklaydi.
  var MAX_HZ = 3;
  var MAX_BPM = MAX_HZ * 60;
  var SPARK_SLOT = 600; // uchqun: har bir telefon 600 ms da ko'pi bilan bir marta yonadi
  var BLACK = '#000000';
  var RAINBOW_COLORS = 24; // "Raduga": rang g'ildiragi bo'ylab 24 ta yorqin rang

  // Rang g'ildiragidagi i-rang (to'liq to'yingan), #rrggbb ko'rinishida
  function wheel(i) {
    var h = (((i % RAINBOW_COLORS) + RAINBOW_COLORS) % RAINBOW_COLORS) / RAINBOW_COLORS * 6;
    var x = 1 - Math.abs(h % 2 - 1);
    var c = [[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]][Math.floor(h)];
    return '#' + c.map(function (v) { return ('0' + Math.round(v * 255).toString(16)).slice(-2); }).join('');
  }

  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  function rgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }

  // 0..1 oralig'idagi barqaror "tasodifiy" son: bir xil kirish uchun doim bir xil natija
  function hash(a, b) {
    var h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 13), 0x297a2d39);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function countdownMs(effect) { return (effect.from + 1) * 1000; }

  /**
   * @param effect  server tekshirgan effekt obyekti
   * @param t       effekt boshlanganidan beri o'tgan vaqt (ms)
   * @param who     { zone: 'A', zoneIndex: 0, zoneCount: 5, seed: butun son }
   * @returns {{rgb:number[], digit:(number|null), logo:(object|null), logoOpacity:number}}
   */
  function frame(effect, t, who) {
    var color = BLACK, level = 1, digit = null, logo = null, logoOpacity = 0;

    if (effect.type === 'countdown' && t >= countdownMs(effect)) {
      return frame(effect.then, t - countdownMs(effect), who);
    }

    if (t >= 0) switch (effect.type) {
      case 'color':
        color = effect.color;
        break;

      case 'pulse':
        color = effect.color;
        level = (1 - Math.cos(2 * Math.PI * t / Math.max(1000, effect.periodMs))) / 2;
        break;

      case 'strobe': {
        var period = 1000 / Math.min(MAX_HZ, effect.hz);
        color = effect.color;
        level = t % period < period / 2 ? 1 : 0;
        break;
      }

      case 'bpm': {
        var beat = 60000 / Math.min(MAX_BPM, effect.bpm);
        color = effect.color;
        level = Math.max(0, 1 - (t % beat) / (beat * 0.6)); // urg'uda chaqnab, so'nadi
        break;
      }

      case 'wave': {
        // Sikl uzunligi MAX_HZ dan tez takrorlanmaydigan qilib olinadi
        var step = Math.max(effect.stepMs, 1000 / MAX_HZ / (who.zoneCount + 1));
        var cycle = step * (who.zoneCount + 1);
        var pos = effect.direction === 'backward'
          ? who.zoneCount - 1 - who.zoneIndex : who.zoneIndex;
        var d = ((t - pos * step) % cycle + cycle) % cycle;
        color = effect.color;
        // birinchi siklda to'lqin hali yetib bormagan zonalar qorong'i turadi
        level = t < pos * step ? 0 : d < step ? 1 : Math.max(0, 2 - d / step);
        break;
      }

      case 'split':
        color = effect.colors[who.zone] || BLACK;
        break;

      case 'rainbow': {
        // Rang soniyasiga MAX_HZ martadan tez almashmaydi. mix: har telefon o'z rangidan boshlaydi
        var slot = Math.floor(t / Math.max(effect.stepMs, 1000 / MAX_HZ));
        var offset = effect.mix ? Math.floor(hash(who.seed, -2) * RAINBOW_COLORS) : 0;
        color = wheel(slot + offset);
        break;
      }

      case 'sparkle': {
        // Har bir telefonning o'z fazasi bor, shunda uchqunlar bir vaqtda yonmaydi
        var st = t + hash(who.seed, -1) * SPARK_SLOT;
        color = effect.color;
        level = hash(who.seed, Math.floor(st / SPARK_SLOT)) < effect.density
          ? Math.max(0, 1 - (st % SPARK_SLOT) / 350) : 0;
        break;
      }

      case 'countdown':
        digit = effect.from - Math.floor(t / 1000);
        break;

      case 'logo': {
        var flash = effect.flash ? clamp(1 - (t - 300) / 900, 0, 1) : 0;
        color = '#ffffff';
        level = flash;
        logo = effect;
        logoOpacity = effect.flash ? 1 - flash : clamp(t / 400, 0, 1);
        break;
      }
    }

    return {
      rgb: rgb(color).map(function (c) { return Math.round(c * level); }),
      digit: digit,
      logo: logo,
      logoOpacity: logoOpacity
    };
  }

  /** Fonar shu lahzada yoniq bo'lishi kerakmi? */
  function torchOn(torch, t) {
    if (t < 0 || torch.mode === 'off') return false;
    if (torch.mode === 'on') return true;
    var period = 1000 / Math.min(MAX_HZ, torch.hz);
    return t % period < period / 2;
  }

  /** Ovozning [from, to) ms oralig'ida boshlanadigan notalari: [{ t, kind }]. */
  function notes(sound, from, to) {
    var list = [], step, count;
    from = Math.max(0, from);
    if (sound.mode === 'beat') { step = 60000 / sound.bpm; count = Infinity; }
    else if (sound.mode === 'countdown') { step = 1000; count = sound.from + 2; }
    else if (sound.mode === 'off' || sound.mode === 'track') return list;
    else { step = 1; count = 1; } // bir martalik signal
    for (var k = Math.ceil(from / step); k < count && k * step < to; k++) {
      list.push({
        t: k * step,
        kind: sound.mode !== 'countdown' ? sound.mode : k > sound.from ? 'boom' : 'tick'
      });
    }
    return list;
  }

  return {
    MAX_HZ: MAX_HZ, MAX_BPM: MAX_BPM, RAINBOW_COLORS: RAINBOW_COLORS, wheel: wheel,
    frame: frame, torchOn: torchOn, notes: notes, countdownMs: countdownMs
  };
});
