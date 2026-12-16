/*
 * Ovoz: hamma telefon umumiy server vaqti bo'yicha bir paytda chaladi.
 * Signallar Web Audio'da sintez qilinadi (fayl yuklanmaydi), musiqa esa admin'dan keladi.
 */
(function () {
  'use strict';

  var AHEAD = 200; // ms: notalar audio soatiga shuncha oldindan qo'yiladi
  var ctx = null, noise = null, out = null, item = null, cursor = 0;
  var track = null, trackUrl = null, trackStarted = false;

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

  /* ---------- Vaqt ---------- */

  // Server vaqtini audio soatiga o'tkazadi. Karnay kechikishi telefonlarda har xil, uni ayiramiz.
  function audioTime(at, now) {
    var latency = ctx.outputLatency || ctx.baseLatency || 0;
    return Math.max(ctx.currentTime, ctx.currentTime + (at - now) / 1000 - latency);
  }

  function switchTo(next, now) {
    if (out) out.gain.setValueAtTime(0, audioTime(next.at, now)); // oldingi ovoz shu paytda uziladi
    out = ctx.createGain();
    out.connect(ctx.destination);
    item = next;
    cursor = 0;
    trackStarted = false;
  }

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
        this.resume();
      } catch (e) { ctx = null; }
    },

    /** Qo'ng'iroq yoki ekran qulfidan keyin tizim ovozni to'xtatib qo'yadi. */
    resume: function () {
      if (ctx && ctx.state !== 'running') ctx.resume().catch(function () {});
    },

    /** Musiqani oldindan yuklab, ochib qo'yadi. */
    loadTrack: function (url) {
      if (!ctx || !url || url === trackUrl) return;
      trackUrl = url;
      fetch(url)
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then(function (b) { return new Promise(function (ok, no) { ctx.decodeAudioData(b, ok, no); }); })
        .then(function (b) { if (url === trackUrl) track = b; })
        .catch(function () { if (url === trackUrl) trackUrl = null; });
    },

    /** Tez-tez chaqiriladi. `next` - AHEAD ms keyin amalda bo'ladigan buyruq. */
    update: function (next, now) {
      if (!ctx || !next) return;
      if (!item || item.id !== next.id) switchTo(next, now);
      if (ctx.state !== 'running') return;

      var elapsed = now - item.at;
      if (item.mode === 'track') {
        // Kechikkan telefon musiqaning kerakli joyidan qo'shiladi
        var skip = Math.max(0, elapsed) / 1000;
        if (trackStarted || !track || skip >= track.duration) return;
        trackStarted = true;
        var s = ctx.createBufferSource();
        s.buffer = track;
        s.connect(out);
        s.start(audioTime(Math.max(item.at, now), now), skip);
        return;
      }
      var until = elapsed + AHEAD;
      Effects.notes(item, Math.max(cursor, elapsed - 30), until).forEach(function (n) {
        play[n.kind](audioTime(item.at + n.t, now));
      });
      cursor = Math.max(cursor, until);
    }
  };
})();
