// Oyun dünyası. Mantıksal yükseklik her zaman 720; genişlik ekrana göre değişir.
const Y = 720, ZEMIN = 600, BLOK = 56, BLOK_Y = 384;
const HIZ = 310, YERCEKIMI = 2400, ZIPLAMA = 870, ADIM = 1 / 60;
const BOLUMLER = {
  kayit: {
    baslangic: 480, son: 3620, bayrak: 3340,
    bloklar: { ad: 700, eposta: 1040, okul: 1500, gno: 1840, github: 2200, rol: 2620 },
    boru: { x: 3000, y: 496, w: 112, h: 104 },
    cukurlar: [[1230, 1340], [2380, 2490]],
    coinler: [[860, 500], [900, 470], [940, 500], [1250, 440], [1285, 415], [1320, 440], [1680, 500], [1720, 500],
      [2030, 500], [2070, 470], [2400, 440], [2435, 415], [2470, 440], [2840, 500], [2880, 500], [3036, 400], [3076, 400]],
    bocekler: [{ x: 1660, sol: 1580, sag: 1790 }, { x: 2800, sol: 2700, sag: 2940 }],
  },
  // Sonuç bölümü: bloğa vurunca kalenin kapısı karara göre davranır.
  sonuc: {
    baslangic: 420, son: 1720, kale: 1060,
    bloklar: { sonuc: 760 }, cukurlar: [],
    coinler: [[560, 500], [600, 470], [640, 500]], bocekler: [],
  },
};
const KAPI_W = 104, KALE_W = 400;

export const KAHRAMAN = [
  [7, 0, 2, 2, '#FF5DA2'], [7, 2, 2, 1, '#F4F1FF'], [3, 3, 10, 7, '#F4F1FF'], [4, 4, 8, 5, '#1B1840'],
  [5, 5, 2, 2, '#3DDC84'], [9, 5, 2, 2, '#3DDC84'], [6, 8, 4, 1, '#3DDC84'], [4, 10, 8, 4, '#FF5DA2'],
  [1, 7, 3, 2, '#F4F1FF'], [12, 10, 3, 2, '#F4F1FF'],
];
const BOCEK = [
  [3, 1, 2, 2, '#1B1840'], [11, 1, 2, 2, '#1B1840'], [2, 3, 12, 8, '#B05CFF'], [4, 5, 3, 3, '#F4F1FF'],
  [9, 5, 3, 3, '#F4F1FF'], [5, 6, 2, 2, '#1B1840'], [9, 6, 2, 2, '#1B1840'], [7, 9, 2, 2, '#1B1840'],
];
const rastgele = (i) => { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); };

export function oyunKur(canvas, duraklar, olay) {
  const c = canvas.getContext('2d');
  const sakin = matchMedia('(prefers-reduced-motion: reduce)');
  const etiket = Object.fromEntries(duraklar.map((d) => [d.id, d.kisa]));
  let olcek = 1, dpr = 1, W = 1280, kam = 0, an = 0, artik = 0, onceki = 0;
  let calisiyor = false, baslikta = true, tamam = new Set(), kutlama = 0;
  const tus = { sol: false, sag: false, zipla: false, asagi: false };
  const o = { x: 480, y: ZEMIN - 60, w: 44, h: 60, vx: 0, vy: 0, yerde: true, yon: 1, sarsinti: 0, boruda: false };
  let ziplaIstek = 0;
  let B, bloklar, katilar, coinler, bocekler, parcalar = [];
  let uyku = false, gizli = false, final = null; // final: { karar, t, bitince }

  const yukle = (ad) => {
    B = BOLUMLER[ad];
    bloklar = Object.entries(B.bloklar).map(([id, x]) => ({ id, x, y: BLOK_Y, w: BLOK, h: BLOK, vurus: 0 }));
    katilar = B.boru ? [...bloklar, B.boru] : bloklar;
    coinler = B.coinler.map(([x, y]) => ({ x, y }));
    bocekler = B.bocekler.map((b) => ({ ...b, y: ZEMIN - 44, w: 44, h: 44, vx: 70, ezik: 0 }));
    Object.assign(o, { x: B.baslangic, y: ZEMIN - o.h, vx: 0, vy: 0, yerde: true, yon: 1, sarsinti: 0, boruda: false });
    final = null; gizli = false; kutlama = 0; kam = kamHedef();
  };
  const kapiOrta = () => B.kale + KALE_W / 2;

  const boyutla = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    olcek = canvas.height / Y;
    W = canvas.width / olcek;
    kam = kamHedef();
    ciz();
  };
  const kamHedef = () => Math.max(0, Math.min(B.son - W, o.x + o.w / 2 - W / 2));
  const carpar = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const birak = () => { for (const k in tus) tus[k] = false; o.vx = 0; ziplaIstek = 0; };

  function adim(dt) {
    an += dt;
    for (const b of bloklar) b.vurus = Math.max(0, b.vurus - dt);
    parcalar = parcalar.filter((p) => (p.t -= dt) > 0);
    for (const p of parcalar) { p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    if (!calisiyor) return;

    if (final) {
      final.t += dt;
      // Kabul: kapı açılır, kahraman yürüyüp içeri girer.
      tus.sag = final.karar === 'kabul' && final.t > 0.9 && !gizli;
      if (tus.sag && o.x + o.w / 2 >= kapiOrta()) { gizli = true; final.t = 9; }
      if (gizli ? final.t > 9.5 : final.t > (final.karar === 'kabul' ? 8 : 1.4)) {
        const f = final.bitince; durdur(); if (f) { final.bitince = null; f(); }
        return;
      }
    }
    ziplaIstek = Math.max(0, ziplaIstek - dt);
    o.sarsinti = Math.max(0, o.sarsinti - dt);
    if (o.sarsinti < 0.7) {
      o.vx = ((tus.sag ? 1 : 0) - (tus.sol ? 1 : 0)) * HIZ;
      if (o.vx) o.yon = Math.sign(o.vx);
    }
    if (ziplaIstek && o.yerde) { o.vy = -ZIPLAMA; o.yerde = false; ziplaIstek = 0; olay.ses('zipla'); }
    if (!tus.zipla && o.vy < -340 && !o.sarsinti) o.vy = -340; // kısa basış, kısa zıplama
    o.vy = Math.min(o.vy + YERCEKIMI * dt, 1100);

    o.x = Math.max(0, Math.min((B.kale && !final ? kapiOrta() - KAPI_W / 2 : B.son) - o.w, o.x + o.vx * dt));
    for (const k of katilar) if (carpar(o, k)) o.x = o.vx > 0 ? k.x - o.w : k.x + k.w;
    const altOnce = o.y + o.h;
    o.y += o.vy * dt;
    o.yerde = false; o.boruda = false;
    let vurulan = null;
    for (const k of katilar) if (carpar(o, k)) {
      if (o.vy > 0) { o.y = k.y - o.h; o.vy = 0; o.yerde = true; o.boruda = k === B.boru; }
      else { o.y = k.y + k.h; o.vy = 60; if (k.id) vurulan = k; }
    }
    const orta = o.x + o.w / 2;
    const cukurda = B.cukurlar.some(([a, b]) => orta > a && orta < b);
    if (!cukurda && o.vy >= 0 && o.y + o.h >= ZEMIN && altOnce <= ZEMIN + 14) { o.y = ZEMIN - o.h; o.vy = 0; o.yerde = true; }
    if (o.y > Y + 80) {
      const [a] = B.cukurlar.filter(([a]) => a < orta + 60).at(-1);
      Object.assign(o, { x: a - 130, y: 300, vx: 0, vy: 0, sarsinti: 0.7 });
      olay.ses('dus');
    }

    coinler = coinler.filter((m) => {
      if (!carpar(o, { x: m.x, y: m.y, w: 20, h: 28 })) return true;
      olay.coin(1); return false;
    });
    for (const b of bocekler) {
      if (b.ezik) { b.ezik -= dt; continue; }
      b.x += b.vx * dt;
      if (b.x < b.sol || b.x > b.sag) { b.x = Math.max(b.sol, Math.min(b.sag, b.x)); b.vx *= -1; }
      if (!carpar(o, b)) continue;
      if (o.vy > 0 && altOnce < b.y + 22) { b.ezik = 0.35; o.vy = -480; sac(b.x + 22, b.y + 20, '#B05CFF', 8); olay.coin(2); }
      else if (!o.sarsinti) { const y = orta < b.x + 22 ? -1 : 1; Object.assign(o, { vx: y * 260, vy: -380, sarsinti: 1.1, yerde: false }); olay.ses('dus'); }
    }
    bocekler = bocekler.filter((b) => b.ezik >= 0);

    if (vurulan) {
      vurulan.vurus = 0.18;
      sac(vurulan.x + 28, vurulan.y, '#FFC83D', 6);
      olay.ses('blok'); durdur(); olay.durak(vurulan.id);
    } else if (o.boruda && tus.asagi) { olay.ses('boru'); durdur(); olay.durak('takim'); }
    else if (orta > B.bayrak) { durdur(); olay.bayrak(); }
    olay.boruda(o.boruda);
  }

  function sac(x, y, renk, n) {
    if (sakin.matches) return;
    for (let i = 0; i < n; i++) parcalar.push({ x, y, vx: (Math.random() - 0.5) * 420, vy: -Math.random() * 420, t: 0.7, renk });
  }

  // Kenarları cihaz pikseline yuvarlar; komşu dikdörtgenler arasında çizgi kalmaz.
  function r(x, y, w, h, renk) {
    const a = Math.round(x * olcek), b = Math.round(y * olcek);
    c.fillStyle = renk;
    c.fillRect(a, b, Math.round((x + w) * olcek) - a, Math.round((y + h) * olcek) - b);
  }
  function yazi(t, x, y, boy, renk) {
    c.font = `${boy * olcek}px "Press Start 2P", monospace`;
    c.textAlign = 'center'; c.fillStyle = renk; c.fillText(t, x * olcek, y * olcek);
  }
  const resim = (parca, x, y, boy, ters) => {
    const p = boy / 16;
    for (const [a, b, w, h, renk] of parca) r(x + (ters ? 16 - a - w : a) * p, y + b * p, w * p, h * p, renk);
  };
  const tepe = (x, w, h) => {
    c.fillStyle = '#3B3685'; c.beginPath();
    c.ellipse((x + w / 2) * olcek, ZEMIN * olcek, (w / 2) * olcek, h * olcek, 0, Math.PI, 0); c.fill();
  };

  function kaleCiz() {
    const x = B.kale - kam, karar = final?.karar, orta = x + KALE_W / 2;
    const ac = karar === 'kabul' ? Math.min(1, final.t / 0.8) : 0;
    const isik = !final ? '#1B1840' : karar === 'kabul' ? '#3DDC84' : karar === 'ret' ? '#1B1840' : '#FFC83D';
    const tas = '#8A84E0', koyu = '#5752B4';
    // kuleler ve gövde
    for (const [a, w, y] of [[0, 96, 270], [KALE_W - 96, 96, 270], [96, KALE_W - 192, 350]]) {
      r(x + a, y, w, ZEMIN - y, tas);
      for (let i = 0; i < w; i += 32) r(x + a + i, y - 20, 18, 20, tas);
      r(x + a, y + 14, w, 8, koyu);
    }
    r(x + 88, 350, 8, 250, koyu); r(x + KALE_W - 96, 350, 8, 250, koyu);
    for (const [a, y] of [[30, 330], [KALE_W - 66, 330]]) { r(x + a - 4, y - 4, 44, 60, koyu); r(x + a, y, 36, 52, isik); }
    // kapı: açıldıkça yukarı kalkar
    const kx = orta - KAPI_W / 2, ky = ZEMIN - 130;
    r(kx - 10, ky - 10, KAPI_W + 20, 140, koyu); r(kx, ky, KAPI_W, 130, ac ? '#FFF3D6' : '#1B1840');
    const h = 130 * (1 - ac);
    if (h > 1) {
      r(kx, ky, KAPI_W, h, '#7A4A30');
      for (let i = 0; i < KAPI_W; i += 26) r(kx + i, ky, 4, h, '#3E1F10');
      if (h > 70) r(kx + KAPI_W - 24, ky + h - 62, 10, 10, '#FFC83D');
    }
    // sancak
    r(orta - 3, 200, 6, 130, '#F4F1FF');
    r(orta + 3, 270 - 66 * ac, 60, 38, karar === 'kabul' ? '#3DDC84' : '#FF5DA2');
  }

  function ciz() {
    r(0, 0, W, Y, '#2E2A6B');
    for (let i = 0; i < 60; i++) {
      const x = i * 47 + rastgele(i) * 40 - kam * 0.08;
      if (x > -4 && x < W) r(x, 20 + rastgele(i + 99) * 380, 4, 4, i % 4 ? '#8A84E0' : '#F4F1FF');
    }
    for (let i = 0; i < 9; i++) {
      const x = i * 430 + rastgele(i + 7) * 160 - kam * 0.25, y = 150 + rastgele(i + 31) * 110;
      r(x, y + 24, 160, 32, '#4B47A0'); r(x + 34, y, 80, 24, '#4B47A0');
    }
    for (let i = 0; i < 10; i++) tepe(i * 400 + rastgele(i + 3) * 150 - kam * 0.5, 260 + rastgele(i) * 160, 90 + rastgele(i + 5) * 80);

    // zemin
    let bas = 0;
    for (const [a, b] of [...B.cukurlar, [B.son, B.son]]) {
      const x0 = Math.max(bas - kam, 0), x1 = Math.min(a - kam, W);
      if (x1 > x0) {
        r(x0, ZEMIN, x1 - x0, Y - ZEMIN, '#C8642E');
        for (let sira = 0; sira < 4; sira++) {
          const y = ZEMIN + 12 + sira * 36;
          r(x0, y + 32, x1 - x0, 4, '#8C3B1E');
          for (let x = bas - (bas % 48) + (sira % 2 ? 24 : 0); x < a; x += 48)
            if (x >= bas && x - kam < x1 && x - kam >= x0) r(x - kam, y, 4, 32, '#8C3B1E');
        }
        r(x0, ZEMIN, x1 - x0, 12, '#3DDC84');
      }
      bas = b;
    }

    if (!gizli) for (const m of coinler) {
      const x = m.x - kam, y = m.y + (sakin.matches ? 0 : Math.sin(an * 4 + m.x) * 3);
      if (x < -30 || x > W) continue;
      r(x + 3, y, 14, 28, '#8C3B1E'); r(x, y + 4, 20, 20, '#8C3B1E'); r(x + 3, y + 4, 14, 20, '#FFC83D'); r(x + 6, y + 8, 4, 12, '#FFF3D6');
    }

    if (!baslikta) for (const b of bloklar) {
      const x = b.x - kam, y = b.y - Math.sin((b.vurus / 0.18) * Math.PI) * 12, ok = tamam.has(b.id);
      if (x < -200 || x > W + 200) continue;
      r(x, y, 56, 56, ok ? '#3E1F10' : '#8C3B1E');
      r(x + 4, y + 4, 48, 48, ok ? '#7A4A30' : '#E0A020');
      if (!ok) r(x + 4, y + 4, 43, 43, '#FFC83D');
      yazi(ok ? 'OK' : '?', x + (ok ? 29 : 28), y + (ok ? 34 : 38), ok ? 12 : 22, ok ? '#FFC83D' : '#8C3B1E');
      yazi(etiket[b.id] ?? 'SONUÇ', x + 28, BLOK_Y - 18, 11, ok ? '#3DDC84' : '#C9C5F2');
    }

    if (B.boru) {
    const bx = B.boru.x - kam;
    r(bx + 8, 528, 96, 72, '#12573A'); r(bx + 12, 528, 88, 72, '#2FB86C'); r(bx + 20, 532, 12, 68, '#6BF0A6');
    r(bx, 496, 112, 36, '#12573A'); r(bx + 4, 500, 104, 28, '#3DDC84'); r(bx + 14, 500, 12, 28, '#A5F8C9');
    if (o.boruda && calisiyor) yazi('↓ İLE GİR', bx + 56, 352, 11, '#FFC83D');
    else yazi(etiket.takim, bx + 56, 478, 11, tamam.has('takim') ? '#3DDC84' : '#C9C5F2');

    const f = B.bayrak + 30 - kam, fy = kutlama ? 310 : 540;
    r(f - 5, 284, 16, 16, '#FFC83D'); r(f, 298, 6, 302, '#F4F1FF');
    r(f + 6, fy, 64, 40, '#FF5DA2'); yazi('1-1', f + 39, fy + 26, 11, '#1B1840');
    yazi('KAYDI TAMAMLA', f + 3, 262, 11, '#FFC83D');
    }
    if (B.kale) kaleCiz();

    for (const b of bocekler) {
      if (b.ezik) { r(b.x - kam, ZEMIN - 10, 44, 10, '#B05CFF'); continue; }
      const adimi = Math.floor(an * 6) % 2 * 4;
      resim(BOCEK, b.x - kam, b.y, 48, b.vx > 0);
      r(b.x + 8 - kam, ZEMIN - 11, 8, 11 - adimi, '#1B1840'); r(b.x + 28 - kam, ZEMIN - 11, 8, 7 + adimi, '#1B1840');
    }

    // kahraman
    if (!gizli && !(o.sarsinti && Math.floor(an * 14) % 2)) {
      const x = o.x - 10 - kam, y = o.y - 4, ters = o.yon < 0;
      resim(KAHRAMAN, x, y, 64, ters);
      const yuru = o.yerde && o.vx ? Math.floor(an * 10) % 2 : 0, hava = !o.yerde;
      r(x + 16, y + 56, 12, hava ? 4 : yuru ? 4 : 8, '#F4F1FF'); r(x + 36, y + 56, 12, yuru || !o.vx || hava ? 8 : 4, '#F4F1FF');
    }
    for (const p of parcalar) r(p.x - kam, p.y, 8, 8, p.renk);
  }

  function dongu(z) {
    if (uyku) { onceki = z; requestAnimationFrame(dongu); return; }
    const dt = Math.min((z - onceki) / 1000, 0.1); onceki = z; artik += dt;
    while (artik >= ADIM) {
      adim(ADIM); artik -= ADIM;
      if (kutlama && (kutlama -= ADIM) > 0.2 && Math.random() < 0.3)
        sac(kam + Math.random() * W, 200, ['#FFC83D', '#FF5DA2', '#3DDC84'][Math.floor(Math.random() * 3)], 5);
    }
    const hedef = kamHedef();
    kam += sakin.matches ? hedef - kam : (hedef - kam) * (1 - Math.exp(-dt * 9));
    if (Math.abs(hedef - kam) < 0.3) kam = hedef;
    ciz();
    requestAnimationFrame(dongu);
  }

  function durdur() { calisiyor = false; birak(); }
  yukle('kayit');
  addEventListener('resize', boyutla);
  addEventListener('blur', birak);
  boyutla();
  document.fonts.load('12px "Press Start 2P"').finally(() => requestAnimationFrame((z) => { onceki = z; dongu(z); }));

  return {
    yukle, durdur,
    gizle(v) { gizli = v; },
    // Harita açıkken sahne çizilmez.
    uyu(v) { uyku = v; },
    // Kararı sahnede oynatır, bitince haber verir.
    finaliOynat(karar, bitince) { birak(); final = { karar, t: 0, bitince }; calisiyor = true; if (karar === 'kabul') kutlama = 5; },
    // Başlık ekranında bloklar düğmelerin arkasında kalmasın diye çizilmez.
    baslikta(v) { baslikta = v; },
    surdur() { calisiyor = true; },
    // Bayraktan ayrılınca kahraman geri çekilir, yoksa pencere hemen yeniden açılır.
    geriCek() { if (B.bayrak && o.x + o.w / 2 > B.bayrak - 40) o.x = B.bayrak - 120; },
    bas(k, acik) {
      if (!calisiyor || final) return;
      if (k === 'zipla' && acik && !tus.zipla) ziplaIstek = 0.12;
      tus[k] = acik;
    },
    tamamla(s) { tamam = s; },
    kutla() { kutlama = 4; },
    // Durağın üst kenarının ekrandaki yeri (CSS pikseli)
    blokUstu: () => (BLOK_Y - 36) * olcek / dpr,
    calisiyorMu: () => calisiyor,
    konum: () => ({ x: o.x, y: o.y, yerde: o.yerde }),
  };
}
