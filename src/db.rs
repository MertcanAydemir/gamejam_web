//! SQLite katmanı. Bütün sorgular parametrelidir.

use crate::dogrula::Basvuru;
use rusqlite::{Connection, OptionalExtension, Result, Row, params};
use serde_json::{Value, json};
use std::{path::Path, sync::Mutex};

pub struct Db(Mutex<Connection>);

pub enum Yazma {
    Tamam,
    EpostaVar,
    KayitYok,
}

fn sonuc(r: Result<usize>) -> Result<Yazma> {
    match r {
        Ok(0) => Ok(Yazma::KayitYok),
        Ok(_) => Ok(Yazma::Tamam),
        Err(rusqlite::Error::SqliteFailure(_, Some(m))) if m.contains("basvurular.eposta") => {
            Ok(Yazma::EpostaVar)
        }
        Err(e) => Err(e),
    }
}

/// Eski veritabanlarını yeni sürüme taşır; var olan kayıtlara dokunmaz.
fn yukselt(baglanti: &Connection) -> Result<()> {
    let surum: i64 = baglanti.query_row("PRAGMA user_version", [], |s| s.get(0))?;
    if surum < 1 {
        baglanti.execute_batch(
            "BEGIN;
             ALTER TABLE basvurular ADD COLUMN karar TEXT NOT NULL DEFAULT 'bekliyor';
             ALTER TABLE basvurular ADD COLUMN karar_zamani TEXT NOT NULL DEFAULT '';
             ALTER TABLE basvurular ADD COLUMN yonetici_notu TEXT NOT NULL DEFAULT '';
             ALTER TABLE basvurular ADD COLUMN teyit TEXT NOT NULL DEFAULT '';
             CREATE TABLE ayarlar (ad TEXT PRIMARY KEY, deger TEXT NOT NULL);
             CREATE TABLE yarismalar (
               id INTEGER PRIMARY KEY,
               yil INTEGER NOT NULL,
               ad TEXT NOT NULL,
               tema TEXT NOT NULL DEFAULT ''
             );
             CREATE TABLE dereceler (
               yarisma_id INTEGER NOT NULL REFERENCES yarismalar(id) ON DELETE CASCADE,
               sira INTEGER NOT NULL,
               takim TEXT NOT NULL,
               oyun TEXT NOT NULL,
               baglanti TEXT NOT NULL DEFAULT '',
               PRIMARY KEY (yarisma_id, sira)
             );
             PRAGMA user_version = 1;
             COMMIT;",
        )?;
    }
    if surum < 2 {
        baglanti.execute_batch(
            "BEGIN;
             ALTER TABLE basvurular ADD COLUMN baglanti_ozeti TEXT NOT NULL DEFAULT '';
             ALTER TABLE basvurular ADD COLUMN haber_karar TEXT NOT NULL DEFAULT '';
             ALTER TABLE basvurular ADD COLUMN haber_hata TEXT NOT NULL DEFAULT '';
             CREATE INDEX basvurular_baglanti ON basvurular(baglanti_ozeti);
             CREATE TABLE dersler (
               id INTEGER PRIMARY KEY,
               sira INTEGER NOT NULL,
               baslik TEXT NOT NULL,
               aciklama TEXT NOT NULL DEFAULT '',
               baglanti TEXT NOT NULL,
               tarih TEXT NOT NULL DEFAULT ''
             );
             CREATE TABLE fotograflar (
               id INTEGER PRIMARY KEY,
               yil INTEGER NOT NULL,
               aciklama TEXT NOT NULL,
               en INTEGER NOT NULL,
               boy INTEGER NOT NULL,
               veri BLOB NOT NULL
             );
             PRAGMA user_version = 2;
             COMMIT;",
        )?;
    }
    baglanti.execute_batch("PRAGMA foreign_keys = ON;")
}

/// Başvuranın göreceği kayıt
pub struct Kayit {
    pub basvuru: Basvuru,
    pub karar: String,
    pub teyit: String,
}

/// Sonucu e-postayla haber verilecek kişi
pub struct Alici {
    pub id: i64,
    pub ad: String,
    pub eposta: String,
    pub karar: String,
    pub baglanti_ozeti: String,
}

pub struct Ders {
    pub sira: i64,
    pub baslik: String,
    pub aciklama: String,
    pub baglanti: String,
    pub tarih: String,
}

pub struct Yarisma {
    pub yil: i64,
    pub ad: String,
    pub tema: String,
    pub dereceler: Vec<Derece>,
}
pub struct Derece {
    pub takim: String,
    pub oyun: String,
    pub baglanti: String,
}

fn basvuru_oku(s: &Row) -> Result<Basvuru> {
    Ok(Basvuru {
        ad: s.get("ad")?,
        eposta: s.get("eposta")?,
        bolum: s.get("bolum")?,
        sinif: s.get("sinif")?,
        gno: s.get("gno")?,
        github: s.get("github")?,
        rol: s.get("rol")?,
        ilgi: s.get("ilgi")?,
        takim: s.get("takim")?,
    })
}

impl Db {
    pub fn ac(yol: &Path) -> Result<Self> {
        Self::kur(Connection::open(yol)?)
    }

    pub fn bellekte() -> Result<Self> {
        Self::kur(Connection::open_in_memory()?)
    }

    fn kur(baglanti: Connection) -> Result<Self> {
        baglanti.execute_batch(
            "PRAGMA journal_mode = WAL;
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
             );",
        )?;
        yukselt(&baglanti)?;
        Ok(Self(Mutex::new(baglanti)))
    }

    fn kilit(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(|z| z.into_inner())
    }

    pub fn ekle(&self, b: &Basvuru, ozet: &str, an: &str) -> Result<Yazma> {
        sonuc(self.kilit().prepare_cached(
            "INSERT INTO basvurular
               (ad, eposta, bolum, sinif, gno, github, rol, ilgi, takim, kod_ozeti, onay_zamani, olusturma, guncelleme)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, ?11)",
        )?.execute(params![b.ad, b.eposta, b.bolum, b.sinif, b.gno, b.github, b.rol, b.ilgi, b.takim, ozet, an]))
    }

    pub fn guncelle(&self, b: &Basvuru, ozet: &str, an: &str) -> Result<Yazma> {
        sonuc(self.kilit().prepare_cached(
            "UPDATE basvurular SET ad = ?1, eposta = ?2, bolum = ?3, sinif = ?4, gno = ?5, github = ?6,
               rol = ?7, ilgi = ?8, takim = ?9, guncelleme = ?11
             WHERE kod_ozeti = ?10",
        )?.execute(params![b.ad, b.eposta, b.bolum, b.sinif, b.gno, b.github, b.rol, b.ilgi, b.takim, ozet, an]))
    }

    pub fn bul(&self, ozet: &str) -> Result<Option<Kayit>> {
        self.kilit()
            .prepare_cached("SELECT * FROM basvurular WHERE kod_ozeti = ?1 OR baglanti_ozeti = ?1")?
            .query_row([ozet], |s| {
                Ok(Kayit {
                    basvuru: basvuru_oku(s)?,
                    karar: s.get("karar")?,
                    teyit: s.get("teyit")?,
                })
            })
            .optional()
    }

    /// Yalnızca kabul edilen başvuru teyit verebilir.
    pub fn teyit_et(&self, ozet: &str, teyit: &str) -> Result<bool> {
        Ok(self.kilit().execute(
            "UPDATE basvurular SET teyit = ?2 WHERE (kod_ozeti = ?1 OR baglanti_ozeti = ?1) AND karar = 'kabul'",
            [ozet, teyit],
        )? > 0)
    }

    // ---- yönetim ----

    pub fn hepsi(&self) -> Result<Vec<Value>> {
        let kilit = self.kilit();
        let mut sorgu = kilit.prepare_cached("SELECT * FROM basvurular ORDER BY id")?;
        let satirlar = sorgu.query_map([], |s| {
            let b = basvuru_oku(s)?;
            let (karar_zamani, guncelleme): (String, String) = (s.get("karar_zamani")?, s.get("guncelleme")?);
            Ok(json!({
                "id": s.get::<_, i64>("id")?, "ad": b.ad, "eposta": b.eposta, "bolum": b.bolum, "sinif": b.sinif,
                "gno": b.gno, "github": b.github, "rol": b.rol, "ilgi": b.ilgi, "takim": b.takim,
                "karar": s.get::<_, String>("karar")?, "not": s.get::<_, String>("yonetici_notu")?,
                "teyit": s.get::<_, String>("teyit")?, "olusturma": s.get::<_, String>("olusturma")?,
                // Başvuran karardan sonra bilgilerini değiştirdiyse yönetici yeniden baksın
                "haberVerildi": s.get::<_, String>("haber_karar")? == s.get::<_, String>("karar")?,
                "haberHata": s.get::<_, String>("haber_hata")?,
                "sonradanDegisti": !karar_zamani.is_empty() && guncelleme > karar_zamani,
            }))
        })?;
        satirlar.collect()
    }

    /// Karar "kabul"den çıkarsa eski teyit de silinir.
    pub fn karar_ver(&self, id: i64, karar: &str, not: &str, an: &str) -> Result<bool> {
        Ok(self.kilit().execute(
            "UPDATE basvurular SET karar = ?2, yonetici_notu = ?3,
               karar_zamani = CASE WHEN ?2 = 'bekliyor' THEN '' ELSE ?4 END,
               teyit = CASE WHEN ?2 = 'kabul' THEN teyit ELSE '' END
             WHERE id = ?1",
            params![id, karar, not, an],
        )? > 0)
    }

    fn ayar(&self, ad: &str) -> Result<Option<String>> {
        self.kilit()
            .query_row("SELECT deger FROM ayarlar WHERE ad = ?1", [ad], |s| {
                s.get(0)
            })
            .optional()
    }

    fn ayar_yaz(&self, ad: &str, deger: &str) -> Result<()> {
        self.kilit().execute(
            "INSERT INTO ayarlar VALUES (?1, ?2) ON CONFLICT(ad) DO UPDATE SET deger = ?2",
            [ad, deger],
        )?;
        Ok(())
    }

    pub fn aciklandi(&self) -> Result<bool> {
        Ok(self.ayar("sonuclar_aciklandi")?.as_deref() == Some("1"))
    }
    pub fn aciklandi_yaz(&self, v: bool) -> Result<()> {
        self.ayar_yaz("sonuclar_aciklandi", if v { "1" } else { "0" })
    }

    /// Yönetici hiç belirlemediyse `None`; "tarih yok" dediyse boş metin.
    pub fn son_basvuru(&self) -> Result<Option<String>> {
        self.ayar("son_basvuru")
    }
    pub fn son_basvuru_yaz(&self, v: &str) -> Result<()> {
        self.ayar_yaz("son_basvuru", v)
    }

    // ---- e-posta ----

    /// Bugünkü kararı henüz haber verilmemiş, `sonra` numarasından büyük ilk kişi
    pub fn siradaki_alici(&self, sonra: i64) -> Result<Option<Alici>> {
        self.kilit()
            .query_row(
                "SELECT id, ad, eposta, karar, baglanti_ozeti FROM basvurular
             WHERE id > ?1 AND karar <> 'bekliyor' AND haber_karar <> karar ORDER BY id LIMIT 1",
                [sonra],
                |s| {
                    Ok(Alici {
                        id: s.get(0)?,
                        ad: s.get(1)?,
                        eposta: s.get(2)?,
                        karar: s.get(3)?,
                        baglanti_ozeti: s.get(4)?,
                    })
                },
            )
            .optional()
    }

    pub fn baglanti_yaz(&self, id: i64, ozet: &str) -> Result<()> {
        self.kilit().execute(
            "UPDATE basvurular SET baglanti_ozeti = ?2 WHERE id = ?1",
            params![id, ozet],
        )?;
        Ok(())
    }

    pub fn haber_yaz(&self, id: i64, karar: &str, hata: &str) -> Result<()> {
        self.kilit().execute(
            "UPDATE basvurular SET haber_hata = ?3, haber_karar = CASE WHEN ?3 = '' THEN ?2 ELSE haber_karar END WHERE id = ?1",
            params![id, karar, hata])?;
        Ok(())
    }

    // ---- dersler ----

    pub fn dersler(&self) -> Result<Vec<Value>> {
        let kilit = self.kilit();
        let mut sorgu = kilit.prepare_cached(
            "SELECT id, sira, baslik, aciklama, baglanti, tarih FROM dersler ORDER BY sira, id",
        )?;
        let satirlar = sorgu.query_map([], |s| {
            Ok(json!({
                "id": s.get::<_, i64>(0)?, "sira": s.get::<_, i64>(1)?, "baslik": s.get::<_, String>(2)?,
                "aciklama": s.get::<_, String>(3)?, "baglanti": s.get::<_, String>(4)?, "tarih": s.get::<_, String>(5)?,
            }))
        })?;
        satirlar.collect()
    }

    pub fn ders_yaz(&self, id: Option<i64>, d: &Ders) -> Result<bool> {
        let kilit = self.kilit();
        let alanlar = params![d.sira, d.baslik, d.aciklama, d.baglanti, d.tarih, id];
        Ok(kilit.execute(if id.is_some() {
            "UPDATE dersler SET sira = ?1, baslik = ?2, aciklama = ?3, baglanti = ?4, tarih = ?5 WHERE id = ?6"
        } else {
            "INSERT INTO dersler (sira, baslik, aciklama, baglanti, tarih, id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)"
        }, alanlar)? > 0)
    }

    pub fn ders_sil(&self, id: i64) -> Result<bool> {
        Ok(self
            .kilit()
            .execute("DELETE FROM dersler WHERE id = ?1", [id])?
            > 0)
    }

    // ---- fotoğraflar ----

    pub fn fotograflar(&self) -> Result<Vec<Value>> {
        let kilit = self.kilit();
        let mut sorgu = kilit.prepare_cached(
            "SELECT id, yil, aciklama, en, boy FROM fotograflar ORDER BY yil DESC, id",
        )?;
        let satirlar = sorgu.query_map([], |s| {
            Ok(json!({
                "id": s.get::<_, i64>(0)?, "yil": s.get::<_, i64>(1)?, "aciklama": s.get::<_, String>(2)?,
                "en": s.get::<_, i64>(3)?, "boy": s.get::<_, i64>(4)?,
            }))
        })?;
        satirlar.collect()
    }

    pub fn fotograf(&self, id: i64) -> Result<Option<Vec<u8>>> {
        self.kilit()
            .query_row("SELECT veri FROM fotograflar WHERE id = ?1", [id], |s| {
                s.get(0)
            })
            .optional()
    }

    pub fn fotograf_ekle(
        &self,
        yil: i64,
        aciklama: &str,
        (en, boy): (u16, u16),
        veri: &[u8],
    ) -> Result<()> {
        self.kilit().execute(
            "INSERT INTO fotograflar (yil, aciklama, en, boy, veri) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![yil, aciklama, en, boy, veri],
        )?;
        Ok(())
    }

    pub fn fotograf_guncelle(&self, id: i64, yil: i64, aciklama: &str) -> Result<bool> {
        Ok(self.kilit().execute(
            "UPDATE fotograflar SET yil = ?2, aciklama = ?3 WHERE id = ?1",
            params![id, yil, aciklama],
        )? > 0)
    }

    pub fn fotograf_sil(&self, id: i64) -> Result<bool> {
        Ok(self
            .kilit()
            .execute("DELETE FROM fotograflar WHERE id = ?1", [id])?
            > 0)
    }

    // ---- geçmiş yarışmalar ----

    pub fn arsiv(&self) -> Result<Vec<Value>> {
        let kilit = self.kilit();
        let mut derece_sorgu = kilit.prepare_cached(
            "SELECT sira, takim, oyun, baglanti FROM dereceler WHERE yarisma_id = ?1 ORDER BY sira",
        )?;
        let mut sorgu = kilit.prepare_cached(
            "SELECT id, yil, ad, tema FROM yarismalar ORDER BY yil DESC, id DESC",
        )?;
        let mut satirlar = sorgu.query([])?;
        let mut liste = Vec::new();
        while let Some(s) = satirlar.next()? {
            let id: i64 = s.get(0)?;
            let dereceler = derece_sorgu
                .query_map([id], |d| {
                    Ok(json!({
                        "sira": d.get::<_, i64>(0)?, "takim": d.get::<_, String>(1)?,
                        "oyun": d.get::<_, String>(2)?, "baglanti": d.get::<_, String>(3)?,
                    }))
                })?
                .collect::<Result<Vec<_>>>()?;
            liste.push(json!({
                "id": id, "yil": s.get::<_, i64>(1)?, "ad": s.get::<_, String>(2)?,
                "tema": s.get::<_, String>(3)?, "dereceler": dereceler,
            }));
        }
        Ok(liste)
    }

    /// `id` yoksa yeni yarışma ekler, varsa derecelerini yenisiyle değiştirir.
    pub fn yarisma_yaz(&self, id: Option<i64>, y: &Yarisma) -> Result<bool> {
        let mut kilit = self.kilit();
        let islem = kilit.transaction()?;
        let id = match id {
            None => {
                islem.execute(
                    "INSERT INTO yarismalar (yil, ad, tema) VALUES (?1, ?2, ?3)",
                    params![y.yil, y.ad, y.tema],
                )?;
                islem.last_insert_rowid()
            }
            Some(id) => {
                let n = islem.execute(
                    "UPDATE yarismalar SET yil = ?2, ad = ?3, tema = ?4 WHERE id = ?1",
                    params![id, y.yil, y.ad, y.tema],
                )?;
                if n == 0 {
                    return Ok(false);
                }
                islem.execute("DELETE FROM dereceler WHERE yarisma_id = ?1", [id])?;
                id
            }
        };
        for (sira, d) in (1i64..).zip(&y.dereceler) {
            islem.execute(
                "INSERT INTO dereceler VALUES (?1, ?2, ?3, ?4, ?5)",
                params![id, sira, d.takim, d.oyun, d.baglanti],
            )?;
        }
        islem.commit()?;
        Ok(true)
    }

    pub fn yarisma_sil(&self, id: i64) -> Result<bool> {
        Ok(self
            .kilit()
            .execute("DELETE FROM yarismalar WHERE id = ?1", [id])?
            > 0)
    }
}
