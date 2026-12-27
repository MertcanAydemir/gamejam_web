import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SUTUNLAR = ['ad', 'eposta', 'bolum', 'sinif', 'gno', 'github', 'rol', 'ilgi', 'takim'];

export function veritabaniAc(yol) {
  if (yol !== ':memory:') mkdirSync(dirname(yol), { recursive: true });
  const db = new DatabaseSync(yol);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS basvurular (
      id INTEGER PRIMARY KEY,
      ad TEXT NOT NULL,
      eposta TEXT NOT NULL UNIQUE,
      bolum TEXT NOT NULL,
      sinif TEXT NOT NULL,
      gno REAL NOT NULL,
      github TEXT NOT NULL DEFAULT '',
      rol TEXT NOT NULL,
      ilgi TEXT NOT NULL DEFAULT '',
      takim TEXT NOT NULL DEFAULT '',
      kod_ozeti TEXT NOT NULL UNIQUE,
      onay_zamani TEXT NOT NULL,
      olusturma TEXT NOT NULL,
      guncelleme TEXT NOT NULL
    );
  `);
  const ekle = db.prepare(`INSERT INTO basvurular (${SUTUNLAR.join(', ')}, kod_ozeti, onay_zamani, olusturma, guncelleme)
    VALUES (${SUTUNLAR.map(() => '?').join(', ')}, ?, ?, ?, ?)`);
  const bul = db.prepare(`SELECT ${SUTUNLAR.join(', ')} FROM basvurular WHERE kod_ozeti = ?`);
  const guncelle = db.prepare(`UPDATE basvurular SET ${SUTUNLAR.map((s) => `${s} = ?`).join(', ')}, guncelleme = ? WHERE kod_ozeti = ?`);
  const degerler = (v) => SUTUNLAR.map((s) => (s === 'gno' ? Number(v.gno) : v[s]));
  return {
    ekle: (veri, ozet, an) => ekle.run(...degerler(veri), ozet, an, an, an),
    bul: (ozet) => {
      const k = bul.get(ozet);
      return k ? { ...k, gno: String(k.gno) } : null;
    },
    guncelle: (veri, ozet, an) => guncelle.run(...degerler(veri), an, ozet).changes > 0,
    kapat: () => db.close(),
  };
}
