// Sorular ve anında geri bildirim. Kuralları değiştirirsen src/dogrula.rs dosyasını da değiştir.
export const SINIFLAR = ['Hazırlık', '1. sınıf', '2. sınıf', '3. sınıf', '4. sınıf', 'Yüksek lisans'];
export const ROLLER = ['Programcı', 'Çizer', 'Ses ve müzik', 'Oyun tasarımcısı'];

const metin = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');

export const ALANLAR = {
  ad: {
    etiket: 'Ad soyad', tip: 'text', autocomplete: 'name', max: 80, temizle: metin,
    kontrol: (v) => (v.length < 3 || !v.includes(' ') ? 'Adını ve soyadını yaz.' : ''),
  },
  eposta: {
    etiket: 'E-posta', tip: 'email', autocomplete: 'email', max: 120, ornek: 'ad@ornek.com',
    temizle: (v) => metin(v).toLowerCase(),
    kontrol: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? '' : 'E-posta adresini ad@ornek.com biçiminde yaz.'),
  },
  bolum: {
    etiket: 'Bölüm', tip: 'text', max: 80, temizle: metin,
    kontrol: (v) => (v.length < 3 ? 'Bölümünün adını yaz.' : ''),
  },
  sinif: {
    etiket: 'Sınıf', tip: 'select', secenekler: SINIFLAR, temizle: metin,
    kontrol: (v) => (SINIFLAR.includes(v) ? '' : 'Sınıfını seç.'),
  },
  gno: {
    etiket: 'Genel not ortalaması', tip: 'text', inputmode: 'decimal', max: 4, ornek: '2,85',
    temizle: (v) => metin(v).replace(',', '.'),
    kontrol: (v) => (/^\d(\.\d{1,2})?$/.test(v) && Number(v) <= 4 ? '' : '0 ile 4 arasında bir sayı yaz, örneğin 2,85.'),
  },
  github: {
    etiket: 'GitHub kullanıcı adı', tip: 'text', autocomplete: 'off', max: 100, istege: true,
    temizle: (v) => metin(v).replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/^@/, '').replace(/\/$/, ''),
    kontrol: (v) => (v === '' || /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(v) ? '' : 'Yalnızca kullanıcı adını yaz. Hesabın yoksa boş bırak.'),
  },
  rol: {
    etiket: 'Takımdaki rolün', tip: 'radio', secenekler: ROLLER, temizle: metin,
    kontrol: (v) => (ROLLER.includes(v) ? '' : 'Bir rol seç.'),
  },
  ilgi: {
    etiket: 'Sevdiğin oyunlar', tip: 'text', max: 300, istege: true, temizle: metin,
    kontrol: () => '',
  },
  takim: {
    etiket: 'Takım kodu', tip: 'text', max: 8, istege: true, autocomplete: 'off',
    temizle: (v) => metin(v).toLocaleUpperCase('en-US'),
    kontrol: (v) => (v === '' || /^[A-Z0-9]{4,8}$/.test(v) ? '' : '4 ile 8 karakter arası, yalnızca İngilizce harf ve rakam kullan.'),
  },
};

// Oyundaki duraklar. Son durak (takım) borudur, diğerleri "?" bloklarıdır.
export const DURAKLAR = [
  { id: 'ad', kisa: 'AD', soru: 'Adın ne?', not: 'Katılım belgesinde bu ad yazacak.', alanlar: ['ad'] },
  { id: 'eposta', kisa: 'E-POSTA', soru: 'E-posta adresin ne?', not: 'Jam duyuruları bu adrese gelecek.', alanlar: ['eposta'] },
  { id: 'okul', kisa: 'BÖLÜM', soru: 'Hangi bölümdesin?', not: '', alanlar: ['bolum', 'sinif'] },
  { id: 'gno', kisa: 'GNO', soru: 'Not ortalaman kaç?', not: 'Başvurular değerlendirilirken kullanılır.', alanlar: ['gno'] },
  { id: 'github', kisa: 'GITHUB', soru: 'GitHub hesabın var mı?', not: 'Yoksa boş bırakıp geçebilirsin.', alanlar: ['github'] },
  { id: 'rol', kisa: 'ROL', soru: 'Takımda ne yaparsın?', not: '', alanlar: ['rol', 'ilgi'] },
  { id: 'takim', kisa: 'TAKIM', soru: 'Takım kodun var mı?', not: 'Takım arkadaşlarınla aynı kodu yazın. Yoksa boş bırak.', alanlar: ['takim'], boru: true },
];

export function dogrula(girdi, adlar = Object.keys(ALANLAR)) {
  const veri = {}, hatalar = {};
  for (const ad of adlar) {
    const alan = ALANLAR[ad];
    const v = alan.temizle(typeof girdi?.[ad] === 'string' ? girdi[ad] : '');
    veri[ad] = v;
    const hata = alan.max && v.length > alan.max ? `En fazla ${alan.max} karakter yaz.` : alan.kontrol(v);
    if (hata) hatalar[ad] = hata;
  }
  return { veri, hatalar, gecerli: Object.keys(hatalar).length === 0 };
}
