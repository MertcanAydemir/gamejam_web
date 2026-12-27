import { SINIFLAR } from './fields.js';
import { el, iste } from './arac.js';

const $ = (id) => document.getElementById(id);
const KARARLAR = { bekliyor: 'Bekliyor', kabul: 'Kabul', yedek: 'Yedek', ret: 'Ret' };
const TEYIT = { geliyor: 'Geliyor', gelmiyor: 'Gelmiyor', '': 'Cevap yok' };
let veri = { basvurular: [], aciklandi: false }, suzgec = '', secili = null;

// ---- ortak ----
let saat;
function bildir(m) {
  $('bildirim').textContent = m; $('bildirim').classList.add('acik');
  clearTimeout(saat); saat = setTimeout(() => $('bildirim').classList.remove('acik'), 3000);
}
async function cagir(yontem, yol, govde) {
  const y = await iste(yontem, `/api/yonetim/${yol}`, govde);
  if (y.durum === 401) girisGoster();
  return y;
}
function sor(baslik, metin, dugme, is, ek) {
  const hata = el('p', { class: 'hata', role: 'alert' });
  const tamam = el('button', { class: 'ana', async onclick() {
    tamam.disabled = true;
    const h = await is();
    tamam.disabled = false;
    if (h) hata.textContent = h; else $('onay').close();
  } }, dugme);
  $('onay').replaceChildren(el('h2', {}, baslik), el('p', {}, metin), ek ?? '', hata,
    el('div', { class: 'satir' }, el('button', { onclick: () => $('onay').close() }, 'Vazgeç'), tamam));
  $('onay').showModal();
}

// ---- giriş ----
function girisGoster() { $('onay').close(); $('panel').hidden = true; $('giris').hidden = false; $('sifre').focus(); }
$('giris-form').onsubmit = async (e) => {
  e.preventDefault();
  const { tamam, veri: v } = await iste('POST', '/api/yonetim/giris', { sifre: $('sifre').value });
  $('giris-hata').textContent = tamam ? '' : v.mesaj;
  if (tamam) { $('sifre').value = ''; yukle(); } else $('sifre').select();
};
$('cikis').onclick = async () => { await cagir('POST', 'cikis'); girisGoster(); };

// ---- başvurular ----
let tazele;
async function yukle() {
  const { tamam, durum, veri: v } = await cagir('GET', 'basvurular');
  if (!tamam) { if (durum !== 401) bildir(v.mesaj); return false; }
  veri = v; $('giris').hidden = true; $('panel').hidden = false; ciz();
  return true;
}
const say = (k) => veri.basvurular.filter((b) => b.karar === k).length;
function gorunen() {
  const kucuk = (s) => s.toLocaleLowerCase('tr'), ara = kucuk($('ara').value.trim()), sinif = $('sinif').value, s = $('sirala').value;
  return veri.basvurular
    .filter((b) => (!suzgec || b.karar === suzgec) && (!sinif || b.sinif === sinif)
      && (!ara || kucuk([b.ad, b.bolum, b.takim, b.eposta, b.github, b.rol].join(' ')).includes(ara)))
    .sort((a, b) => s === 'gno' ? b.gno - a.gno : s === 'ad' ? a.ad.localeCompare(b.ad, 'tr')
      : s === 'takim' ? (b.takim !== '') - (a.takim !== '') || a.takim.localeCompare(b.takim) || a.id - b.id : a.id - b.id);
}
const gno = (n) => n.toLocaleString('tr', { minimumFractionDigits: 2 });

function ciz() {
  const bekleyen = say('bekliyor'), kabul = veri.basvurular.filter((b) => b.karar === 'kabul');
  const gelen = kabul.filter((b) => b.teyit === 'geliyor').length, gelmeyen = kabul.filter((b) => b.teyit === 'gelmiyor').length;
  $('durum').className = veri.aciklandi ? 'acik' : '';
  const habersiz = veri.basvurular.filter((b) => b.karar !== 'bekliyor' && !b.haberVerildi), hatali = habersiz.filter((b) => b.haberHata).length;
  const posta = !veri.aciklandi ? null : !veri.epostaAcik ? 'E-posta kapalı. Açmak için .env dosyasındaki SMTP satırlarını doldurup sunucuyu yeniden başlat.'
    : veri.gonderiliyor ? `E-postalar gönderiliyor, ${habersiz.length} kişi kaldı.`
      : habersiz.length ? `${habersiz.length} kişiye son kararı e-postayla bildirilmedi.${hatali ? ` ${hatali} kişide gönderim başarısız oldu, ayrıntısı başvurusunda yazıyor.` : ''}` : 'Kararı verilen herkese e-posta gönderildi.';
  const kutu = el('input', { type: 'checkbox', checked: true });
  $('durum').replaceChildren(
    el('div', {}, el('h2', {}, veri.aciklandi ? 'Sonuçlar açıklandı' : 'Sonuçlar gizli'),
      el('p', {}, veri.aciklandi
        ? `Başvuranlar kararlarını görebiliyor. Kabul edilen ${kabul.length} kişiden ${gelen} kişi geliyor, ${gelmeyen} kişi gelmiyor, ${kabul.length - gelen - gelmeyen} kişi cevap vermedi.`
        : `Verdiğin kararları şu an yalnızca sen görüyorsun. ${bekleyen ? `${bekleyen} başvuru karar bekliyor.` : 'Karar bekleyen başvuru yok.'}`),
      posta ? el('p', {}, posta) : null),
    el('div', { class: 'satir' }, ...(veri.aciklandi ? [
      veri.epostaAcik && habersiz.length && !veri.gonderiliyor ? el('button', { class: 'ana', onclick: () => sor(`${habersiz.length} kişiye e-posta gönderilsin mi?`,
        'Her kişiye sonucunun açıklandığı yazılır ve kendi sonuç bağlantısı gönderilir. Karar e-postada yazmaz. Gönderilen e-posta geri alınamaz.', 'E-postaları gönder', postala) }, 'E-posta gönder') : '',
      el('button', { onclick: () => sor('Sonuçlar gizlensin mi?', 'Başvuranlar kararlarını göremez. Son başvuru tarihi geçmediyse başvurular yeniden açılır.', 'Sonuçları gizle', () => acikla(false)) }, 'Sonuçları gizle'),
    ] : [el('button', { class: 'ana', disabled: !veri.basvurular.length, onclick: () => sor('Sonuçlar açıklansın mı?',
      `${kabul.length} kabul, ${say('yedek')} yedek, ${say('ret')} ret görünür olacak ve yeni başvurular kapanacak.${bekleyen ? ` ${bekleyen} kişi "kararın henüz verilmedi" yazısını görecek.` : ''}`,
      'Sonuçları açıkla', () => acikla(true, veri.epostaAcik && habersiz.length && kutu.checked),
      veri.epostaAcik && habersiz.length ? el('label', { class: 'kutu' }, kutu, `Karar verilen ${habersiz.length} kişiye e-posta da gönder`) : null) }, 'Sonuçları açıkla')])));
  const son = veri.sonBasvuru && new Date(veri.sonBasvuru), doldu = son && son <= Date.now();
  $('tarih').replaceChildren(
    el('p', {}, el('b', {}, 'Son başvuru: '), son ? tarihYaz(son) : 'Belirlenmedi',
      veri.aciklandi ? '. Sonuçlar açıklandığı için başvurular kapalı.' : doldu ? '. Süre doldu, başvurular kapalı.' : son ? '. Başvurular açık.' : '. Başvurular açık, sitede geri sayım görünmüyor.'),
    el('button', { onclick: tarihSor }, son ? 'Tarihi değiştir' : 'Tarih belirle'));
  clearTimeout(tazele);
  if (veri.gonderiliyor) tazele = setTimeout(() => !$('basvurular').hidden && !$('panel').hidden && yukle(), 2000);

  $('kararlar').replaceChildren(...[['', 'Tümü', veri.basvurular.length], ...Object.entries(KARARLAR).map(([k, ad]) => [k, ad, say(k)])]
    .map(([k, ad, n]) => el('button', { 'aria-pressed': String(suzgec === k), onclick: () => { suzgec = k; ciz(); } }, `${ad} ${n}`)));

  const l = gorunen();
  $('liste').replaceChildren(l.length ? el('table', {},
    el('thead', {}, el('tr', {}, el('th', {}, 'Ad'), el('th', { class: 'gizli-dar' }, 'Bölüm'), el('th', {}, 'GNO'),
      el('th', { class: 'gizli-dar' }, 'Rol'), el('th', { class: 'gizli-dar' }, 'Takım'), el('th', {}, 'Karar'))),
    el('tbody', {}, ...l.map((b) => el('tr', { class: b.id === secili ? 'secili' : undefined, onclick: () => sec(b.id) },
      el('td', {}, el('button', {}, b.ad)), el('td', { class: 'gizli-dar' }, b.bolum, el('small', {}, b.sinif)), el('td', {}, gno(b.gno)),
      el('td', { class: 'gizli-dar' }, b.rol), el('td', { class: 'gizli-dar' }, b.takim || 'Yok'),
      el('td', {}, el('span', { class: `rozet ${b.karar}` }, KARARLAR[b.karar]),
        b.sonradanDegisti ? el('small', {}, 'Bilgileri değişti') : veri.aciklandi && b.karar === 'kabul' ? el('small', {}, TEYIT[b.teyit]) : null))))
  ) : el('p', { class: 'bos' }, veri.basvurular.length ? 'Bu süzgece uyan başvuru yok.' : 'Henüz başvuru yok. Gelen başvurular burada listelenecek.'));
  detayCiz();
}
function sec(id) { secili = id; ciz(); if (innerWidth <= 1000) $('detay').querySelector('h2')?.focus(); }

let cizilen = '';
function detayCiz() {
  const b = veri.basvurular.find((x) => x.id === secili), d = $('detay');
  d.classList.toggle('bekliyor-secim', !b);
  // Liste kendiliğinden tazelenirken yazılmakta olan not silinmesin
  const imza = JSON.stringify([b, veri.basvurular.filter((x) => b?.takim && x.takim === b.takim).map((x) => x.karar)]);
  if (b && imza === cizilen) return;
  cizilen = imza;
  if (!b) return d.replaceChildren(el('p', { class: 'bos' }, 'Değerlendirmek için listeden bir başvuru seç.'));
  const takim = b.takim ? veri.basvurular.filter((x) => x.takim === b.takim && x.id !== b.id) : [];
  const not = el('textarea', { rows: 3, maxlength: 1000 }); not.value = b.not;
  d.replaceChildren(
    el('button', { class: 'kapat', onclick: () => sec(null) }, 'Listeye dön'),
    el('h2', { tabindex: '-1' }, b.ad),
    b.sonradanDegisti ? el('p', { class: 'uyari' }, 'Karar verdikten sonra başvuran bilgilerini değiştirdi. Yeniden bak ve kararını onayla.') : null ?? '',
    el('dl', {}, ...[
      ['Bölüm', `${b.bolum}, ${b.sinif}`], ['GNO', gno(b.gno)], ['Rol', b.rol],
      ['GitHub', b.github ? el('a', { href: `https://github.com/${encodeURIComponent(b.github)}`, target: '_blank', rel: 'noopener noreferrer' }, b.github) : 'Yok'],
      ['Oyunlar', b.ilgi || 'Yazmamış'],
      ['Takım', b.takim ? `${b.takim}${takim.length ? `: ${takim.map((t) => `${t.ad} (${KARARLAR[t.karar].toLocaleLowerCase('tr')})`).join(', ')}` : ', başka üye yok'}` : 'Yok'],
      ['E-posta', el('a', { href: `mailto:${b.eposta}` }, b.eposta)],
      ['Başvuru', new Date(b.olusturma).toLocaleString('tr', { dateStyle: 'medium', timeStyle: 'short' })],
      ...(b.karar === 'kabul' ? [['Teyit', TEYIT[b.teyit]]] : []),
      ...(b.haberHata ? [['E-posta hatası', b.haberHata]] : []),
    ].flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
    el('label', {}, 'Not (yalnızca yönetici görür)', not),
    el('div', { class: 'karar-ver', role: 'group', 'aria-label': 'Karar' }, ...['kabul', 'yedek', 'ret'].map((k) =>
      el('button', { class: k, 'aria-pressed': String(b.karar === k), onclick: () => kaydet(b, k, not.value, true) }, KARARLAR[k]))),
    el('div', { class: 'satir' },
      el('button', { onclick: () => kaydet(b, b.karar, not.value, false) }, 'Yalnızca notu kaydet'),
      b.karar !== 'bekliyor' ? el('button', { onclick: () => kaydet(b, 'bekliyor', not.value, false) }, 'Kararı geri al') : null));
}
async function kaydet(b, karar, not, ilerle) {
  const sira = gorunen(), yer = sira.findIndex((x) => x.id === b.id);
  const { tamam, veri: v } = await cagir('PUT', `basvurular/${b.id}`, { karar, not });
  if (!tamam) return bildir(v.mesaj);
  bildir(ilerle ? `${b.ad}: ${KARARLAR[karar]}` : 'Kaydedildi');
  // Karardan sonra listede sıradaki bekleyen başvuruya geçilir.
  if (ilerle) secili = [...sira.slice(yer + 1), ...sira.slice(0, Math.max(yer, 0))].find((x) => x.karar === 'bekliyor')?.id ?? b.id;
  await yukle();
}
const tarihYaz = (t) => t.toLocaleString('tr', { dateStyle: 'long', timeStyle: 'short' });
// datetime-local yerel saat ister
const yerelTarih = (v) => (v ? new Date(new Date(v) - new Date(v).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
function tarihSor() {
  const g = el('input', { type: 'datetime-local' }); g.value = yerelTarih(veri.sonBasvuru);
  sor('Son başvuru tarihi', 'Bu andan sonra yeni başvuru alınmaz ve kayıtlar değiştirilemez. Boş bırakırsan başvurular süresiz açık kalır.', 'Tarihi kaydet', async () => {
    if (g.validity.badInput) return 'Gün ve saati birlikte seç.';
    const { tamam, veri: v } = await cagir('PUT', 'son-basvuru', { tarih: g.value ? new Date(g.value).toISOString() : '' });
    if (!tamam) return v.mesaj;
    await yukle(); bildir(g.value ? 'Son başvuru tarihi kaydedildi' : 'Son başvuru tarihi kaldırıldı');
  }, el('label', { class: 'tarih-alan' }, 'Gün ve saat', g));
  g.focus();
}
async function postala() {
  const { tamam, veri: v } = await cagir('POST', 'eposta');
  if (!tamam) return v.mesaj;
  await yukle(); bildir('E-postalar gönderiliyor');
}
async function acikla(aciklandi, posta) {
  const { tamam, veri: v } = await cagir('PUT', 'sonuclar', { aciklandi });
  if (!tamam) return v.mesaj;
  await yukle(); bildir(aciklandi ? 'Sonuçlar açıklandı' : 'Sonuçlar gizlendi');
  if (posta) return postala();
}
for (const s of SINIFLAR) $('sinif').append(el('option', {}, s));
$('ara').oninput = $('sinif').onchange = $('sirala').onchange = ciz;

// ---- geçmiş yıllar ----
async function arsivCiz(duzenlenen) {
  const { tamam, veri: liste } = await iste('GET', '/api/arsiv');
  if (!tamam) return bildir(liste.mesaj);
  $('arsiv').replaceChildren(
    el('div', { class: 'arsiv-ust' }, el('h2', {}, 'Geçmiş yarışmalar'),
      duzenlenen ? null : el('button', { class: 'ana', onclick: () => arsivCiz({ yil: '', ad: '', tema: '', dereceler: [{}, {}, {}] }) }, 'Yarışma ekle')),
    duzenlenen ? arsivForm(duzenlenen) : '',
    ...(liste.length ? liste.map((y) => el('article', { class: 'yil' }, el('b', {}, String(y.yil)),
      el('div', {}, el('h3', {}, y.ad), y.tema ? el('p', {}, `Tema: ${y.tema}`) : null,
        el('ol', {}, ...y.dereceler.map((d) => el('li', {}, `${d.oyun}, ${d.takim}`)))),
      el('div', { class: 'satir' }, el('button', { onclick: () => { arsivCiz(y); scrollTo(0, 0); } }, 'Düzenle'),
        el('button', { onclick: () => sor(`${y.yil} ${y.ad} silinsin mi?`, 'Yarışma ve dereceleri siteden kalıcı olarak silinir.', 'Yarışmayı sil', async () => {
          const c = await cagir('DELETE', `arsiv/${y.id}`);
          if (!c.tamam) return c.veri.mesaj;
          await arsivCiz(); bildir('Yarışma silindi');
        }) }, 'Sil'))))
      : [el('p', { class: 'bos' }, 'Henüz yarışma yok. Eklediğin yarışmalar sitedeki "Geçmiş yıllar" kürsüsünde görünür.')]));
  if (duzenlenen) $('y-yil').focus();
}
function arsivForm(y) {
  const alan = (etiket, ad, deger, ek = {}) => { const g = el('input', { name: ad, ...ek }); g.value = deger ?? ''; return el('label', {}, etiket, g); };
  const satirlar = el('div', { class: 'arsiv-form-satirlar' }), hata = el('p', { class: 'hata', role: 'alert' });
  satirlar.style.cssText = 'display:grid;gap:12px';
  const numarala = () => [...satirlar.children].forEach((s, i) => { s.firstChild.textContent = `${i + 1}.`; });
  const ekle = (d = {}) => {
    const s = el('div', { class: 'derece' }, el('b', {}), alan('Oyun', 'oyun', d.oyun, { maxlength: 80 }), alan('Takım', 'takim', d.takim, { maxlength: 80 }),
      alan('Oyun bağlantısı (isteğe bağlı)', 'baglanti', d.baglanti, { type: 'url', maxlength: 300, placeholder: 'https://' }),
      el('button', { type: 'button', onclick: () => { s.remove(); numarala(); } }, 'Çıkar'));
    satirlar.append(s); numarala();
  };
  y.dereceler.forEach(ekle);
  return el('form', { class: 'arsiv-form', novalidate: true, async onsubmit(e) {
    e.preventDefault();
    const f = e.currentTarget, oku = (s, ad) => s.querySelector(`[name=${ad}]`).value;
    const dereceler = [...satirlar.children].map((s) => ({ oyun: oku(s, 'oyun'), takim: oku(s, 'takim'), baglanti: oku(s, 'baglanti') }))
      .filter((d) => d.oyun.trim() || d.takim.trim() || d.baglanti.trim()); // boş satırlar atlanır
    const { tamam, veri: v } = await cagir(y.id ? 'PUT' : 'POST', y.id ? `arsiv/${y.id}` : 'arsiv',
      { yil: Number(oku(f, 'yil')), ad: oku(f, 'ad'), tema: oku(f, 'tema'), dereceler });
    if (!tamam) { hata.textContent = v.mesaj; return; }
    await arsivCiz(); bildir('Yarışma kaydedildi');
  } },
  el('h3', {}, y.id ? 'Yarışmayı düzenle' : 'Yeni yarışma'),
  el('div', { class: 'uc' }, alan('Yıl', 'yil', y.yil, { id: 'y-yil', inputmode: 'numeric', maxlength: 4 }), alan('Yarışma adı', 'ad', y.ad, { maxlength: 80 }), alan('Tema (isteğe bağlı)', 'tema', y.tema, { maxlength: 120 })),
  satirlar, hata,
  el('div', { class: 'satir' }, el('button', { type: 'button', onclick: () => satirlar.children.length < 10 && ekle() }, 'Derece ekle'),
    el('span', { class: 'satir' }, el('button', { type: 'button', onclick: () => arsivCiz() }, 'Vazgeç'), el('button', { class: 'ana' }, 'Yarışmayı kaydet'))));
}
// ---- dersler ----
async function derslerCiz(ders) {
  const { tamam, veri: liste } = await iste('GET', '/api/dersler');
  if (!tamam) return bildir(liste.mesaj);
  $('dersler').replaceChildren(
    el('div', { class: 'arsiv-ust' }, el('h2', {}, 'Dersler'),
      ders ? null : el('button', { class: 'ana', onclick: () => derslerCiz({ sira: (liste.at(-1)?.sira ?? 0) + 1 }) }, 'Ders ekle')),
    ders ? dersForm(ders) : '',
    ...(liste.length ? liste.map((d) => el('article', { class: 'yil' }, el('b', {}, String(d.sira)),
      el('div', {}, el('h3', {}, d.baslik), d.aciklama ? el('p', {}, d.aciklama) : null,
        d.tarih ? el('p', {}, new Date(d.tarih).toLocaleString('tr', { dateStyle: 'long', timeStyle: 'short' })) : null,
        el('p', {}, el('a', { href: d.baglanti, target: '_blank', rel: 'noopener noreferrer' }, d.baglanti))),
      el('div', { class: 'satir' }, el('button', { onclick: () => { derslerCiz(d); scrollTo(0, 0); } }, 'Düzenle'),
        el('button', { onclick: () => sor(`"${d.baslik}" silinsin mi?`, 'Ders siteden kalıcı olarak silinir.', 'Dersi sil', async () => {
          const c = await cagir('DELETE', `dersler/${d.id}`);
          if (!c.tamam) return c.veri.mesaj;
          await derslerCiz(); bildir('Ders silindi');
        }) }, 'Sil'))))
      : [el('p', { class: 'bos' }, 'Henüz ders yok. YouTube bağlantısı eklersen video sitenin içinde açılır.')]));
  if (ders) $('d-baslik').focus();
}
function dersForm(d) {
  const alan = (etiket, ad, deger, ek = {}) => { const g = el('input', { name: ad, ...ek }); g.value = deger ?? ''; return el('label', {}, etiket, g); };
  const hata = el('p', { class: 'hata', role: 'alert' });
  const yerel = yerelTarih(d.tarih);
  return el('form', { class: 'arsiv-form', novalidate: true, async onsubmit(e) {
    e.preventDefault();
    const g = Object.fromEntries(new FormData(e.currentTarget));
    const { tamam, veri: v } = await cagir(d.id ? 'PUT' : 'POST', d.id ? `dersler/${d.id}` : 'dersler',
      { ...g, sira: Number(g.sira), tarih: g.tarih ? new Date(g.tarih).toISOString() : '' });
    if (!tamam) { hata.textContent = v.mesaj; return; }
    await derslerCiz(); bildir('Ders kaydedildi');
  } },
  el('h3', {}, d.id ? 'Dersi düzenle' : 'Yeni ders'),
  el('div', { class: 'uc' }, alan('Sıra', 'sira', d.sira, { type: 'number', min: 1, max: 999 }), alan('Dersin adı', 'baslik', d.baslik, { id: 'd-baslik', maxlength: 100 }),
    alan('Tarih ve saat (isteğe bağlı)', 'tarih', yerel, { type: 'datetime-local' })),
  alan('Video ya da yayın bağlantısı', 'baglanti', d.baglanti, { type: 'url', maxlength: 300, placeholder: 'https://' }),
  alan('Kısa açıklama (isteğe bağlı)', 'aciklama', d.aciklama, { maxlength: 400 }), hata,
  el('div', { class: 'satir' }, el('button', { type: 'button', onclick: () => derslerCiz() }, 'Vazgeç'), el('button', { class: 'ana' }, 'Dersi kaydet')));
}

// ---- fotoğraflar ----
// Tarayıcıda küçültülür. Yeniden kodlandığı için konum gibi gizli bilgiler de silinir.
async function kucult(dosya) {
  const r = await createImageBitmap(dosya), o = Math.min(1, 1920 / Math.max(r.width, r.height));
  const t = document.createElement('canvas');
  t.width = Math.round(r.width * o); t.height = Math.round(r.height * o);
  const c = t.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, t.width, t.height); c.drawImage(r, 0, 0, t.width, t.height);
  return new Promise((ok, red) => t.toBlob((b) => (b ? ok(b) : red()), 'image/jpeg', 0.85));
}
async function fotoYukle(dosya, yil, aciklama) {
  let govde;
  try { govde = await kucult(dosya); } catch { return 'Dosya açılamadı. JPG, PNG ya da WebP seç.'; }
  try {
    const y = await fetch(`/api/yonetim/fotograflar?${new URLSearchParams({ yil, aciklama })}`, { method: 'POST', body: govde, headers: { 'X-Yonetim': '1', 'Content-Type': 'image/jpeg' } });
    if (y.status === 401) girisGoster();
    return y.ok ? '' : (await y.json().catch(() => ({}))).mesaj ?? 'Fotoğraf yüklenemedi.';
  } catch { return 'Sunucuya ulaşılamadı.'; }
}
async function fotograflarCiz() {
  const { tamam, veri: liste } = await iste('GET', '/api/fotograflar');
  if (!tamam) return bildir(liste.mesaj);
  const hata = el('p', { class: 'hata', role: 'alert' }), dosyalar = el('input', { type: 'file', accept: 'image/*', multiple: true });
  const yil = el('input', { inputmode: 'numeric', maxlength: 4 }), aciklama = el('input', { maxlength: 200, placeholder: 'Örneğin: Ödül töreni' });
  yil.value = liste[0]?.yil ?? new Date().getFullYear();
  const yukleDugme = el('button', { class: 'ana' }, 'Fotoğrafları yükle');
  $('fotograflar').replaceChildren(
    el('div', { class: 'arsiv-ust' }, el('h2', {}, 'Fotoğraflar')),
    el('form', { class: 'arsiv-form', novalidate: true, async onsubmit(e) {
      e.preventDefault();
      const l = [...dosyalar.files];
      if (!l.length) { hata.textContent = 'En az bir fotoğraf seç.'; return; }
      if (!/^\d{4}$/.test(yil.value) || !aciklama.value.trim()) { hata.textContent = 'Yılı ve fotoğrafta ne olduğunu yaz.'; return; }
      yukleDugme.disabled = true;
      const olmayan = [];
      for (const [i, d] of l.entries()) {
        yukleDugme.textContent = `Yükleniyor: ${i + 1}/${l.length}`;
        const h = await fotoYukle(d, yil.value, aciklama.value);
        if (h) olmayan.push(`${d.name}: ${h}`);
      }
      await fotograflarCiz();
      if (olmayan.length) $('fotograflar').querySelector('.hata').textContent = olmayan.join(' ');
      if (l.length > olmayan.length) bildir(`${l.length - olmayan.length} fotoğraf yüklendi`);
    } },
    el('div', { class: 'uc' }, el('label', {}, 'Yıl', yil), el('label', {}, 'Fotoğrafta ne var?', aciklama), el('label', {}, 'Dosyalar', dosyalar)),
    el('p', {}, 'Yüklediğin fotoğrafları herkes görür. Fotoğraftaki kişilerin izni olduğundan emin ol.'), hata,
    el('div', { class: 'satir' }, el('span'), yukleDugme)),
    liste.length ? el('ul', { class: 'fotolar' }, ...liste.map((f) => {
      const y = el('input', { 'aria-label': 'Yıl', inputmode: 'numeric', maxlength: 4 }), a = el('input', { 'aria-label': 'Açıklama', maxlength: 200 });
      y.value = f.yil; a.value = f.aciklama;
      return el('li', {}, el('img', { src: `/fotograf/${f.id}`, alt: f.aciklama, loading: 'lazy' }), el('div', { class: 'foto-bilgi' }, y, a),
        el('div', { class: 'satir' }, el('button', { async onclick() {
          const c = await cagir('PUT', `fotograflar/${f.id}`, { yil: Number(y.value), aciklama: a.value });
          bildir(c.tamam ? 'Kaydedildi' : c.veri.mesaj);
        } }, 'Kaydet'), el('button', { onclick: () => sor('Fotoğraf silinsin mi?', `"${f.aciklama}" kalıcı olarak silinir.`, 'Fotoğrafı sil', async () => {
          const c = await cagir('DELETE', `fotograflar/${f.id}`);
          if (!c.tamam) return c.veri.mesaj;
          await fotograflarCiz(); bildir('Fotoğraf silindi');
        }) }, 'Sil')));
    })) : el('p', { class: 'bos' }, 'Henüz fotoğraf yok.'));
}

const SEKMELER = { basvuru: ['basvurular', yukle], ders: ['dersler', derslerCiz], foto: ['fotograflar', fotograflarCiz], arsiv: ['arsiv', arsivCiz] };
for (const ad of Object.keys(SEKMELER)) $(`s-${ad}`).onclick = () => {
  for (const [k, [bolum]] of Object.entries(SEKMELER)) { $(bolum).hidden = k !== ad; $(`s-${k}`).setAttribute('aria-pressed', k === ad); }
  SEKMELER[ad][1]();
};
yukle();
