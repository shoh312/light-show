/* Boshqaruv paneli: buyruqlar, jonli ko'rinish, ssenariy va klaviatura. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  let config = null;
  const timeline = new Sync.Timeline();
  const socket = io('/admin', {
    autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true, reconnectionDelayMax: 1000,
  });
  const clock = new Sync.ServerClock(() => socket.timeout(2000).emitWithAck('time'));

  /* ---------- Xabar ---------- */

  let toastTimer;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
  }

  /* ---------- Kirish va ulanish ---------- */

  $('login').onsubmit = async (e) => {
    e.preventDefault();
    $('login-error').textContent = '';
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: $('password').value }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      $('password').value = '';
      $('password').blur();
      socket.connect();
    } catch (err) {
      $('login-error').textContent = err instanceof TypeError ? 'Нет связи с сервером' : err.message;
    }
  };

  socket.on('connect_error', (err) => {
    if (err.message !== 'unauthorized') return setLink(false);
    $('panel').hidden = true;
    $('login').hidden = false;
    $('password').focus();
  });
  socket.on('connect', () => {
    $('login').hidden = true;
    $('panel').hidden = false;
    setLink(true);
    clock.sync(9, true);
  });
  socket.on('disconnect', () => setLink(false));
  socket.on('init', (data) => {
    timeline.receive(data.state, true);
    showStats(data.stats);
    showLogo(data.logoUrl);
    showTrack(data.trackUrl);
  });
  socket.on('state', (state) => timeline.receive(state));
  socket.on('stats', showStats);
  socket.on('logo', showLogo);
  socket.on('track', showTrack);
  setInterval(() => { if (socket.connected) clock.sync(5); }, 20000);

  function setLink(ok) {
    $('link').textContent = ok ? 'Связь есть' : 'Нет связи с сервером';
    $('link').className = ok ? 'ok' : 'bad';
  }

  function showStats(stats) {
    $('total').textContent = stats.total;
    $('torches').textContent = stats.torch;
    config.zones.forEach((z, i) => { tiles[i].count.textContent = stats.zones[z.id]; });
  }

  function showLogo(url) {
    $('logo-preview').hidden = !url;
    if (url) $('logo-preview').src = url;
  }

  function showTrack(url) { document.querySelectorAll('.track-play').forEach((b) => { b.disabled = !url; }); }

  /* ---------- Buyruq yuborish ---------- */

  function send(command) {
    // Uzilgan paytda socket.io buyruqni yig'ib, keyin kutilmaganda yuborib yuborardi
    if (!socket.connected) { toast('Нет связи с сервером, команда не отправлена'); return false; }
    socket.timeout(2000).emit('run', command, (err, res) => {
      if (err) toast('Сервер не ответил');
      else if (!res.ok) toast(res.error);
    });
    return true;
  }

  function stop() {
    // STOP'ni esa ataylab navbatga qo'yamiz: aloqa tiklangan zahoti yetib boradi
    socket.emit('stop');
    if (!socket.connected) toast('Нет связи: STOP отправится, как только связь восстановится');
  }
  $('stop').onclick = stop;
  $('clear-photos').onclick = function () {
    if (socket.connected) { socket.emit('clearPhotos'); toast('Фото очищены'); }
    else toast('Нет связи с сервером');
  };

  /* ---------- Effekt sozlamalarini o'qish ---------- */

  const main = () => $('main').value;
  const read = {
    color: () => ({ type: 'color', color: main() }),
    blackout: () => ({ type: 'blackout' }),
    pulse: () => ({ type: 'pulse', color: main(), periodMs: $('pulse-period').value * 1000 }),
    strobe: () => ({ type: 'strobe', color: main(), hz: +$('strobe-hz').value }),
    bpm: () => ({ type: 'bpm', color: main(), bpm: +$('bpm-bpm').value }),
    sparkle: () => ({ type: 'sparkle', color: main(), density: $('sparkle-density').value / 100 }),
    wave: () => ({ type: 'wave', color: main(), direction: $('wave-dir').value, stepMs: +$('wave-step').value }),
    rainbow: () => ({ type: 'rainbow', stepMs: Math.round($('rainbow-step').value * 1000), mix: $('rainbow-mix').checked }),
    split: () => ({
      type: 'split',
      colors: Object.fromEntries([...$('split').querySelectorAll('input')].map((i) => [i.dataset.zone, i.value])),
    }),
    logo: () => ({ type: 'logo', text: $('logo-text').value, image: $('logo-image').checked, flash: $('logo-flash').checked }),
    final: () => ({ ...read.logo(), flash: true }),
    countdown: () => ({ type: 'countdown', from: 10, then: read[$('count-then').value]() }),
  };

  /** Kartaning to'liq buyrug'i: effekt va (sanoqda) unga hamroh ovoz. */
  const command = (name) => ({
    effect: read[name](),
    sound: name === 'countdown' && $('count-sound').checked ? { mode: 'countdown', from: 10 } : null,
  });
  const soundOf = (mode) => (mode === 'beat' ? { mode, bpm: +$('bpm-bpm').value } : mode === 'countdown' ? { mode, from: 10 } : { mode });

  /** Effektning odam o'qiydigan nomi. Noma'lum effektda xato tashlaydi. */
  function describe(e) {
    switch (e.type) {
      case 'color': return 'Цвет';
      case 'blackout': return 'Темнота';
      case 'pulse': return `Пульс, ${e.periodMs / 1000} с`;
      case 'strobe': return `Стробоскоп, ${e.hz} Гц`;
      case 'bpm': return `${e.bpm} BPM`;
      case 'sparkle': return `Искры, ${Math.round(e.density * 100)}%`;
      case 'wave': return `Волна ${e.direction === 'backward' ? 'сзади вперёд' : 'спереди назад'}, ${e.stepMs} мс`;
      case 'split': return 'Разделение';
      case 'rainbow': return `${e.mix ? 'Разноцветный зал' : 'Радуга'}, ${e.stepMs / 1000} с`;
      case 'logo': return [e.flash && 'белая вспышка', e.image && 'логотип', e.text && `"${e.text}"`].filter(Boolean).join(' + ');
      case 'countdown': return `Отсчёт ${e.from} → 0, затем: ${describe(e.then)}`;
      default: throw new Error('Неизвестный эффект');
    }
  }
  const TORCH = { on: 'горит', off: 'выключен', blink: 'мигает' };
  const SOUND = { off: 'выключен', beat: 'удары', chime: 'звон', boom: 'взрыв', siren: 'сирена', track: 'музыка', countdown: 'сигналы отсчёта' };

  /* ---------- Boshqaruv elementlari ---------- */

  document.querySelectorAll('[data-card]').forEach((card) => {
    const run = el('button', { type: 'button', textContent: 'Запустить' });
    const add = el('button', { type: 'button', className: 'add', textContent: '+ В сценарий' });
    run.dataset.run = add.dataset.add = card.dataset.card;
    card.append(el('div', { className: 'actions' }, run, add));
  });
  document.querySelectorAll('[data-run]').forEach((b) => { b.onclick = () => send(command(b.dataset.run)); });
  document.querySelectorAll('[data-add]').forEach((b) => { b.onclick = () => addCue(command(b.dataset.add)); });
  document.querySelectorAll('[data-torch]').forEach((b) => {
    b.onclick = () => send({ torch: { mode: b.dataset.torch, hz: +$('torch-hz').value } });
  });
  // Tezkor tugmalar: bitta bosishda tayyor kombinatsiya
  const FAST_HZ = Effects.MAX_HZ; // xavfsizlik chegarasidagi eng tez miltillash
  const quick = {
    disco: () => ({ effect: { type: 'rainbow', stepMs: 500, mix: true }, torch: { mode: 'blink', hz: FAST_HZ } }),
    rainbow: () => ({ effect: { ...read.rainbow(), mix: false } }),
    mix: () => ({ effect: { ...read.rainbow(), mix: true } }),
    'torch-fast': () => ({ torch: { mode: 'blink', hz: FAST_HZ } }),
  };
  document.querySelectorAll('[data-quick]').forEach((b) => { b.onclick = () => send(quick[b.dataset.quick]()); });
  document.querySelectorAll('[data-sound]').forEach((b) => { b.onclick = () => send({ sound: soundOf(b.dataset.sound) }); });
  document.querySelectorAll('input[type=range]').forEach((input) => {
    const output = input.parentNode.querySelector('output');
    const update = () => { output.textContent = input.value + input.dataset.unit; };
    input.addEventListener('input', update);
    update();
  });

  function preset(i) {
    const p = config.presetColors[i];
    if (!p) return;
    $('main').value = p.color;
    send({ effect: { type: 'color', color: p.color } });
  }

  const tiles = [];
  function build() {
    document.title = `${config.eventName} – управление`;
    $('logo-text').value = config.finalText;
    config.presetColors.slice(0, 9).forEach((p, i) => {
      const dot = el('i', {});
      dot.style.background = p.color;
      $('presets').append(el('button', { type: 'button', onclick: () => preset(i) }, dot, p.name, el('kbd', { textContent: i + 1 })));
    });
    config.zones.forEach((z, i) => {
      const digit = el('i', {}), count = el('b', { textContent: 0 });
      const tile = el('div', {}, digit, el('span', {}, z.name, count));
      tiles.push({ tile, digit, count });
      $('preview').append(tile);
      const input = el('input', { type: 'color', value: config.presetColors[(i + 1) % config.presetColors.length].color });
      input.dataset.zone = z.id;
      $('split').append(el('label', {}, z.id, input));
    });
  }

  /* ---------- Logotip yuklash ---------- */

  $('logo-file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      // Rasm 300 telefonga tarqaladi, shuning uchun shu yerda kichraytiramiz
      const bitmap = await createImageBitmap(file);
      const k = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
      const canvas = el('canvas', { width: Math.max(1, Math.round(bitmap.width * k)), height: Math.max(1, Math.round(bitmap.height * k)) });
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.85));
      const res = await fetch('/api/logo', { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast(`Картинка загружена (${Math.ceil(data.bytes / 1024)} КБ)`);
    } catch (err) {
      toast(err.name === 'InvalidStateError' ? 'Этот файл не открывается как картинка' : `Картинка не загружена: ${err.message}`);
    }
    e.target.value = ''; // shu faylni yana tanlash mumkin bo'lsin
  };

  $('track-file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error('больше 4 МБ');
      // Telefonlarga yubormasdan oldin ochilishini tekshiramiz
      const audio = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await file.arrayBuffer());
      const res = await fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
      if (!res.ok) throw new Error((await res.json()).error);
      toast(`Музыка загружена (${Math.round(audio.duration)} с). Подождите 15 секунд, пока телефоны её скачают.`);
    } catch (err) {
      toast(`Музыка не загружена: ${err.name === 'EncodingError' ? 'непонятный формат, дайте MP3' : err.message}`);
    }
    e.target.value = '';
  };

  /* ---------- Ssenariy ---------- */

  let cues = [], next = 0, live = -1;

  /** Fayldan yoki xotiradan kelgan ro'yxatni tekshiradi; yaroqsiz bo'lsa xato tashlaydi. */
  function parseCues(json) {
    const data = JSON.parse(json);
    if (!data || !Array.isArray(data.cues)) throw new Error('Это не файл сценария');
    return data.cues.map((c) => {
      if (!c || (!c.effect && !c.torch && !c.sound)) throw new Error('Есть пустой шаг');
      if (c.torch && !TORCH[c.torch.mode]) throw new Error('Неверный режим фонарика');
      if (c.sound && !SOUND[c.sound.mode]) throw new Error('Неверный тип звука');
      if (c.effect) describe(c.effect);
      return { name: String(c.name || ''), effect: c.effect || null, torch: c.torch || null, sound: c.sound || null };
    });
  }

  const cuesJson = () => JSON.stringify({ version: 1, cues }, null, 2);

  function cuesChanged() {
    localStorage.setItem('cues', cuesJson()); // sahifa yangilansa ham yo'qolmasin
    drawCues();
  }

  function addCue({ effect, sound }) {
    cues.push({ name: describe(effect), effect, torch: null, sound });
    cuesChanged();
    $('cues').lastElementChild.scrollIntoView({ block: 'nearest' });
  }

  function fire(i) {
    const { effect, torch, sound } = cues[i];
    if (!send({ effect, torch, sound })) return;
    live = i;
    next = i + 1;
    drawCues();
    $('cues').children[Math.min(next, cues.length - 1)].scrollIntoView({ block: 'nearest' });
  }

  function fireNext() {
    if (next < cues.length) return fire(next);
    next = 0; // oxirida Space shouni kutilmaganda qaytadan boshlab yubormasin
    live = -1;
    drawCues();
  }
  $('next').onclick = fireNext;

  /** by: -1 yuqoriga, 1 pastga, 0 o'chirish */
  function move(i, by) {
    const [cue] = cues.splice(i, 1);
    if (by) cues.splice(i + by, 0, cue);
    else if (i < next) next--;
    live = -1;
    cuesChanged();
  }

  function drawNext() {
    $('next').disabled = !cues.length;
    $('next-label').textContent = !cues.length ? 'Далее'
      : next < cues.length ? `Далее: ${cues[next].name || `Шаг ${next + 1}`}` : 'Конец. Вернуться в начало';
  }

  function drawCues() {
    $('cues-empty').hidden = cues.length > 0;
    drawNext();
    $('cues').replaceChildren(...cues.map(cueRow));
  }

  function cueRow(cue, i) {
    const button = (text, label, onclick, disabled) =>
      el('button', { type: 'button', textContent: text, ariaLabel: label, title: label, onclick, disabled: !!disabled });

    const dot = el('i', {});
    dot.style.background = (cue.effect && cue.effect.color) || '#000';

    const name = el('input', { type: 'text', value: cue.name, ariaLabel: 'Название шага' });
    name.oninput = () => {
      cue.name = name.value;
      localStorage.setItem('cues', cuesJson());
      drawNext();
    };

    const torch = el('select', { ariaLabel: 'Фонарик' },
      new Option('Фонарик: —', ''), new Option('Фонарик: вкл', 'on'),
      new Option('Фонарик: выкл', 'off'), new Option('Фонарик: мигать', 'blink'));
    torch.value = cue.torch ? cue.torch.mode : '';
    torch.onchange = () => {
      cue.torch = torch.value ? { mode: torch.value, hz: +$('torch-hz').value } : null;
      cuesChanged();
    };

    const sound = el('select', { ariaLabel: 'Звук' }, new Option('Звук: —', ''),
      ...Object.keys(SOUND).map((mode) => new Option(`Звук: ${SOUND[mode]}`, mode)));
    sound.value = cue.sound ? cue.sound.mode : '';
    sound.onchange = () => {
      cue.sound = sound.value ? soundOf(sound.value) : null;
      cuesChanged();
    };
    // Effektsiz qadam butunlay bo'sh qolmasin
    if (!cue.effect) {
      torch.options[0].disabled = !cue.sound;
      sound.options[0].disabled = !cue.torch;
    }

    const about = cue.effect ? describe(cue.effect) : 'Эффект без изменений';
    return el('li', { className: `cue${i === next ? ' next' : ''}${i === live ? ' live' : ''}` },
      el('div', { className: 'row' }, dot, name, button('▶', 'Запустить', () => fire(i))),
      el('div', { className: 'row' }, el('div', { className: 'muted', textContent: about, title: about }),
        button('↑', 'Вверх', () => move(i, -1), i === 0),
        button('↓', 'Вниз', () => move(i, 1), i === cues.length - 1),
        button('✕', 'Удалить', () => move(i, 0))),
      el('div', { className: 'row' }, torch, sound));
  }

  $('cue-save').onclick = () => {
    const url = URL.createObjectURL(new Blob([cuesJson()], { type: 'application/json' }));
    el('a', { href: url, download: 'scenariy.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('cue-load').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      cues = parseCues(await file.text());
      next = 0;
      live = -1;
      cuesChanged();
      toast(`Сценарий загружен: шагов ${cues.length}`);
    } catch (err) {
      toast(`Сценарий не загружен: ${err instanceof SyntaxError ? 'JSON повреждён' : err.message}`);
    }
    e.target.value = '';
  };

  /* ---------- Klaviatura ---------- */

  document.addEventListener('keydown', (e) => {
    if ($('panel').hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) stop();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target.matches('input[type=text], select')) return;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (e.code !== 'Space' && !digit) return;
    e.preventDefault();
    // Fokusdagi tugma ham Space'dan bosilib, ikkita buyruq ketib qolmasin
    if (document.activeElement) document.activeElement.blur();
    if (e.repeat) return; // bosib turilganda tez miltillash bo'lmasin
    if (digit) preset(digit[1] - 1);
    else fireNext();
  });

  /* ---------- Jonli ko'rinish: har bir zona hozir nima ko'rsatyapti ---------- */

  function render() {
    requestAnimationFrame(render);
    const now = clock.now();
    const effect = now === null ? null : timeline.at('effect', now);
    if (!effect) return;
    tiles.forEach(({ tile, digit }, i) => {
      const f = Effects.frame(effect, now - effect.at, {
        zone: config.zones[i].id, zoneIndex: i, zoneCount: tiles.length, seed: i * 7919,
      });
      tile.style.backgroundColor = `rgb(${f.rgb.join(',')})`;
      const text = f.digit !== null ? String(f.digit) : f.logoOpacity > 0.5 ? '★' : '';
      if (digit.textContent !== text) digit.textContent = text;
    });
    const torch = timeline.at('torch', now);
    const text = `Сейчас: ${describe(effect)}. Фонарик: ${TORCH[torch.mode]}. Звук: ${SOUND[timeline.at('sound', now).mode]}.`;
    if ($('now').textContent !== text) $('now').textContent = text;
  }

  /* ---------- Boshlash ---------- */

  (async function start() {
    try { config = await (await fetch('/api/config')).json(); } catch (e) { return setTimeout(start, 1000); }
    build();
    try { cues = parseCues(localStorage.getItem('cues') || '{"cues":[]}'); } catch (e) { cues = []; }
    drawCues();
    render();
    socket.connect();
  })();
})();
