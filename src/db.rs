//! SQLite katmanı. Bütün sorgular parametrelidir.

use crate::dogrula::Basvuru;
use rusqlite::{Connection, OptionalExtension, Result, params};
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

    pub fn bul(&self, ozet: &str) -> Result<Option<Basvuru>> {
        self.kilit().prepare_cached(
            "SELECT ad, eposta, bolum, sinif, gno, github, rol, ilgi, takim FROM basvurular WHERE kod_ozeti = ?1",
        )?.query_row([ozet], |s| {
            Ok(Basvuru {
                ad: s.get(0)?,
                eposta: s.get(1)?,
                bolum: s.get(2)?,
                sinif: s.get(3)?,
                gno: s.get(4)?,
                github: s.get(5)?,
                rol: s.get(6)?,
                ilgi: s.get(7)?,
                takim: s.get(8)?,
            })
        }).optional()
    }
}
