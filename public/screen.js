/* Katta ekran: QR kod va hisoblagich; sanoq va finalda sahnaga aylanadi. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var WHO = { zone: null, zoneIndex: 0, zoneCount: 1, seed: 0 };
  var timeline = new Sync.Timeline();
  var stage = new Stage($('stage'));
  var socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true, reconnectionDelayMax: 2000 });
  var wall = $('wall'), WALL_CAP = 150;

  function addPhoto(id) {
    var img = document.createElement('img');
    img.src = '/photo/' + id;
    img.alt = '';
    img.onerror = function () { img.remove(); };
    wall.insertBefore(img, wall.firstChild); // eng yangisi oldinda
    wall.hidden = false;
    while (wall.children.length > WALL_CAP) wall.removeChild(wall.lastChild);
  }
  var clock = new Sync.ServerClock(function () { return socket.timeout(2000).emitWithAck('time'); });

  async function loadInfo() {
    try {
      var config = await (await fetch('/api/config')).json();
      var qr = await (await fetch('/api/qr')).json();
      $('event').textContent = config.eventName;
      $('url').textContent = qr.url.replace(/^https?:\/\//, '');
      $('qr').innerHTML = qr.svg; // o'z serverimiz yasagan SVG
      var two = !!qr.wifi;
      $('lobby').classList.toggle('two', two);
      $('wifi-box').hidden = $('site-cap').hidden = !two;
      if (two) {
        $('wifi').innerHTML = qr.wifi.svg;
        $('ssid').textContent = qr.wifi.ssid;
        $('pass').textContent = qr.wifi.password ? 'Пароль: ' + qr.wifi.password : '';
        document.querySelector('.steps').textContent = 'Сначала подключитесь к Wi-Fi по первому QR-коду и выключите мобильный интернет. Затем откройте сайт по второму QR-коду и нажмите «Присоединиться».';
      }
    } catch (e) { setTimeout(loadInfo, 2000); }
  }

  /* Hisoblagich yangi songacha asta o'sib boradi */
  var shown = 0, target = 0, timer = null;
  function setCount(n) {
    if (n > target) {
      $('count').classList.remove('up');
      void $('count').offsetWidth; // animatsiyani qaytadan boshlash
      $('count').classList.add('up');
    }
    target = n;
    timer = timer || setInterval(function () {
      var diff = target - shown;
      shown += Math.sign(diff) * Math.ceil(Math.abs(diff) / 8);
      $('count').textContent = shown;
      if (shown === target) { clearInterval(timer); timer = null; }
    }, 40);
  }

  socket.on('connect', function () {
    $('offline').hidden = true;
    loadInfo();
    clock.sync(9, true);
    socket.emit('screen', function (res) {
      timeline.receive(res.state, true);
      stage.setLogo(res.logoUrl);
      setCount(res.count);
      (res.photos || []).forEach(addPhoto);
    });
  });
  socket.on('disconnect', function () { $('offline').hidden = false; });
  socket.on('state', function (state) { timeline.receive(state); });
  socket.on('logo', function (url) { stage.setLogo(url); });
  socket.on('count', setCount);
  socket.on('photo', function (p) { addPhoto(p.id); });
  socket.on('photos-clear', function () { wall.replaceChildren(); wall.hidden = true; });
  setInterval(function () { if (socket.connected) clock.sync(5); }, 20000);

  (function render() {
    requestAnimationFrame(render);
    var now = clock.now();
    var effect = now === null ? null : timeline.at('effect', now);
    if (!effect) return;
    var f = Effects.frame(effect, now - effect.at, WHO);
    var active = f.digit !== null || f.logo !== null;
    if ($('stage').hidden === active) $('stage').hidden = !active;
    if (active) stage.draw(f);
  })();
})();
