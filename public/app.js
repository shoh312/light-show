/* Ishtirokchi sahifasi: qo'shilish, ulanish va effektlarni ko'rsatish. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var config = null, zone = null, torchOk = false, socket = null, clock = null;
  var timeline = new Sync.Timeline();
  var stage = new Stage($('show'));

  /* ---------- Xotira (inkognito rejimida yopiq bo'lishi mumkin) ---------- */

  function load(store, key) { try { return window[store].getItem(key); } catch (e) { return null; } }
  function save(store, key, value) { try { window[store].setItem(key, value); } catch (e) { /* shart emas */ } }

  // Tasodifiy belgi: qayta ulangan telefon ikki marta sanalmasligi uchun. Shaxsiy ma'lumot emas.
  var clientId = load('sessionStorage', 'id');
  if (!clientId) {
    clientId = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    save('sessionStorage', 'id', clientId);
  }
  var seed = 0;
  for (var i = 0; i < clientId.length; i++) seed = (Math.imul(seed, 31) + clientId.charCodeAt(i)) | 0;

  /* ---------- Qo'shilish oynasi ---------- */

  function showForm(data) {
    config = data;
    document.title = $('event').textContent = data.eventName;
    var saved = load('localStorage', 'zone');
    data.zones.forEach(function (z) {
      var label = document.createElement('label');
      var input = document.createElement('input');
      var span = document.createElement('span');
      input.type = 'radio';
      input.name = 'zone';
      input.value = z.id;
      input.checked = z.id === saved || data.zones.length === 1;
      input.onchange = function () { $('hint').textContent = ''; };
      span.textContent = z.name;
      label.appendChild(input);
      label.appendChild(span);
      $('zones').appendChild(label);
    });
  }

  function loadConfig() {
    fetch('/api/config')
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(showForm)
      .catch(function () { setTimeout(loadConfig, 1500); });
  }
  loadConfig();
  // Brauzer sahifani qayta yuklagan bo'lsa (odam boshqa ilovaga o'tib qaytganda bo'ladi)
  if (load('sessionStorage', 'joined')) $('go').textContent = 'Продолжить';
  $('lock').hidden = 'wakeLock' in navigator;
  if ($('photo-ok') && load('localStorage', 'photo-ok') === '0') $('photo-ok').checked = false;

  $('go').onclick = function () {
    var picked = document.querySelector('#zones input:checked');
    if (!picked) {
      $('hint').textContent = config ? 'Сначала выберите свой сектор' : 'Страница загружается, подождите';
      return;
    }
    zone = picked.value;
    save('localStorage', 'zone', zone);
    save('sessionStorage', 'joined', '1');
    $('join').hidden = true;
    $('show').hidden = false;

    Sound.init();
    fullscreen();
    keepAwake();
    connect();
    requestAnimationFrame(render);
    setInterval(playSound, 40);

    // Avval old kameradan rasm (ruxsat telefonda so'raladi), so'ng orqa kameradan fonar:
    // ikki kamera bir vaqtda ochilib qolmasligi uchun ketma-ket.
    var wantsPhoto = $('photo-ok') && $('photo-ok').checked && !load('sessionStorage', 'photo-sent');
    save('localStorage', 'photo-ok', $('photo-ok') && $('photo-ok').checked ? '1' : '0');
    (wantsPhoto ? captureSelfie() : Promise.resolve()).then(startTorch);
  };

  function startTorch() {
    Torch.init(function (ok) {
      torchOk = ok;
      // Ulanish yo'q bo'lsa, holat baribir keyingi "join" bilan ketadi
      if (socket && socket.connected) socket.emit('torch', ok);
    });
  }

  /* ---------- Katta ekran uchun selfi (ixtiyoriy, ruxsat so'raladi) ---------- */

  function captureSelfie() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.resolve();
    return navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } } })
      .then(function (stream) {
        var video = document.createElement('video');
        video.srcObject = stream;
        video.muted = true;
        video.playsInline = true;
        var stop = function () { stream.getTracks().forEach(function (t) { t.stop(); }); };
        return video.play()
          .then(function () { return new Promise(function (r) { setTimeout(r, 350); }); }) // kamera yorishsin
          .then(function () {
            var size = 240;
            var vw = video.videoWidth || size, vh = video.videoHeight || size, s = Math.min(vw, vh);
            var canvas = document.createElement('canvas');
            canvas.width = canvas.height = size;
            // kvadrat, markazdan
            canvas.getContext('2d').drawImage(video, (vw - s) / 2, (vh - s) / 2, s, s, 0, 0, size, size);
            stop();
            return new Promise(function (r) { canvas.toBlob(r, 'image/webp', 0.7); });
          })
          .then(function (blob) {
            if (!blob) return;
            save('sessionStorage', 'photo-sent', '1');
            return fetch('/api/photo', { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
          })
          .catch(function () { stop(); }); // kadr olinmadi
      })
      .catch(function () { /* ruxsat berilmadi yoki kamera yo'q - jim o'tkazamiz */ });
  }

  /* ---------- Ekran: to'liq va o'chmaydigan ---------- */

  function fullscreen() {
    var el = document.documentElement;
    if (document.fullscreenElement || !el.requestFullscreen) return; // iPhone'da yo'q
    el.requestFullscreen({ navigationUI: 'hide' }).catch(function () {});
  }
  // Tasodifan chiqib ketgan bo'lsa yoki ovoz to'xtagan bo'lsa, ekranga tegish kifoya
  $('show').onclick = function () { fullscreen(); Sound.resume(); };

  function keepAwake() {
    if ('wakeLock' in navigator) navigator.wakeLock.request('screen').catch(function () {});
  }

  /* ---------- Ulanish ---------- */

  function connect() {
    socket = io({
      transports: ['websocket', 'polling'],
      tryAllTransports: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000 // 300 telefon bir paytda qaytsa ham tasodifiy tarqaladi
    });
    clock = new Sync.ServerClock(function () { return socket.timeout(2000).emitWithAck('time'); });

    socket.on('connect', function () {
      clock.sync(9, true);
      socket.emit('join', { id: clientId, zone: zone, torch: torchOk }, function (res) {
        timeline.receive(res.state, true);
        playSound();
        setTimeout(function () { stage.setLogo(res.logoUrl); }, Math.random() * 2000);
        setTimeout(function () { Sound.loadTrack(res.trackUrl); }, Math.random() * 4000);
      });
    });
    socket.on('state', function (state) {
      timeline.receive(state);
      // Fonda taymerlar sekinlashadi, xabar esa keladi: STOP musiqani shu zahoti to'xtatsin
      playSound();
    });
    // Rasm 300 telefonga bir lahzada yuklanmasin
    socket.on('logo', function (url) {
      setTimeout(function () { stage.setLogo(url); }, Math.random() * 3000);
    });

    socket.on('track', function (url) {
      setTimeout(function () { Sound.loadTrack(url); }, Math.random() * 5000);
    });

    // Telefon soatlari sekin farqlanadi: vaqti-vaqti bilan qayta o'lchaymiz
    setInterval(function () { if (socket.connected) clock.sync(5); }, 20000 + Math.random() * 10000);

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      Sound.resume();
      keepAwake(); // tizim yashirin sahifaning Wake Lock'ini bekor qiladi
      resume();
    });
    window.addEventListener('online', resume);
  }

  function resume() {
    if (socket.connected) clock.sync(7, true); // uyqu paytida lokal soat to'xtagan bo'lishi mumkin
    else socket.connect();
  }

  function playSound() {
    var now = clock.now();
    // STOP'dan tashqari buyruqlar audio soatiga biroz oldindan qo'yiladi
    if (now !== null) Sound.update(timeline.at('sound', now + Sound.AHEAD), now);
  }

  /* ---------- Kadr chizish ---------- */

  var zoneIndex = -1;
  function render() {
    requestAnimationFrame(render);
    var now = clock.now();
    var effect = now === null ? null : timeline.at('effect', now);
    var status = socket.connected ? '' : 'Переподключение...';

    if (effect) {
      if (zoneIndex < 0) zoneIndex = config.zones.findIndex(function (z) { return z.id === zone; });
      stage.draw(Effects.frame(effect, now - effect.at, {
        zone: zone, zoneIndex: zoneIndex, zoneCount: config.zones.length, seed: seed
      }));
      var torch = timeline.at('torch', now);
      Torch.set(Effects.torchOn(torch, now - torch.at));
      if (socket.connected && effect.idle) status = 'Вы подключены ✓ Ждите...';
      if (Sound.needsTap()) status = 'Коснитесь экрана, чтобы включить звук';
    } else {
      status = 'Подключение...';
    }
    if ($('status').textContent !== status) $('status').textContent = status;
  }
})();
