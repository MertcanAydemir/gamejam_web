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
function sor(baslik, metin, dugme, is) {
  const hata = el('p', { class: 'hata', role: 'alert' });
  const tamam = el('button', { class: 'ana', async onclick() {
    tamam.disabled = true;
    const h = await is();
    tamam.disabled = false;
    if (h) hata.textContent = h; else $('onay').close();
  } }, dugme);
  $('onay').replaceChildren(el('h2', {}, baslik), el('p', {}, metin), hata,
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
  $('durum').replaceChildren(
    el('div', {}, el('h2', {}, veri.aciklandi ? 'Sonuçlar açıklandı' : 'Sonuçlar gizli'),
      el('p', {}, veri.aciklandi
        ? `Başvuranlar kararlarını görebiliyor. Kabul edilen ${kabul.length} kişiden ${gelen} kişi geliyor, ${gelmeyen} kişi gelmiyor, ${kabul.length - gelen - gelmeyen} kişi cevap vermedi.`
        : `Verdiğin kararları şu an yalnızca sen görüyorsun. ${bekleyen ? `${bekleyen} başvuru karar bekliyor.` : 'Karar bekleyen başvuru yok.'}`)),
    veri.aciklandi
      ? el('button', { onclick: () => sor('Sonuçlar gizlensin mi?', 'Başvuranlar kararlarını göremez. Son başvuru tarihi geçmediyse başvurular yeniden açılır.', 'Sonuçları gizle', () => acikla(false)) }, 'Sonuçları gizle')
      : el('button', { class: 'ana', disabled: !veri.basvurular.length, onclick: () => sor('Sonuçlar açıklansın mı?',
        `${kabul.length} kabul, ${say('yedek')} yedek, ${say('ret')} ret görünür olacak ve yeni başvurular kapanacak.${bekleyen ? ` ${bekleyen} kişi "kararın henüz verilmedi" yazısını görecek.` : ''}`,
        'Sonuçları açıkla', () => acikla(true)) }, 'Sonuçları açıkla'));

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

function detayCiz() {
  const b = veri.basvurular.find((x) => x.id === secili), d = $('detay');
  d.classList.toggle('bekliyor-secim', !b);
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
async function acikla(aciklandi) {
  const { tamam, veri: v } = await cagir('PUT', 'sonuclar', { aciklandi });
  if (!tamam) return v.mesaj;
  await yukle(); bildir(aciklandi ? 'Sonuçlar açıklandı' : 'Sonuçlar gizlendi');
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
function sekme(arsiv) {
  $('basvurular').hidden = arsiv; $('arsiv').hidden = !arsiv;
  $('s-basvuru').setAttribute('aria-pressed', !arsiv); $('s-arsiv').setAttribute('aria-pressed', arsiv);
  if (arsiv) arsivCiz(); else yukle();
}
$('s-basvuru').onclick = () => sekme(false);
$('s-arsiv').onclick = () => sekme(true);
yukle();
