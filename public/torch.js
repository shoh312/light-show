/*
 * Fonar (faqat Android + HTTPS). Har qanday muvaffaqiyatsizlik jim o'tkaziladi:
 * bunday telefonda shunchaki ekran ishlaydi.
 */
(function () {
  'use strict';

  var track = null, lit = false, busy = false, fails = 0, report = function () {};

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function hasTorch(t) { return !!(t.getCapabilities && t.getCapabilities().torch); }

  /** Kamerani ochadi; unda fonar bo'lmasa yopib, null qaytaradi. */
  async function open(video) {
    var stream = await navigator.mediaDevices.getUserMedia({ video: video });
    var t = stream.getVideoTracks()[0];
    // Ba'zi telefonlarda imkoniyatlar ro'yxati kamera ishga tushgach paydo bo'ladi
    if (!hasTorch(t)) await wait(500);
    if (hasTorch(t)) return t;
    t.stop();
    return null;
  }

  async function acquire() {
    var t = await open({ facingMode: 'environment', width: { ideal: 320 }, height: { ideal: 240 } });
    if (t) return t;
    // Ko'p kamerali telefonlarda fonar boshqa orqa kameraga bog'langan bo'lishi mumkin
    var devices = await navigator.mediaDevices.enumerateDevices();
    var backs = devices.filter(function (d) { return d.kind === 'videoinput' && !/front|user/i.test(d.label); });
    for (var i = 0; i < backs.length && i < 4; i++) {
      try { t = await open({ deviceId: { exact: backs[i].deviceId } }); } catch (e) { t = null; }
      if (t) return t;
    }
    return null;
  }

  async function start() {
    if (busy) return;
    busy = true;
    lit = false;
    fails = 0;
    try { track = await acquire(); } catch (e) { track = null; }
    busy = false;
    report(!!track);
  }

  window.Torch = {
    /** @param onChange  (ishlaydimi: boolean) => void */
    init: function (onChange) {
      report = onChange;
      if (!/Android/i.test(navigator.userAgent)) return; // iPhone'da keraksiz kamera so'rovi chiqmasin
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return; // HTTPS emas
      start();
      document.addEventListener('visibilitychange', function () {
        if (document.hidden || !track) return;
        // Sahifa yashiringanda tizim fonarni o'chiradi yoki kamerani tortib oladi
        if (track.readyState === 'ended') start();
        else lit = null;
      });
    },

    /**
     * Kerakli holatni beradi; har kadrda chaqirish mumkin. Kamera buyrug'i asinxron,
     * shuning uchun bir vaqtda bittasi ketadi va oxirgi kerakli holat yutadi.
     */
    set: function (on) {
      if (!track || busy || lit === on) return;
      busy = true;
      track.applyConstraints({ advanced: [{ torch: on }] }).then(function () {
        lit = on;
        fails = 0;
      }, function () {
        if (++fails < 5) return wait(200);
        track.stop();
        track = null;
        report(false);
      }).then(function () { busy = false; });
    }
  };
})();
