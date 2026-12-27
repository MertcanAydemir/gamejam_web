import { test } from 'node:test';
import assert from 'node:assert/strict';
import { veritabaniAc } from '../server/db.js';
import { uygulama } from '../server/app.js';

const ORNEK = {
  ad: 'Deneme Kişi', eposta: 'Deneme@Ornek.com', bolum: 'Bilgisayar Mühendisliği', sinif: '4. sınıf',
  gno: '2,85', github: 'https://github.com/deneme', rol: 'Programcı', ilgi: '', takim: 'baun1', onay: true,
};

async function sunucu(t, ayar = {}) {
  const db = veritabaniAc(':memory:');
  const s = uygulama({ db, ...ayar }).listen(0);
  await new Promise((r) => s.once('listening', r));
  t.after(() => { s.close(); db.kapat(); });
  return async (yontem, yol, govde, kod) => {
    const y = await fetch(`http://localhost:${s.address().port}${yol}`, {
      method: yontem,
      headers: { 'Content-Type': 'application/json', ...(kod && { 'X-Kayit-Kodu': kod }) },
      body: govde && JSON.stringify(govde),
    });
    return { durum: y.status, veri: await y.json() };
  };
}

test('kayıt açılır, kodla okunur ve düzenlenir', async (t) => {
  const iste = await sunucu(t);
  const { durum, veri } = await iste('POST', '/api/basvurular', ORNEK);
  assert.equal(durum, 201);
  assert.match(veri.kod, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const okunan = await iste('GET', '/api/basvurular/benim', null, veri.kod.toLowerCase());
  assert.equal(okunan.veri.kayit.eposta, 'deneme@ornek.com');
  assert.equal(okunan.veri.kayit.gno, '2.85');
  assert.equal(okunan.veri.kayit.github, 'deneme');
  assert.equal(okunan.veri.kayit.takim, 'BAUN1');
  assert.equal((await iste('PUT', '/api/basvurular/benim', { ...ORNEK, rol: 'Çizer' }, veri.kod)).durum, 200);
  assert.equal((await iste('GET', '/api/basvurular/benim', null, veri.kod)).veri.kayit.rol, 'Çizer');
});

test('hatalı bilgiler ve eksik onay reddedilir', async (t) => {
  const iste = await sunucu(t);
  const { durum, veri } = await iste('POST', '/api/basvurular', { ...ORNEK, gno: '4,5', eposta: 'x', sinif: '9', onay: 'evet' });
  assert.equal(durum, 422);
  assert.deepEqual(Object.keys(veri.hatalar).sort(), ['eposta', 'gno', 'onay', 'sinif']);
});

test('aynı e-posta ikinci kez kaydolamaz', async (t) => {
  const iste = await sunucu(t);
  await iste('POST', '/api/basvurular', ORNEK);
  assert.equal((await iste('POST', '/api/basvurular', { ...ORNEK, eposta: 'deneme@ornek.com' })).durum, 409);
});

test('yanlış ya da boş kod kayıt göstermez', async (t) => {
  const iste = await sunucu(t);
  await iste('POST', '/api/basvurular', ORNEK);
  assert.equal((await iste('GET', '/api/basvurular/benim', null, 'AAAA-BBBB-CCCC')).durum, 404);
  assert.equal((await iste('GET', '/api/basvurular/benim')).durum, 404);
});

test('süre dolunca kayıt ve düzenleme kapanır, okuma açık kalır', async (t) => {
  let an = new Date('2027-01-01T10:00:00Z');
  const iste = await sunucu(t, { sonBasvuru: new Date('2027-01-01T12:00:00Z'), simdi: () => an });
  const { veri } = await iste('POST', '/api/basvurular', ORNEK);
  an = new Date('2027-01-01T12:00:00Z');
  assert.equal((await iste('GET', '/api/jam')).veri.acik, false);
  assert.equal((await iste('POST', '/api/basvurular', { ...ORNEK, eposta: 'b@ornek.com' })).durum, 403);
  assert.equal((await iste('PUT', '/api/basvurular/benim', ORNEK, veri.kod)).durum, 403);
  assert.equal((await iste('GET', '/api/basvurular/benim', null, veri.kod)).durum, 200);
});

test('çok fazla deneme sınırlanır', async (t) => {
  const iste = await sunucu(t, { limit: 2 });
  for (let i = 0; i < 2; i++) await iste('GET', '/api/basvurular/benim', null, 'X');
  assert.equal((await iste('GET', '/api/basvurular/benim', null, 'X')).durum, 429);
});
