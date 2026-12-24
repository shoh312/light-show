'use strict';
// Shou holati: hozir qaysi effekt va fonar rejimi ketyapti, kimlar ulangan.
const { normalizeEffect, normalizeTorch, normalizeSound, CommandError } = require('./commands');

/**
 * Server vaqti (ms). Monoton: kompyuter soati NTP orqali to'g'rilansa ham sakramaydi.
 */
const now = () => performance.timeOrigin + performance.now();

class Show {
  constructor({ zones, leadMs }) {
    this.zones = zones;
    this.leadMs = leadMs;
    this.lastId = 0;
    this.participants = new Map(); // clientId -> { socketId, zone, torch }
    this.stop();
  }

  /** Buyruqni leadMs dan keyin bajariladigan qilib rejalashtiradi, yangi holatni qaytaradi. */
  run(command) {
    const { effect, torch, sound } = command || {};
    if (!effect && !torch && !sound) throw new CommandError('Пустая команда');
    // Avval hammasini tekshiramiz: yarmi noto'g'ri buyruq holatni o'zgartirmasin
    const nextEffect = effect && normalizeEffect(effect, this.zones);
    const nextTorch = torch && normalizeTorch(torch);

    let nextSound = sound && normalizeSound(sound);
    // Sanoq boshqa effekt bilan to'xtatilsa, uning signallari ham to'xtaydi
    if (nextEffect && !nextSound && this.state.sound.mode === 'countdown') nextSound = { mode: 'off' };

    const sentAt = now();
    const stamp = { id: ++this.lastId, at: sentAt + this.leadMs };
    this.state = {
      sentAt,
      stop: false,
      effect: nextEffect ? { ...nextEffect, ...stamp } : this.state.effect,
      torch: nextTorch ? { ...nextTorch, ...stamp } : this.state.torch,
      sound: nextSound ? { ...nextSound, ...stamp } : this.state.sound,
    };
    return this.state;
  }

  /** STOP kutmaydi: telefonlar uni kelgan zahoti, navbatni tozalab bajaradi. */
  stop() {
    const sentAt = now();
    const stamp = { id: ++this.lastId, at: sentAt };
    this.state = {
      sentAt,
      stop: true,
      effect: { type: 'blackout', idle: true, ...stamp }, // idle: telefonda "Kuting..." matni ko'rinadi
      torch: { mode: 'off', ...stamp },
      sound: { mode: 'off', ...stamp },
    };
    return this.state;
  }

  /**
   * Ishtirokchi clientId bo'yicha hisoblanadi: Wi-Fi uzilib qaytgan telefon eski
   * ulanishi hali yopilmagan bo'lsa ham ikki marta sanalmaydi.
   */
  join(socketId, data) {
    const zone = this.zones.find((z) => z.id === data?.zone) || this.zones[0];
    const id = String(data?.id || socketId).slice(0, 40);
    this.participants.set(id, { socketId, zone: zone.id, torch: data?.torch === true });
    return id;
  }

  leave(socketId, id) {
    if (this.participants.get(id)?.socketId === socketId) this.participants.delete(id);
  }

  stats() {
    const zones = Object.fromEntries(this.zones.map((z) => [z.id, 0]));
    let torch = 0;
    for (const p of this.participants.values()) {
      zones[p.zone]++;
      if (p.torch) torch++;
    }
    return { total: this.participants.size, zones, torch };
  }
}

module.exports = { Show, now };
