import { ALANLAR, DURAKLAR, dogrula } from './fields.js';
import { el, iste } from './arac.js';
import { oyunKur } from './game.js';
import { haritaKur } from './harita.js';

const $ = (id) => document.getElementById(id);
const pencere = $('pencere'), form = $('p-form');
const ZORUNLU = Object.keys(ALANLAR).filter((a) => !ALANLAR[a].istege);
const TASLAK = 'playbaun-taslak';

// ---- durum ----
let cevap = {}, gecilen = new Set(), coin = 0, kod = null, jam = { acik: true, sonBasvuru: null }, saatFarki = 0;
let kapaninca = null;
try {
  const t = JSON.parse(sessionStorage.getItem(TASLAK));
  if (t) { cevap = t.cevap; gecilen = new Set(t.gecilen); }
} catch { /* taslak yoksa boş başla */ }
const sakla = () => {
  if (kod) return; // kayıtlı başvuru tarayıcıda tutulmaz
  try { sessionStorage.setItem(TASLAK, JSON.stringify({ cevap, gecilen: [...gecilen] })); } catch { /* önemli değil */ }
};
const taslagiSil = () => { try { sessionStorage.removeItem(TASLAK); } catch { /* önemli değil */ } };

// ---- ses ----
let sesAcik = false, ac = null;
const NOTALAR = {
  zipla: [[300, 620, 0.13]], blok: [[180, 120, 0.09]], coin: [[990, 990, 0.06], [1320, 1320, 0.16]],
  dus: [[320, 90, 0.3]], boru: [[260, 110, 0.35]], bitti: [[523, 523, 0.12], [659, 659, 0.12], [784, 784, 0.12], [1046, 1046, 0.35]],
};
function ses(ad) {
  if (!sesAcik) return;
  ac ??= new AudioContext();
  let t = ac.currentTime;
  for (const [f0, f1, s] of NOTALAR[ad]) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f1, t + s);
    g.gain.setValueAtTime(0.05, t); g.gain.linearRampToValueAtTime(0, t + s);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + s); t += s;
  }
}

// ---- küçük yardımcılar ----
let bildirimSaati;
function bildir(metin) {
  $('bildirim').textContent = metin; $('bildirim').classList.add('acik');
  clearTimeout(bildirimSaati); bildirimSaati = setTimeout(() => $('bildirim').classList.remove('acik'), 3200);
}
const goster = (ad) => (ad === 'gno' ? cevap.gno?.replace('.', ',') : cevap[ad]) ?? '';

// ---- form alanları ----
function alanCiz(ad) {
  const a = ALANLAR[ad], deger = goster(ad);
  const hata = el('span', { class: 'hata', id: `hata-${ad}`, 'data-hata': ad });
  const etiket = a.etiket + (a.istege ? ' (isteğe bağlı)' : '');
  if (a.tip === 'radio') {
    return el('fieldset', { class: 'alan', 'aria-describedby': `hata-${ad}` }, el('legend', {}, etiket),
      el('div', { class: 'roller' }, ...a.secenekler.map((s) =>
        el('label', {}, el('input', { type: 'radio', name: ad, value: s, checked: s === deger }), s))), hata);
  }
  const ortak = { id: `a-${ad}`, name: ad, 'aria-describedby': `hata-${ad}`, autocomplete: a.autocomplete };
  const giris = a.tip === 'select'
    ? el('select', ortak, el('option', { value: '' }, 'Seç'), ...a.secenekler.map((s) => el('option', { value: s, selected: s === deger }, s)))
    : el('input', { ...ortak, type: a.tip, inputmode: a.inputmode, placeholder: a.ornek, value: deger,
      ...(ad === 'takim' && { autocapitalize: 'characters', maxlength: 8 }) });
  return el('div', { class: 'alan' }, el('label', { for: `a-${ad}` }, etiket), giris, hata);
}
function hatalariGoster(hatalar) {
  for (const h of form.querySelectorAll('[data-hata]')) {
    const m = hatalar[h.dataset.hata] ?? '';
    h.textContent = m;
    const g = form.elements[h.dataset.hata];
    if (g?.setAttribute) m ? g.setAttribute('aria-invalid', 'true') : g.removeAttribute('aria-invalid');
  }
  const ilk = Object.keys(hatalar)[0];
  if (ilk) { const g = form.elements[ilk]; (g?.focus ? g : g?.[0])?.focus(); }
}
const oku = (adlar) => dogrula(Object.fromEntries(new FormData(form)), adlar);
const onayKutusu = () => el('div', { class: 'alan' },
  el('label', { class: 'onay' }, el('input', { type: 'checkbox', name: 'onay' }),
    'Bilgilerimin Game Jam başvurumu değerlendirmek için kullanılmasını kabul ediyorum.'),
  el('span', { class: 'hata', 'data-hata': 'onay' }));

// ---- pencere ----
function pencereAc({ baslik, icerik, gonder, kapanis, yer = 'orta' }) {
  form.replaceChildren(
    el('div', { class: 'p-ust' }, el('h2', { id: 'p-baslik', tabindex: '-1' }, baslik),
      el('button', { type: 'button', class: 'kapat', 'aria-label': 'Kapat', onclick: () => pencere.close() }, '×')),
    ...icerik);
  form.onsubmit = (e) => { e.preventDefault(); gonder?.(); };
  kapaninca = kapanis ?? null;
  if (!pencere.open) pencere.showModal();
  const h = pencere.offsetHeight, bosluk = innerHeight - h;
  pencere.style.top = `${Math.max(12, yer === 'blok' ? Math.min(oyun.blokUstu() - h - 16, bosluk - 12) : bosluk / 2)}px`;
  pencere.scrollTop = 0;
  (form.querySelector('.alan input:not([type=checkbox]), .alan select') ?? $('p-baslik')).focus({ preventScroll: true });
}
pencere.addEventListener('close', () => { const f = kapaninca; kapaninca = null; f?.(); });
const altSatir = (not, ...dugme) => el('div', { class: 'pencere-alt' }, not ? el('p', {}, not) : null, ...dugme);
const ana = (metin) => el('button', { class: 'px ana', type: 'submit' }, metin);

function oyunaDon() {
  if (document.body.dataset.ekran === 'oyun') { oyun.geriCek(); oyun.surdur(); }
}

function durakAc(id, sonra = oyunaDon) {
  const d = DURAKLAR.find((x) => x.id === id);
  oyun.durdur();
  pencereAc({
    baslik: d.soru, yer: 'blok', kapanis: sonra,
    icerik: [el('div', { class: `alanlar${id === 'okul' ? ' iki' : ''}` }, ...d.alanlar.map(alanCiz)), altSatir(d.not, ana('TAMAM'))],
    gonder() {
      const { veri, hatalar, gecerli } = oku(d.alanlar);
      if (!gecerli) return hatalariGoster(hatalar);
      const ilkKez = !gecilen.has(id);
      Object.assign(cevap, veri); gecilen.add(id); sakla();
      if (ilkKez) coinEkle(5);
      yenile(); pencere.close();
    },
  });
}

function ozetAc() {
  oyun.durdur();
  const eksik = ZORUNLU.filter((a) => dogrula(cevap, [a]).hatalar[a]);
  const satir = (ad) => {
    const d = DURAKLAR.find((x) => x.alanlar.includes(ad));
    return el('div', {}, el('dt', {}, ALANLAR[ad].etiket),
      el('dd', { class: eksik.includes(ad) ? 'eksik' : undefined }, goster(ad) || (eksik.includes(ad) ? 'Eksik' : 'Boş')),
      jam.acik ? el('button', { type: 'button', 'aria-label': `${ALANLAR[ad].etiket}: ${eksik.includes(ad) ? 'doldur' : 'değiştir'}`,
        onclick: () => durakAc(d.id, ozetAc) }, eksik.includes(ad) ? 'Doldur' : 'Değiştir') : null);
  };
  const baslik = !jam.acik ? 'Kaydın' : eksik.length ? 'Birkaç bilgi eksik' : kod ? 'Kaydını güncelle' : 'Bilgilerini kontrol et';
  const tamamlanabilir = jam.acik && !eksik.length;
  pencereAc({
    baslik, kapanis: oyunaDon,
    icerik: [
      jam.acik ? null : el('p', {}, 'Başvurular kapandı, değerlendirme sürüyor. Sonuçlar açıklanınca kararını yine bu kodla göreceksin.'),
      el('dl', { class: 'ozet' }, ...Object.keys(ALANLAR).map(satir)),
      tamamlanabilir ? onayKutusu() : null,
      el('p', { class: 'hata', role: 'alert', id: 'genel-hata' }),
      tamamlanabilir ? altSatir(null, ana(kod ? 'KAYDI GÜNCELLE' : 'KAYDI GÖNDER')) : null,
    ].filter(Boolean),
    gonder: () => tamamlanabilir && gonder(cevap),
  });
}

async function gonder(veri) {
  if (!form.elements.onay.checked) return hatalariGoster({ onay: 'Başvurmak için bilgilerinin kullanılmasını onayla.' });
  const dugme = form.querySelector('.ana'); dugme.disabled = true;
  hatalariGoster({}); $('genel-hata').textContent = '';
  const { tamam, veri: c } = kod
    ? await iste('PUT', '/api/basvurular/benim', { ...veri, onay: true }, kod)
    : await iste('POST', '/api/basvurular', { ...veri, onay: true });
  dugme.disabled = false;
  if (!tamam) {
    if (c.hatalar) hatalariGoster(c.hatalar);
    $('genel-hata').textContent = c.mesaj;
    return;
  }
  const yeni = !kod;
  taslagiSil(); ses('bitti'); oyun.kutla();
  bittiAc(yeni ? c.kod : kod, yeni);
}

function bittiAc(kayitKodu, yeni) {
  pencereAc({
    baslik: yeni ? 'Bölüm geçildi, kaydın alındı' : 'Kaydın güncellendi',
    kapanis: basaDon,
    icerik: [
      el('p', {}, 'Bilgilerini değiştirmek için bu kod gerekiyor. Kaybolursa yeniden gösterilemez, bir yere not et.'),
      el('div', { class: 'kod px', id: 'kod' }, kayitKodu),
      altSatir(null,
        el('button', { type: 'button', class: 'px kopya', async onclick() {
          try { await navigator.clipboard.writeText(kayitKodu); this.textContent = 'KOPYALANDI'; }
          catch { getSelection().selectAllChildren($('kod')); this.textContent = 'KOD SEÇİLDİ'; }
        } }, 'KODU KOPYALA'), ana('BİTİR')),
    ],
    gonder: () => pencere.close(),
  });
}

function formAc() {
  oyun.durdur();
  pencereAc({
    baslik: 'Kayıt formu', kapanis: oyunaDon,
    icerik: [el('div', { class: 'alanlar' }, ...Object.keys(ALANLAR).map(alanCiz)), onayKutusu(),
      el('p', { class: 'hata', role: 'alert', id: 'genel-hata' }), altSatir(null, ana(kod ? 'KAYDI GÜNCELLE' : 'KAYDI GÖNDER'))],
    gonder() {
      const { veri, hatalar, gecerli } = oku();
      if (!gecerli) return hatalariGoster(hatalar);
      cevap = veri; gecilen = new Set(DURAKLAR.map((d) => d.id)); sakla(); yenile();
      gonder(veri);
    },
  });
  // Yazılanlar pencere kapansa da kaybolmasın
  form.oninput = () => { if (form.elements.ad && form.elements.takim) { cevap = oku().veri; sakla(); } };
}

async function koduAc(girilen) {
  const { tamam, veri } = await iste('GET', '/api/basvurular/benim', null, girilen);
  if (!tamam) return veri.mesaj;
  kod = girilen.toUpperCase(); jam.acik = veri.acik; cevap = veri.kayit;
  gecilen = new Set(DURAKLAR.map((d) => d.id));
  if (veri.sonuc) { jam.aciklandi = true; if (pencere.open) pencere.close(); sonucOyunu(veri); return ''; }
  if (veri.acik) oyunaBasla();
  yenile(); ozetAc();
  return '';
}
function duzenleAc() {
  pencereAc({
    baslik: jam.aciklandi ? 'Sonucunu öğren' : 'Kaydını aç',
    icerik: [
      el('div', { class: 'alan' }, el('label', { for: 'a-kod' }, 'Kayıt kodu'),
        el('input', { id: 'a-kod', name: 'kod', placeholder: 'ABCD-EFGH-JKLM', autocomplete: 'off', autocapitalize: 'characters', maxlength: 20, 'aria-describedby': 'genel-hata' }),
        el('span', { class: 'hata', id: 'genel-hata', role: 'alert' })),
      altSatir('Kod, kaydını tamamladığında gösterildi.', ana(jam.aciklandi ? 'SONUCA GİT' : 'KAYDI AÇ')),
    ],
    async gonder() {
      const girilen = form.elements.kod.value.trim();
      if (!girilen) { $('genel-hata').textContent = 'Kayıt kodunu yaz.'; return; }
      const dugme = form.querySelector('.ana'); dugme.disabled = true;
      const hata = await koduAc(girilen);
      dugme.disabled = false;
      if (hata) $('genel-hata').textContent = hata;
    },
  });
}

// ---- sonuç bölümü ----
let sonuc = null; // { karar, teyit }
function sonucOyunu(v) {
  sonuc = { karar: v.sonuc, teyit: v.teyit };
  ekran('sonuc');
  document.activeElement?.blur?.();
  coin = 0; oyun.yukle('sonuc'); oyun.tamamla(new Set()); oyun.baslikta(false); yenile(); oyun.surdur();
  bildir('BLOĞA ALTTAN ZIPLA, SONUCUNU ÖĞREN');
}
function sonucuOynat() {
  oyun.tamamla(new Set(['sonuc']));
  ses(sonuc.karar === 'kabul' ? 'bitti' : 'boru');
  oyun.finaliOynat(sonuc.karar, sonucAc);
}
function sonucAc() {
  oyun.durdur();
  const { karar, teyit } = sonuc;
  const [baslik, metin] = {
    kabul: ['Kabul edildin', 'PLAYBAÜN Game Jam\'de yerin hazır. Katılıp katılmayacağını bildir, yer planı buna göre yapılacak.'],
    yedek: ['Yedek listedesin', 'Şu an yerler dolu. Yer açılırsa kararın burada değişir; aynı kodla yeniden bakabilirsin.'],
    ret: ['Bu yıl olmadı', 'Başvurun bu yıl kabul edilmedi. Zaman ayırdığın için teşekkürler, gelecek yıl yeniden başvurabilirsin.'],
  }[karar] ?? ['Kararın henüz verilmedi', 'Başvurun hâlâ değerlendiriliyor. Aynı kodla daha sonra yeniden bak.'];
  const bildirTeyit = async (geliyor) => {
    for (const b of form.querySelectorAll('.pencere-alt button')) b.disabled = true;
    const { tamam, veri } = await iste('PUT', '/api/basvurular/benim/teyit', { geliyor }, kod);
    if (tamam) { sonuc.teyit = veri.teyit; return sonucAc(); }
    for (const b of form.querySelectorAll('.pencere-alt button')) b.disabled = false;
    $('genel-hata').textContent = veri.mesaj;
  };
  const cevapVerildi = karar === 'kabul' && teyit;
  pencereAc({
    baslik, kapanis: basaDon,
    icerik: [
      el('p', { class: `karar ${karar}` }, cevapVerildi
        ? teyit === 'geliyor' ? 'Geleceğini bildirdin. Görüşmek üzere!' : 'Gelemeyeceğini bildirdin. Fikrin değişirse buradan güncelle.'
        : metin),
      el('p', { class: 'hata', role: 'alert', id: 'genel-hata' }),
      karar === 'kabul'
        ? altSatir(null,
          teyit !== 'gelmiyor' ? el('button', { type: 'button', class: 'px', onclick: () => bildirTeyit(false) }, 'GELEMİYORUM') : null,
          teyit !== 'geliyor' ? el('button', { type: 'button', class: 'px ana', onclick: () => bildirTeyit(true) }, 'GELİYORUM') : null,
          cevapVerildi ? el('button', { type: 'button', class: 'px', onclick: () => pencere.close() }, 'KAPAT') : null)
        : altSatir(null, ana('TAMAM')),
    ],
    gonder: () => karar !== 'kabul' && pencere.close(),
  });
}

// ---- geçmiş yıllar ----
const RENKLER = ['#FFC83D', '#C9C5F2', '#FF9B5C'];
function robot(renk) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true');
  for (const [d, f] of [['M7 0h2v2H7zM4 10h8v4H4z', renk], ['M7 2h2v1H7zM3 3h10v7H3zM1 7h2v2H1zM12 10h3v2h-3zM4 14h3v2H4zM9 14h3v2H9z', '#F4F1FF'],
    ['M4 4h8v5H4z', '#1B1840'], ['M5 5h2v2H5zM9 5h2v2H9zM6 8h4v1H6z', '#3DDC84']]) {
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', f); s.append(p);
  }
  return s;
}
const oyunAdi = (d) => d.baglanti ? el('a', { href: d.baglanti, target: '_blank', rel: 'noopener noreferrer' }, d.oyun) : d.oyun;
async function panoAc(baslik, yol, bos, ciz) {
  ekran('pano'); oyun.gizle(true);
  const kutu = $('pano-icerik');
  $('pano-baslik').textContent = baslik; $('pano-baslik').focus();
  kutu.replaceChildren(el('p', { class: 'bilgi' }, 'Yükleniyor'));
  const { tamam, veri } = await iste('GET', yol);
  if (!tamam) return kutu.replaceChildren(el('p', { class: 'bilgi', role: 'alert' }, veri.mesaj));
  if (!veri.length) return kutu.replaceChildren(el('p', { class: 'bilgi' }, bos));
  ciz(kutu, veri);
}
const secici = (liste, secili, etiket, sec) => el('div', { class: 'yillar', role: 'group', 'aria-label': etiket }, ...liste.map((v) => el('button', {
  type: 'button', class: 'px', 'aria-pressed': String(v === secili),
  onclick: () => { sec(v); $('pano-icerik').querySelector('[aria-pressed=true]').focus(); },
}, typeof v === 'object' ? (liste.filter((z) => z.yil === v.yil).length > 1 ? `${v.yil} ${v.ad}` : String(v.yil)) : String(v))));

const arsivAc = () => panoAc('GEÇMİŞ YILLAR', '/api/arsiv', 'Henüz yarışma eklenmedi. Geçmiş yılların kazananları burada kürsüye çıkacak.', (kutu, veri) => {
  const sec = (y) => kutu.replaceChildren(
    secici(veri, y, 'Yarışma seç', sec),
    el('div', { class: 'yarisma' }, el('h3', {}, y.ad), y.tema ? el('p', {}, `Tema: ${y.tema}`) : null),
    y.dereceler.length > 3 ? el('ol', { class: 'digerleri', start: 4 }, ...y.dereceler.slice(3).map((d) => el('li', {}, el('b', {}, oyunAdi(d)), ` ${d.takim}`))) : null ?? '',
    el('ol', { class: 'kursu' }, ...y.dereceler.slice(0, 3).map((d, i) => el('li', { class: `k${i + 1}` },
      el('b', {}, oyunAdi(d)), el('span', {}, d.takim), robot(RENKLER[i]), el('i', { class: 'px', 'aria-hidden': 'true' }, String(i + 1))))));
  sec(veri[0]);
});

// ---- dersler ----
const youtubeNo = (adres) => {
  try {
    const u = new URL(adres), ev = u.hostname.replace(/^(www|m)\./, '');
    const no = ev === 'youtu.be' ? u.pathname.slice(1) : ev === 'youtube.com' ? u.searchParams.get('v') ?? u.pathname.match(/^\/(?:live|embed|shorts)\/([^/]+)/)?.[1] : null;
    return /^[\w-]{11}$/.test(no ?? '') ? no : null;
  } catch { return null; }
};
const derslerAc = () => panoAc('DERSLER', '/api/dersler', 'Henüz ders eklenmedi. Jam öncesi dersler burada sırayla açılacak.', (kutu, veri) => {
  kutu.replaceChildren(el('ol', { class: 'dersler' }, ...veri.map((d, i) => {
    const no = youtubeNo(d.baglanti), tarih = d.tarih && new Date(d.tarih), gelecek = tarih > Date.now();
    const satir = el('li', {}, el('span', { class: 'px', 'aria-hidden': 'true' }, `2-${i + 1}`),
      el('div', {}, el('h3', {}, d.baslik), d.aciklama ? el('p', {}, d.aciklama) : null,
        tarih ? el('p', { class: 'tarih' }, `${gelecek ? 'Canlı: ' : 'Tarih: '}${tarih.toLocaleString('tr', { dateStyle: 'long', timeStyle: 'short' })}`) : null),
      no && !gelecek
        ? el('button', { type: 'button', class: 'px', onclick() {
          this.replaceWith(el('a', { class: 'px', href: d.baglanti, target: '_blank', rel: 'noopener noreferrer' }, "YOUTUBE'DA AÇ"));
          satir.append(el('iframe', { src: `https://www.youtube-nocookie.com/embed/${no}?autoplay=1`, title: d.baslik,
            allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', referrerpolicy: 'strict-origin-when-cross-origin' }));
        } }, 'DERSİ İZLE')
        : el('a', { class: 'px', href: d.baglanti, target: '_blank', rel: 'noopener noreferrer' }, gelecek ? 'YAYIN BAĞLANTISI' : 'DERSİ AÇ'));
    return satir;
  })));
});

// ---- fotoğraflar ----
const fotograflarAc = () => panoAc('FOTOĞRAFLAR', '/api/fotograflar', 'Henüz fotoğraf eklenmedi. Etkinlik ve ödül fotoğrafları burada sergilenecek.', (kutu, veri) => {
  const yillar = [...new Set(veri.map((f) => f.yil))];
  const sec = (yil) => {
    const l = veri.filter((f) => f.yil === yil);
    kutu.replaceChildren(secici(yillar, yil, 'Yıl seç', sec), el('ul', { class: 'fotolar' }, ...l.map((f, i) => {
      const li = el('li', {}, el('button', { type: 'button', onclick: () => fotoAc(l, i) },
        el('img', { src: `/fotograf/${f.id}`, alt: f.aciklama, width: f.en, height: f.boy, loading: 'lazy' })));
      li.style.flexGrow = f.en / f.boy; li.style.flexBasis = `${(f.en / f.boy) * 220}px`;
      return li;
    })));
  };
  sec(yillar[0]);
});
function fotoAc(l, i) {
  const f = l[i], d = $('foto');
  const git = (k) => { fotoAc(l, (i + k + l.length) % l.length); };
  d.replaceChildren(el('img', { src: `/fotograf/${f.id}`, alt: '', width: f.en, height: f.boy }), el('p', {}, f.aciklama),
    el('div', {}, ...(l.length > 1 ? [el('button', { class: 'px', type: 'button', onclick: () => git(-1) }, 'ÖNCEKİ'), el('button', { class: 'px', type: 'button', onclick: () => git(1) }, 'SONRAKİ')] : []),
      el('button', { class: 'px', type: 'button', onclick: () => d.close() }, 'KAPAT')));
  d.onkeydown = (e) => { if (l.length > 1 && e.key === 'ArrowLeft') git(-1); if (l.length > 1 && e.key === 'ArrowRight') git(1); };
  if (!d.open) d.showModal();
}

// ---- harita ----
function bilgiAc(baslik, metin, dugme, is) {
  pencereAc({ baslik, icerik: [el('p', {}, metin), altSatir(null, ana(dugme))], gonder: () => { pencere.close(); is(); } });
}
const harita = haritaKur($('harita'), $('binalar'), {
  kayit: { ad: 'KAYIT' }, okul: { ad: 'DERSLER' }, muze: { ad: 'GEÇMİŞ YILLAR' }, galeri: { ad: 'FOTOĞRAFLAR' },
  kale: { ad: 'SONUÇ', acik: () => jam.aciklandi },
}, (id) => ({
  kayit: () => jam.acik ? oyunaBasla()
    : bilgiAc('Başvurular kapandı', jam.aciklandi ? 'Sonuçlar açıklandı. Kayıt kodunla kaleye girip sonucunu öğrenebilirsin.' : 'Değerlendirme sürüyor. Kayıt kodunla başvurunu görebilirsin.', jam.aciklandi ? 'SONUCUMU GÖR' : 'KAYDIMI GÖR', duzenleAc),
  kale: () => jam.aciklandi ? duzenleAc()
    : bilgiAc('Kalenin kapısı kapalı', 'Sonuçlar henüz açıklanmadı. Açıklanınca kayıt kodunla buradan gireceksin. Bu arada kaydına bakabilirsin.', jam.acik ? 'KAYDIMI DÜZENLE' : 'KAYDIMI GÖR', duzenleAc),
  okul: derslerAc, muze: arsivAc, galeri: fotograflarAc,
})[id]());
function ekran(ad) {
  document.body.dataset.ekran = ad;
  harita.goster(ad === 'harita'); oyun.uyu(ad === 'harita');
}
function haritayaGit() { oyun.durdur(); oyun.gizle(false); ekran('harita'); }

// ---- ekranlar ----
function oyunaBasla() {
  ekran('oyun');
  document.activeElement?.blur?.();
  coin = 0; oyun.yukle('kayit'); oyun.baslikta(false); yenile(); oyun.surdur();
  if (!gecilen.size) bildir('SAĞA YÜRÜ, BLOKLARA ALTTAN ZIPLA');
}
function basaDon() {
  cevap = {}; gecilen = new Set(); kod = null; sonuc = null; coin = 0;
  oyun.durdur(); oyun.yukle('kayit'); oyun.baslikta(true); yenile(); ekran('harita');
}
function coinEkle(n) { coin += n; ses('coin'); $('h-coin').textContent = `×${coin}`; }
function yenile() {
  oyun.tamamla(gecilen);
  $('h-ad').textContent = cevap.ad?.split(' ')[0].toLocaleUpperCase('tr') || '1';
  $('h-coin').textContent = `×${coin}`;
  $('duraklar').replaceChildren(...DURAKLAR.map((d) => {
    const ok = gecilen.has(d.id);
    return el('button', { type: 'button', class: ok ? 'tamam' : undefined, title: d.kisa,
      'aria-label': `${d.soru} ${ok ? 'Tamamlandı' : 'Bekliyor'}`, onclick: () => durakAc(d.id) }, el('i'));
  }));
}

const oyun = oyunKur($('sahne'), DURAKLAR, {
  ses, coin: coinEkle,
  durak: (id) => setTimeout(() => (id === 'sonuc' ? sonucuOynat() : durakAc(id)), 180),
  bayrak: ozetAc,
  boruda: (v) => { $('asagi').hidden = !v; },
});
yenile();

// ---- girdiler ----
const TUSLAR = { ArrowLeft: 'sol', KeyA: 'sol', ArrowRight: 'sag', KeyD: 'sag', Space: 'zipla', ArrowUp: 'zipla', KeyW: 'zipla', ArrowDown: 'asagi', KeyS: 'asagi' };
addEventListener('keydown', (e) => {
  const k = TUSLAR[e.code];
  if (!k || pencere.open || !oyun.calisiyorMu() || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Space' && document.activeElement?.tagName === 'BUTTON' && document.activeElement.matches(':focus-visible')) return;
  e.preventDefault(); oyun.bas(k, true);
});
addEventListener('keyup', (e) => { const k = TUSLAR[e.code]; if (k) oyun.bas(k, false); });
for (const d of document.querySelectorAll('[data-tus]')) {
  const bas = (v) => { d.classList.toggle('basili', v); oyun.bas(d.dataset.tus, v); };
  d.addEventListener('pointerdown', (e) => { e.preventDefault(); d.setPointerCapture(e.pointerId); bas(true); });
  for (const o of ['pointerup', 'pointercancel', 'lostpointercapture']) d.addEventListener(o, () => bas(false));
  d.addEventListener('contextmenu', (e) => e.preventDefault());
}
$('basla').onclick = haritayaGit;
$('harita-don').onclick = $('pano-kapat').onclick = haritayaGit;
$('harita-kapat').onclick = () => { oyun.yukle('kayit'); oyun.baslikta(true); ekran('baslik'); };
$('form-ac').onclick = $('form-gec').onclick = formAc;
$('duzenle-ac').onclick = duzenleAc;
$('hemen').onclick = sonucAc;
addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.dataset.ekran === 'pano' && !$('foto').open) haritayaGit(); });
$('ses').onclick = (e) => {
  sesAcik = !sesAcik; e.currentTarget.setAttribute('aria-pressed', sesAcik);
  e.currentTarget.textContent = sesAcik ? 'SES AÇIK' : 'SES KAPALI'; e.currentTarget.blur(); ses('coin');
};

// ---- başvuru süresi ----
function sayac() {
  if (!jam.sonBasvuru) return;
  const s = Math.max(0, Math.floor((new Date(jam.sonBasvuru) - Date.now() - saatFarki) / 1000));
  if (s === 0 && jam.acik) { jam.acik = false; if (document.body.dataset.ekran === 'oyun') bildir('BAŞVURU SÜRESİ DOLDU'); }
  const iki = (n) => String(n).padStart(2, '0'), gun = Math.floor(s / 86400);
  $('h-kalan').textContent = `${gun ? `${gun} GÜN ` : ''}${iki(Math.floor(s / 3600) % 24)}:${iki(Math.floor(s / 60) % 60)}:${iki(s % 60)}`;
  acikligiYansit();
}
function acikligiYansit() {
  $('form-ac').hidden = !jam.acik;
  $('duzenle-ac').textContent = jam.aciklandi ? 'SONUCUMU GÖR' : jam.acik ? 'KAYDIMI DÜZENLE' : 'KAYDIMI GÖR';
  if (jam.aciklandi) $('tanitim').textContent = 'Sonuçlar açıklandı. Kayıt kodunla kaleye gir, kapısı sana açılacak mı gör.';
  else if (!jam.acik) $('tanitim').textContent = 'Game Jam başvuruları kapandı, değerlendirme sürüyor. Kayıt kodunla başvurunu görebilirsin.';
}
const ilk = await iste('GET', '/api/jam');
if (ilk.tamam) {
  jam = ilk.veri; saatFarki = new Date(jam.sunucuSaati) - Date.now();
  acikligiYansit(); sayac(); setInterval(sayac, 1000);
}
// E-postadaki bağlantı: /#kod=ABCD-EFGH-JKLM. Kod adres çubuğunda kalmaz.
const gelenKod = location.hash.match(/^#kod=([\w-]{12,20})$/)?.[1];
if (gelenKod) {
  history.replaceState(null, '', location.pathname);
  const hata = await koduAc(gelenKod);
  if (hata) bilgiAc('Bağlantı açılamadı', `${hata} Sana gönderilen son e-postadaki bağlantıyı dene.`, 'TAMAM', () => {});
}
if (location.hostname === 'localhost') window.__oyun = oyun; // tarayıcı testleri için
