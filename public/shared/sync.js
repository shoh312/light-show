/*
 * Sinxronizatsiya: umumiy soat (ServerClock) va buyruqlar navbati (Timeline).
 * Ishtirokchi, katta ekran, admin paneli va yuklama testi aynan shu kodni ishlatadi.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sync = factory();
})(this, function () {
  'use strict';

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /**
   * NTP uslubidagi soat. Tizim soati emas, monoton performance.now() ishlatiladi:
   * foydalanuvchi telefon soatini o'zgartirsa ham shou buzilmaydi.
   * @param ping   () => Promise<serverVaqti>
   * @param local  () => lokal vaqt (ms)
   */
  function ServerClock(ping, local) {
    this.ping = ping;
    this.local = local || function () { return performance.now(); };
    this.offset = null;  // server vaqti - lokal vaqt
    this.rtt = Infinity; // joriy o'lchovning eng yaxshi ping vaqti
    this.run = 0;
  }

  ServerClock.prototype.now = function () {
    return this.offset === null ? null : this.local() + this.offset;
  };

  /**
   * `count` marta ping qilib farqni yangilaydi. Eng tez kelgan yarmi olinadi (sekin
   * javoblar assimetrik bo'lib, xato beradi), ulardan mediana hisoblanadi.
   * `force` bo'lmasa, tarmoq tiqilgan paytdagi yomon o'lchov rad etiladi.
   */
  ServerClock.prototype.sync = async function (count, force) {
    var run = ++this.run, samples = [];
    for (var i = 0; i < count; i++) {
      if (i) await sleep(60);
      var t0 = this.local(), server;
      try { server = await this.ping(); } catch (e) { server = null; }
      if (run !== this.run) return; // yangiroq o'lchov boshlangan
      if (server === null) continue;
      var t1 = this.local();
      samples.push({ rtt: t1 - t0, offset: server - (t0 + t1) / 2 });
      // Birinchi javobdanoq taxminiy vaqt bilan ishlay boshlaymiz
      if (this.offset === null) this.offset = samples[0].offset;
    }
    if (!samples.length) return;
    samples.sort(function (a, b) { return a.rtt - b.rtt; });
    if (!force && samples[0].rtt > this.rtt * 2 + 20) {
      this.rtt *= 1.5; // sharoit butunlay o'zgargan bo'lsa, keyingi safar qabul qilinadi
      return;
    }
    var best = samples.slice(0, Math.ceil(samples.length / 2))
      .map(function (s) { return s.offset; })
      .sort(function (a, b) { return a - b; });
    var mid = best.length >> 1;
    this.offset = best.length % 2 ? best[mid] : (best[mid - 1] + best[mid]) / 2;
    this.rtt = samples[0].rtt;
  };

  /** Buyruqlarni bajarish vaqti (`at`) kelguncha ushlab turadigan navbat. */
  function Timeline() {
    this.effect = { current: null, queue: [], lastId: 0 };
    this.torch = { current: null, queue: [], lastId: 0 };
    this.sound = { current: null, queue: [], lastId: 0 };
  }

  /** @param reset  ulanish/qayta ulanish: eski navbat o'rniga server holati olinadi */
  Timeline.prototype.receive = function (state, reset) {
    ['effect', 'torch', 'sound'].forEach(function (name) {
      var ch = this[name], item = state[name];
      if (state.stop || reset) {
        ch.current = item;
        ch.queue = [];
      } else if (item.id !== ch.lastId) {
        ch.queue.push(item);
      }
      ch.lastId = item.id;
    }, this);
  };

  /** Hozir bajarilayotgan buyruq ('effect', 'torch' yoki 'sound'). */
  Timeline.prototype.at = function (name, now) {
    var ch = this[name];
    while (ch.queue.length && ch.queue[0].at <= now) ch.current = ch.queue.shift();
    return ch.current;
  };

  return { ServerClock: ServerClock, Timeline: Timeline };
});
