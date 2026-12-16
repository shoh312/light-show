/*
 * Sahna: Effects.frame() natijasini to'liq ekranga chizadi (fon rangi, sanoq raqami,
 * logotip). Ishtirokchi telefoni va katta ekran birga ishlatadi.
 */
(function () {
  'use strict';

  function add(parent, tag, css) {
    var el = document.createElement(tag);
    el.style.cssText = css;
    return parent.appendChild(el);
  }

  function Stage(root) {
    var center = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;';
    root.style.backgroundColor = '#000';
    this.root = root;
    this.digit = add(root, 'div', center +
      'color:#fff;font:900 min(80vh,62vw)/1 system-ui,sans-serif;font-variant-numeric:tabular-nums');
    this.box = add(root, 'div', center + 'flex-direction:column;gap:5vmin;padding:6vmin;opacity:0');
    this.img = add(this.box, 'img', 'max-width:72vw;max-height:58vh;object-fit:contain;min-height:0');
    this.text = add(this.box, 'div',
      'color:#fff;font:800 min(11vw,14vh)/1.1 system-ui,sans-serif;text-align:center;overflow-wrap:anywhere');
    this.img.alt = '';
    this.last = {};
  }

  Stage.prototype.setLogo = function (url) {
    this.hasLogo = !!url;
    if (url) this.img.src = url; // oldindan yuklanadi, final paytida kutilmaydi
  };

  // DOM ga faqat qiymat o'zgarganda tegamiz: eski telefonlarda ham 60 fps bo'lsin
  Stage.prototype.set = function (key, value, apply) {
    if (this.last[key] === value) return;
    this.last[key] = value;
    apply.call(this, value);
  };

  Stage.prototype.draw = function (f) {
    this.set('bg', 'rgb(' + f.rgb.join(',') + ')', function (v) { this.root.style.backgroundColor = v; });
    this.set('digit', f.digit === null ? '' : String(f.digit), function (v) { this.digit.textContent = v; });
    this.set('text', f.logo ? f.logo.text : '', function (v) { this.text.textContent = v; });
    this.set('img', !!(f.logo && f.logo.image && this.hasLogo), function (v) { this.img.style.display = v ? '' : 'none'; });
    this.set('opacity', f.logoOpacity, function (v) { this.box.style.opacity = v; });
  };

  window.Stage = Stage;
})();
