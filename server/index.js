import { existsSync } from 'node:fs';
import { veritabaniAc } from './db.js';
import { uygulama } from './app.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const { PORT = '3000', SON_BASVURU, VERITABANI = 'data/playbaun.db', VEKIL_SAYISI = '0' } = process.env;

const sonBasvuru = SON_BASVURU ? new Date(SON_BASVURU) : null;
if (sonBasvuru && Number.isNaN(sonBasvuru.getTime())) {
  console.error(`SON_BASVURU okunamadı: "${SON_BASVURU}". Örnek: 2027-03-01T23:59:00+03:00`);
  process.exit(1);
}

uygulama({ db: veritabaniAc(VERITABANI), sonBasvuru, vekil: Number(VEKIL_SAYISI) })
  .listen(Number(PORT), () => console.log(`PLAYBAÜN hazır: http://localhost:${PORT}`));
