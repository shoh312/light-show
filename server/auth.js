'use strict';
// Admin paroli. Cookie qiymati paroldan hosil qilinadi, shuning uchun server qayta
// ishga tushsa ham (parol .env da bo'lsa) operator qayta kirishi shart emas.
const crypto = require('crypto');

const COOKIE = 'ls_admin';
const MAX_FAILS = 10; // bitta IP dan daqiqasiga

function createAuth(password) {
  const token = crypto.createHmac('sha256', password).update('light-show-admin').digest('hex');
  const fails = new Map(); // ip -> { count, until }

  const equal = (a, b) => {
    const h = (s) => crypto.createHash('sha256').update(String(s)).digest();
    return crypto.timingSafeEqual(h(a), h(b));
  };

  const isAdmin = (cookieHeader) => {
    const m = /(?:^|;\s*)ls_admin=([0-9a-f]+)/.exec(cookieHeader || '');
    return !!m && equal(m[1], token);
  };

  const login = (req, res) => {
    const t = Date.now();
    for (const [ip, f] of fails) if (f.until < t) fails.delete(ip);
    const f = fails.get(req.ip) || { count: 0, until: t + 60000 };
    if (f.count >= MAX_FAILS) return res.status(429).json({ error: 'Juda ko\'p urinish. Bir daqiqa kuting.' });
    if (!equal(req.body?.password ?? '', password)) {
      f.count++;
      fails.set(req.ip, f);
      return res.status(401).json({ error: 'Parol noto\'g\'ri' });
    }
    // SameSite=Strict: begona saytlar admin nomidan so'rov yubora olmaydi
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: 7 * 864e5 });
    res.json({ ok: true });
  };

  const requireAdmin = (req, res, next) =>
    isAdmin(req.headers.cookie) ? next() : res.status(401).json({ error: 'Ruxsat yo\'q' });

  return { login, requireAdmin, isAdmin };
}

module.exports = { createAuth };
