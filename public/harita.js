// İzometrik dünya haritası. Izgara (gx, gy): ekranda x = gx - gy, y = gx + gy.
import { KAHRAMAN } from './game.js';

// Her bina 2,4 karelik bir alana oturur; "yuz" kapısının baktığı görünen yüzdür.
const YERLESIM = {
  genis: {
    binalar: {
      muze: { x: 1, y: 1, yuz: 'sag' }, okul: { x: -1, y: 5, yuz: 'sag' }, kale: { x: 5, y: -1, yuz: 'sol' },
      kayit: { x: 2, y: 8, yuz: 'sag' }, galeri: { x: 8, y: 2, yuz: 'sol' },
    },
    merkez: [4, 4],
    yollar: [[[4, 1], [4, 8]], [[1, 4], [8, 4]], [[1, 4], [1, 5]], [[3, 1], [5, 1]]],
    kara: (x, y) => x >= -3 && x <= 10 && y >= -3 && y <= 10 && x + y >= -1 && x + y <= 14 && Math.abs(x - y) <= 10,
    agaclar: [[-3, 3], [-2, 2], [3, -2], [7, -2], [10, 0], [9, 5], [6, 6], [5, 9], [-1, 8], [-2, 7], [6, 7], [9, 4], [-1, 2]],
    en: 10.6, boy: [-1, 14],
  },
  dar: {
    binalar: {
      muze: { x: 2, y: 0, yuz: 'sol' }, okul: { x: 2, y: 4, yuz: 'sag' }, kale: { x: 7, y: 5, yuz: 'sol' },
      galeri: { x: 7, y: 9, yuz: 'sag' }, kayit: { x: 12, y: 10, yuz: 'sol' },
    },
    merkez: [9, 7],
    yollar: [[[2, 2], [4, 2]], [[4, 2], [4, 7]], [[4, 7], [9, 7]], [[9, 7], [9, 12]], [[9, 12], [12, 12]]],
    kara: (x, y) => Math.abs(x - y) <= 4 && x + y >= -1 && x + y <= 26,
    agaclar: [[0, 2], [5, 2], [4, 0], [10, 6], [6, 3], [5, 9], [11, 7], [10, 13], [13, 12], [2, 6]],
    en: 5.1, boy: [-1, 26],
  },
};
const YUKSEKLIK = { muze: 2.5, okul: 2.4, kale: 2.3, kayit: 2.5, galeri: 2 };
const SORU = ['01110', '10001', '00001', '00110', '00100', '00000', '00100'];

export function haritaKur(canvas, kutu, binalar, gir) {
  const c = canvas.getContext('2d');
  const sakin = matchMedia('(prefers-reduced-motion: reduce)');
  let Y = YERLESIM.genis, yol = new Set(), kare = 60, ox = 0, oy = 0, dpr = 1, an = 0, acik = false, onceki = 0;
  let yer = 'merkez', adam = { x: 4, y: 4, yon: 1 }, rota = [], hedef = null;
  const dugme = {};
  for (const [id, b] of Object.entries(binalar)) {
    const d = document.createElement('button');
    d.type = 'button'; d.className = 'px'; d.dataset.bina = id; d.textContent = b.ad;
    d.onclick = () => git(id, true);
    dugme[id] = d; kutu.append(d);
  }

  const kapi = (id) => {
    if (id === 'merkez') return Y.merkez;
    const b = Y.binalar[id];
    return b.yuz === 'sag' ? [b.x + 2, b.y] : [b.x, b.y + 2];
  };
  const P = (x, y, z = 0) => [ox + ((x - y) * kare) / 2, oy + ((x + y) * kare) / 4 - (z * kare) / 2];

  function boyutla() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    const w = innerWidth, h = innerHeight, yeni = w / h > 0.95 ? YERLESIM.genis : YERLESIM.dar;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    if (yeni !== Y || !yol.size) {
      Y = yeni; yol = new Set();
      for (const [[x0, y0], [x1, y1]] of Y.yollar)
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) yol.add(`${x},${y}`);
      rota = []; hedef = null; [adam.x, adam.y] = kapi(yer);
    }
    const [v0, v1] = Y.boy, ust = 64; // üstteki başlık çubuğu
    const satir = (v1 - v0 + 2) / 4 + 1.5; // kare cinsinden toplam yükseklik: zemin + bina + uçurum
    kare = Math.min(w / Y.en, (h - ust - 8) / satir);
    ox = w / 2; oy = ust + ((h - ust) - satir * kare) / 2 + kare * 0.85 - (v0 * kare) / 4;
    for (const [id, d] of Object.entries(dugme)) {
      const b = Y.binalar[id], [x, y] = P(b.x, b.y, YUKSEKLIK[id]);
      d.style.left = `${x}px`; d.style.top = `${y}px`;
    }
  }

  // Yol kareleri üzerinde en kısa rota
  function rotaBul(bas, son) {
    const ilk = bas.map(Math.round), once = new Map([[ilk.join(), null]]), sira = [ilk];
    while (sira.length) {
      const [x, y] = sira.shift();
      if (x === son[0] && y === son[1]) break;
      for (const k of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]])
        if (yol.has(k.join()) && !once.has(k.join())) { once.set(k.join(), [x, y]); sira.push(k); }
    }
    const r = [];
    for (let k = son; k; k = once.get(k.join())) r.unshift(k);
    return r;
  }
  function git(id, girsin) {
    hedef = { id, girsin };
    rota = rotaBul([adam.x, adam.y], kapi(id));
    if (sakin.matches) { [adam.x, adam.y] = kapi(id); rota = []; }
    isaretle(id);
  }
  function isaretle(id) { for (const [k, d] of Object.entries(dugme)) d.classList.toggle('secili', k === id); }
  // Basılan yöne en çok uyan komşu durağa gider
  function yonGit(dx, dy) {
    const [bx, by] = P(...kapi(hedef?.id ?? yer));
    let en = null, enPuan = Infinity;
    for (const id of ['merkez', ...Object.keys(Y.binalar)]) {
      const [x, y] = P(...kapi(id)), ux = x - bx, uy = (y - by) * 1.6, u = Math.hypot(ux, uy);
      if (u < 1) continue;
      const uyum = (ux * dx + uy * dy) / u;
      if (uyum > 0.35 && u / uyum ** 2 < enPuan) { enPuan = u / uyum ** 2; en = id; }
    }
    if (en) git(en, false);
  }

  function ilerle(dt) {
    let kalan = 6 * dt;
    while (rota.length && kalan > 0) {
      const [x, y] = rota[0], ux = x - adam.x, uy = y - adam.y, u = Math.hypot(ux, uy);
      if (ux - uy) adam.yon = Math.sign(ux - uy);
      if (u <= kalan) { adam.x = x; adam.y = y; rota.shift(); kalan -= u; } else { adam.x += (ux / u) * kalan; adam.y += (uy / u) * kalan; kalan = 0; }
    }
    if (hedef && !rota.length) {
      const h = hedef; hedef = null; yer = h.id;
      if (h.girsin && yer !== 'merkez') gir(yer);
    }
  }

  // ---- çizim ----
  function cok(noktalar, renk) {
    c.fillStyle = renk; c.strokeStyle = renk; c.lineWidth = 0.6; c.beginPath();
    for (const [x, y] of noktalar) c.lineTo(x, y);
    c.closePath(); c.fill(); c.stroke(); // ince kenar, komşu yüzeyler arasındaki aralığı kapatır
  }
  const ust = (x0, y0, x1, y1, z, renk) => cok([P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)], renk);
  const sag = (x, y0, y1, z0, z1, renk) => cok([P(x, y0, z0), P(x, y1, z0), P(x, y1, z1), P(x, y0, z1)], renk);
  const sol = (y, x0, x1, z0, z1, renk) => cok([P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)], renk);
  function blok(x, y, w, d, z, h, [r1, r2, r3]) {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - d / 2, y1 = y + d / 2;
    sol(y1, x0, x1, z, z + h, r2); sag(x1, y0, y1, z, z + h, r3); ust(x0, y0, x1, y1, z + h, r1);
  }
  // Görünen iki yüzden birine, orta noktadan "a" kadar kaymış dikdörtgen
  const yuzey = (b, yuz, r, a0, a1, z0, z1, renk) => yuz === 'sag'
    ? sag(b.x + r, b.y - a1, b.y - a0, z0, z1, renk) : sol(b.y + r, b.x + a0, b.x + a1, z0, z1, renk);
  function daire(b, yuz, r, a, z, cap, renk) {
    cok(Array.from({ length: 24 }, (_, i) => {
      const u = a + Math.cos((i * Math.PI) / 12) * cap, k = z + Math.sin((i * Math.PI) / 12) * cap;
      return yuz === 'sag' ? P(b.x + r, b.y - u, k) : P(b.x + u, b.y + r, k);
    }), renk);
  }
  const MOR = ['#A9A4F0', '#7A74D6', '#5752B4'], ALTIN = ['#FFE08A', '#FFC83D', '#E0A020'], KREM = ['#FFF3D6', '#F6E2B8', '#DCC190'],
    TUGLA = ['#E0793F', '#C8642E', '#A34B20'], AK = ['#FFFFFF', '#F4F1FF', '#C9C5F2'], KOYU = ['#4B47A0', '#2A2661', '#1B1840'];

  const CIZ = {
    kayit(b) {
      blok(b.x, b.y, 2.4, 2.4, 0, 0.18, KREM);
      ust(b.x - 0.7, b.y - 0.7, b.x + 0.7, b.y + 0.7, 0.19, '#C9A868');
      const z = 0.62 + (sakin.matches ? 0 : Math.sin(an * 2.4) * 0.07), r = 0.8;
      blok(b.x, b.y, r * 2, r * 2, z, r * 2, ['#FFE08A', '#FFC83D', '#E0A020']);
      for (const yuz of ['sol', 'sag']) {
        const koyu = '#8C3B1E';
        for (const [a, k] of [[-r, 0], [r - 0.12, 0], [-r, r * 2 - 0.12], [r - 0.12, r * 2 - 0.12]]) yuzey(b, yuz, r, a, a + 0.12, z + k, z + k + 0.12, koyu);
        SORU.forEach((s, i) => [...s].forEach((v, j) => v === '1' && yuzey(b, yuz, r, (j - 2.5) * 0.17, (j - 1.5) * 0.17, z + 1.4 - (i + 1) * 0.17, z + 1.4 - i * 0.17, koyu)));
      }
    },
    okul(b) {
      blok(b.x, b.y, 2.2, 2.2, 0, 1.05, KREM);
      for (const yuz of ['sol', 'sag']) for (const a of [-0.85, 0.45]) { yuzey(b, yuz, 1.1, a, a + 0.42, 0.42, 0.84, '#8C3B1E'); yuzey(b, yuz, 1.1, a + 0.05, a + 0.37, 0.47, 0.79, '#7FD4FF'); }
      yuzey(b, b.yuz, 1.1, -0.24, 0.24, 0, 0.74, '#8C3B1E');
      blok(b.x, b.y, 2.45, 2.45, 1.05, 0.2, TUGLA); blok(b.x, b.y, 1.7, 1.7, 1.25, 0.2, TUGLA);
      blok(b.x, b.y, 0.8, 0.8, 1.45, 0.55, KREM);
      for (const yuz of ['sol', 'sag']) { daire(b, yuz, 0.4, 0, 1.74, 0.22, '#8C3B1E'); daire(b, yuz, 0.4, 0, 1.74, 0.17, '#FFFFFF'); yuzey(b, yuz, 0.4, -0.02, 0.02, 1.74, 1.87, '#1B1840'); yuzey(b, yuz, 0.4, 0, 0.1, 1.72, 1.76, '#1B1840'); }
      blok(b.x, b.y, 1, 1, 2, 0.16, TUGLA);
    },
    kale(b) {
      const kule = (dx, dy) => {
        blok(b.x + dx, b.y + dy, 0.72, 0.72, 0, 1.5, MOR);
        for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) blok(b.x + dx + i * 0.25, b.y + dy + j * 0.25, 0.22, 0.22, 1.5, 0.18, MOR);
      };
      kule(-0.84, -0.84); kule(0.84, -0.84); kule(-0.84, 0.84);
      blok(b.x, b.y, 1.9, 1.9, 0, 0.95, MOR);
      yuzey(b, b.yuz, 0.95, -0.36, 0.36, 0, 0.74, '#1B1840'); yuzey(b, b.yuz, 0.95, -0.28, 0.28, 0, 0.66, binalar.kale.acik() ? '#FFF3D6' : '#7A4A30');
      const [dx, dy] = P(b.x, b.y, 0.95), h = kare * 0.62;
      c.fillStyle = '#F4F1FF'; c.fillRect(dx - 1.5, dy - h, 3, h);
      c.fillStyle = binalar.kale.acik() ? '#3DDC84' : '#FF5DA2'; c.fillRect(dx + 1.5, dy - h, kare * 0.3, kare * 0.19);
      kule(0.84, 0.84);
    },
    muze(b) {
      blok(b.x, b.y, 2.4, 2.4, 0, 0.14, AK); blok(b.x, b.y, 2.15, 2.15, 0.14, 0.14, AK);
      blok(b.x, b.y, 1.45, 1.45, 0.28, 0.95, KOYU);
      yuzey(b, b.yuz, 0.725, -0.22, 0.22, 0.28, 0.98, '#FFC83D');
      for (const a of [-0.85, -0.3, 0.3, 0.85]) { blok(b.x + 0.85, b.y + a, 0.2, 0.2, 0.28, 0.95, AK); if (a < 0.8) blok(b.x + a, b.y + 0.85, 0.2, 0.2, 0.28, 0.95, AK); }
      blok(b.x, b.y, 2.2, 2.2, 1.23, 0.18, AK); blok(b.x, b.y, 1.5, 1.5, 1.41, 0.14, AK);
      blok(b.x, b.y, 0.5, 0.5, 1.55, 0.1, KOYU); blok(b.x, b.y, 0.16, 0.16, 1.65, 0.18, ALTIN); blok(b.x, b.y, 0.55, 0.55, 1.83, 0.4, ALTIN);
    },
    galeri(b) { // dev fotoğraf makinesi
      const u = b.yuz === 'sag', w = u ? 1.5 : 2.3, d = u ? 2.3 : 1.5, r = 0.75;
      blok(b.x, b.y, w, d, 0, 0.32, KOYU); blok(b.x, b.y, w, d, 0.32, 0.72, ['#FF8FC0', '#FF5DA2', '#D63B80']); blok(b.x, b.y, w, d, 1.04, 0.22, KOYU);
      blok(b.x, b.y, u ? 0.9 : 0.85, u ? 0.85 : 0.9, 1.26, 0.28, KOYU);
      blok(b.x + (u ? 0 : -0.8), b.y + (u ? 0.8 : 0), 0.32, 0.32, 1.26, 0.14, ALTIN);
      daire(b, b.yuz, r, 0, 0.66, 0.52, '#1B1840'); daire(b, b.yuz, r, 0, 0.66, 0.42, '#C9C5F2'); daire(b, b.yuz, r, 0, 0.66, 0.34, '#2A2661'); daire(b, b.yuz, r, -0.1, 0.77, 0.11, '#7FD4FF');
      yuzey(b, b.yuz, r, 0.68, 0.98, 1.08, 1.22, '#FFF3D6');
    },
  };
  function agac(x, y) {
    blok(x, y, 0.18, 0.18, 0, 0.35, ['#7A4A30', '#7A4A30', '#5A3420']);
    blok(x, y, 0.72, 0.72, 0.35, 0.42, ['#2FB86C', '#23995A', '#1A7A47']); blok(x, y, 0.44, 0.44, 0.77, 0.32, ['#3CC87A', '#2AA865', '#1F8A50']);
  }
  function robot() {
    const [x, y] = P(adam.x, adam.y), p = Math.max(2, Math.round(kare / 26)), yuru = rota.length ? Math.floor(an * 10) % 2 : 0;
    c.fillStyle = 'rgb(27 24 64 / .3)'; c.beginPath(); c.ellipse(x, y, p * 6, p * 2.6, 0, 0, 7); c.fill();
    const bx = Math.round(x - p * 8), by = Math.round(y - p * 16);
    for (const [a, b, w, h, renk] of KAHRAMAN) { c.fillStyle = renk; c.fillRect(bx + (adam.yon < 0 ? 16 - a - w : a) * p, by + b * p, w * p, h * p); }
    c.fillStyle = '#F4F1FF'; c.fillRect(bx + 4 * p, by + 14 * p, 3 * p, (yuru ? 1 : 2) * p); c.fillRect(bx + 9 * p, by + 14 * p, 3 * p, (rota.length && !yuru ? 1 : 2) * p);
  }
  function ciz() {
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#2E2A6B'; c.fillRect(0, 0, innerWidth, innerHeight);
    for (let i = 0; i < 70; i++) {
      c.fillStyle = i % 4 ? '#8A84E0' : '#F4F1FF';
      c.fillRect(Math.round(((i * 137.5) % 1000) / 1000 * innerWidth), Math.round(((i * 73.7 + i * i * 3.1) % 1000) / 1000 * innerHeight), 3, 3);
    }
    const kareler = [];
    for (let x = -4; x <= 14; x++) for (let y = -4; y <= 14; y++) if (Y.kara(x, y)) kareler.push([x, y]);
    kareler.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const [x, y] of kareler) {
      const [a, b, d, e] = [x - 0.5, x + 0.5, y - 0.5, y + 0.5];
      if (!Y.kara(x, y + 1)) { sol(e, a, b, -0.75, 0, '#C8642E'); sol(e, a, b, -0.16, 0, '#2FB86C'); }
      if (!Y.kara(x + 1, y)) { sag(b, d, e, -0.75, 0, '#8C3B1E'); sag(b, d, e, -0.16, 0, '#23995A'); }
      ust(a, d, b, e, 0, yol.has(`${x},${y}`) ? '#FFE3A8' : (x + y) % 2 ? '#3DDC84' : '#38D07C');
    }
    const nesneler = [
      ...Object.entries(Y.binalar).map(([id, b]) => [b.x + b.y, () => CIZ[id](b)]),
      ...Y.agaclar.map(([x, y]) => [x + y, () => agac(x, y)]), [adam.x + adam.y + 0.1, robot],
    ].sort((a, b) => a[0] - b[0]);
    for (const [, f] of nesneler) f();
  }
  function dongu(z) {
    if (!acik) return;
    const dt = Math.min((z - onceki) / 1000, 0.1); onceki = z; an += dt;
    ilerle(dt); if (!acik) return;
    ciz(); requestAnimationFrame(dongu);
  }
  addEventListener('resize', () => { if (acik) boyutla(); });
  addEventListener('keydown', (e) => {
    if (!acik || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
    const yon = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] }[e.code];
    if (yon) { e.preventDefault(); document.activeElement?.blur?.(); return yonGit(...yon); }
    if ((e.code === 'Enter' || e.code === 'Space') && !document.activeElement?.closest('button,a')) {
      e.preventDefault(); const id = hedef?.id ?? yer; if (id !== 'merkez') git(id, true);
    }
  });
  return {
    goster(v) {
      if (v === acik) return;
      acik = v; canvas.hidden = !v;
      if (v) { rota = []; hedef = null; boyutla(); isaretle(yer); requestAnimationFrame((z) => { onceki = z; dongu(z); }); }
    },
  };
}
