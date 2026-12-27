import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { createHash, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dogrula } from '../public/fields.js';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
const HARFLER = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // karışan I, O, 0, 1 yok

// Kod yalnızca başvurana gösterilir; veritabanında sadece özeti durur.
const kodUret = () =>
  Array.from({ length: 12 }, (_, i) => (i && i % 4 === 0 ? '-' : '') + HARFLER[randomInt(HARFLER.length)]).join('');
const kodOzeti = (kod) =>
  createHash('sha256').update(String(kod ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

export function uygulama({ db, sonBasvuru = null, vekil = 0, simdi = () => new Date(), limit = 60 }) {
  const app = express();
  app.set('trust proxy', vekil);
  app.use(helmet({
    contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } },
    strictTransportSecurity: false, // HTTPS'i sonlandıran vekil eklemeli
  }));
  app.use(express.json({ limit: '10kb' }));

  const acik = () => !sonBasvuru || simdi() < sonBasvuru;
  // Kampüste birçok kişi aynı IP'yi paylaşır; sınır bu yüzden geniş.
  const sinir = rateLimit({
    windowMs: 15 * 60 * 1000, limit, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { mesaj: 'Çok fazla deneme yapıldı. 15 dakika sonra yeniden dene.' },
  });
  const acikOlmali = (_req, res, next) =>
    acik() ? next() : res.status(403).json({ mesaj: 'Başvuru süresi doldu. Kayıtlar artık değiştirilemiyor.' });

  const oku = (req, res) => {
    const sonuc = dogrula(req.body);
    if (req.body?.onay !== true) sonuc.hatalar.onay = 'Başvurmak için bilgilerinin kullanılmasını onayla.';
    if (Object.keys(sonuc.hatalar).length) {
      res.status(422).json({ mesaj: 'Bazı bilgiler eksik ya da hatalı.', hatalar: sonuc.hatalar });
      return null;
    }
    return sonuc.veri;
  };
  const cakisma = (e, res) => {
    if (!/UNIQUE constraint failed: basvurular\.eposta/.test(e.message)) throw e;
    res.status(409).json({
      mesaj: 'Bu e-postayla bir kayıt var. Değiştirmek için kayıt kodunu kullan.',
      hatalar: { eposta: 'Bu e-postayla bir kayıt var.' },
    });
  };

  app.get('/api/jam', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({
      acik: acik(), sonBasvuru: sonBasvuru?.toISOString() ?? null, sunucuSaati: simdi().toISOString(),
    });
  });

  app.post('/api/basvurular', sinir, acikOlmali, (req, res) => {
    const veri = oku(req, res);
    if (!veri) return;
    const kod = kodUret();
    try {
      db.ekle(veri, kodOzeti(kod), simdi().toISOString());
    } catch (e) { return cakisma(e, res); }
    res.status(201).json({ kod });
  });

  app.get('/api/basvurular/benim', sinir, (req, res) => {
    const kayit = db.bul(kodOzeti(req.get('X-Kayit-Kodu')));
    if (!kayit) return res.status(404).json({ mesaj: 'Bu kodla bir kayıt bulunamadı. Kodu kontrol et.' });
    res.set('Cache-Control', 'no-store').json({ kayit, acik: acik() });
  });

  app.put('/api/basvurular/benim', sinir, acikOlmali, (req, res) => {
    const veri = oku(req, res);
    if (!veri) return;
    try {
      if (!db.guncelle(veri, kodOzeti(req.get('X-Kayit-Kodu')), simdi().toISOString()))
        return res.status(404).json({ mesaj: 'Bu kodla bir kayıt bulunamadı. Kodu kontrol et.' });
    } catch (e) { return cakisma(e, res); }
    res.json({ tamam: true });
  });

  app.use('/api', (_req, res) => res.status(404).json({ mesaj: 'Böyle bir adres yok.' }));
  app.use(express.static(PUBLIC));
  app.use((err, _req, res, _next) => {
    const durum = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (durum === 500) console.error(err);
    res.status(durum).json({ mesaj: durum === 500 ? 'Sunucuda bir sorun oluştu. Biraz sonra yeniden dene.' : 'İstek okunamadı.' });
  });
  return app;
}
