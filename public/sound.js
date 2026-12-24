/*
 * Ovoz: hamma telefon umumiy server vaqti bo'yicha bir paytda chaladi.
 *
 * Qisqa signallar Web Audio'da sintez qilinadi (fayl yuklanmaydi). Musiqa esa oddiy
 * <audio> elementida chalinadi: brauzer uni sahifa yashirilganda yoki ekran
 * qulflanganda ham to'xtatmaydi. Sinxronlik har yarim soniyada tekshirilib, tezlikni
 * biroz o'zgartirish orqali tuzatib boriladi.
 */
(function () {
  'use strict';

  var AHEAD = 200; // ms: notalar audio soatiga shuncha oldindan qo'yiladi
  // 1 ta namunali jim WAV: iPhone keyinroq buyruq bilan chalishiga ruxsat berishi uchun
  var SILENT = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==';

  var ctx = null, noise = null, out = null, item = null, cursor = 0;

  // Musiqa
  var media = null, mediaUrl = null, mediaReady = false;
  var playing = null;   // chalinayotgan musiqa buyrug'i
  var stopAt = null;    // uni to'xtatish payti (server vaqti)
  var lastFix = 0, blocked = false;

  /* ---------- Sintez ---------- */

  function envelope(when, peak, length) {
    var g = ctx.createGain();
    g.gain.setValueAtTime(peak, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + length);
    g.connect(out);
    return g;
  }

  function tone(type, from, to, when, peak, length) {
    var o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, when);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, when + length);
    o.connect(envelope(when, peak, length));
    o.start(when);
    o.stop(when + length);
    return o;
  }

  function hiss(cutoff, when, peak, length) {
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    s.buffer = noise;
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    s.connect(f);
    f.connect(envelope(when, peak, length));
    s.start(when);
    s.stop(when + length);
  }

  // Telefon karnayi past tovushni chiqarmaydi, shuning uchun "bas" ham 150 Hz dan yuqori
  var play = {
    tick: function (w) { tone('square', 880, 880, w, 0.5, 0.12); },
    beat: function (w) { tone('triangle', 500, 150, w, 1, 0.2); hiss(5000, w, 0.5, 0.05); },
    boom: function (w) { tone('sawtooth', 420, 150, w, 0.7, 1.2); hiss(2500, w, 1, 1.8); },
    chime: function (w) {
      [1047, 1319, 1568].forEach(function (hz, i) { tone('sine', hz, hz, w + i * 0.12, 0.6, 1.4); });
    },
    siren: function (w) {
      var o = tone('sawtooth', 600, 600, w, 0.6, 3);
      for (var i = 0; i < 6; i++) o.frequency.linearRampToValueAtTime(i % 2 ? 600 : 1300, w + (i + 1) * 0.5);
    }
  };

  // Server vaqtini audio soatiga o'tkazadi. Karnay kechikishi telefonlarda har xil, uni ayiramiz.
  function audioTime(at, now) {
    var latency = ctx.outputLatency || ctx.baseLatency || 0;
    return Math.max(ctx.currentTime, ctx.currentTime + (at - now) / 1000 - latency);
  }

  function synth(now) {
    if (!ctx || ctx.state !== 'running' || item.mode === 'track') return;
    var elapsed = now - item.at, until = elapsed + AHEAD;
    Effects.notes(item, Math.max(cursor, elapsed - 30), until).forEach(function (n) {
      play[n.kind](audioTime(item.at + n.t, now));
    });
    cursor = Math.max(cursor, until);
  }

  /* ---------- Musiqa ---------- */

  function tryPlay() {
    var p = media.play();
    if (p && p.catch) p.catch(function () { blocked = true; }); // teginish kerak bo'ladi
  }

  function music(now) {
    if (!media) return;

    if (playing && stopAt !== null && now >= stopAt) {
      media.pause();
      playing = null;
      stopAt = null;
    }

    if (!playing && item.mode === 'track' && !item.done && mediaReady && now >= item.at - 30) {
      var start = (now - item.at) / 1000;
      if (media.duration && start >= media.duration) { item.done = true; return; }
      playing = item;
      media.currentTime = Math.max(0, start);
      media.playbackRate = 1;
      tryPlay();
      lastFix = now;
      return;
    }

    // Har bir telefon o'z tezligida biroz ilgarilab yoki orqada qolib ketadi: tuzatamiz
    if (!playing || now - lastFix < 500) return;
    lastFix = now;
    var expected = (now - playing.at) / 1000;
    if (media.duration && expected >= media.duration) {
      media.pause();
      playing.done = true;
      playing = null;
      return;
    }
    if (media.paused) { // tizim to'xtatib qo'ygan (qo'ng'iroq va h.k.)
      media.currentTime = expected;
      tryPlay();
      return;
    }
    var diff = media.currentTime - expected;
    if (Math.abs(diff) > 0.5) media.currentTime = expected + 0.05; // sakrashning o'zi ham vaqt oladi
    else media.playbackRate = Math.abs(diff) < 0.03 ? 1 : 1 - Math.max(-0.05, Math.min(0.05, diff));
  }

  /* ---------- Tashqi interfeys ---------- */

  window.Sound = {
    AHEAD: AHEAD,

    /** Faqat foydalanuvchi bosgan paytda chaqiriladi, aks holda brauzer ovozni bloklaydi. */
    init: function () {
      try {
        // iPhone'da jimlik tugmasi yoqilgan bo'lsa ham chiqsin (iOS 17+)
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
        ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        var data = noise.getChannelData(0);
        for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      } catch (e) { ctx = null; }

      media = new Audio();
      media.setAttribute('playsinline', '');
      media.preload = 'auto';
      media.src = SILENT;
      var p = media.play();
      if (p && p.then) p.then(function () { media.pause(); }, function () {});
      if ('mediaSession' in navigator && window.MediaMetadata) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: document.title, artist: 'Yorug\'lik shousi' });
      }
      this.resume();
    },

    /** Qo'ng'iroq yoki ekran qulfidan keyin; teginishda chaqirilsa, bloklangan ovoz ham ochiladi. */
    resume: function () {
      if (ctx && ctx.state !== 'running') ctx.resume().catch(function () {});
      if (blocked && playing) {
        blocked = false;
        tryPlay();
      }
    },

    /** Foydalanuvchi ekranga tegishi kerakmi (brauzer ovozni bloklagan). */
    needsTap: function () {
      return blocked || !!(ctx && ctx.state !== 'running' && ctx.state !== 'closed');
    },

    /** Musiqani butunligicha oldindan yuklab qo'yadi: shou paytida tarmoqqa bog'liq bo'lmasin. */
    loadTrack: function (url) {
      if (!media || !url || url === mediaUrl) return;
      mediaUrl = url;
      fetch(url)
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then(function (blob) {
          if (url !== mediaUrl) return;
          if (playing) { media.pause(); playing = null; }
          mediaReady = false;
          media.onloadedmetadata = function () { mediaReady = true; };
          media.src = URL.createObjectURL(blob);
          media.load();
        })
        .catch(function () { if (url === mediaUrl) mediaUrl = null; });
    },

    /** Tez-tez va har yangi buyruqda chaqiriladi. `next` - AHEAD ms keyin amalda bo'ladigan buyruq. */
    update: function (next, now) {
      if (!next) return;
      if (!item || item.id !== next.id) {
        if (out) out.gain.setValueAtTime(0, audioTime(next.at, now)); // oldingi signal shu paytda uziladi
        if (ctx) {
          out = ctx.createGain();
          out.connect(ctx.destination);
        }
        if (playing) stopAt = next.at;
        item = next;
        cursor = 0;
      }
      music(now);
      synth(now);
    }
  };
})();
