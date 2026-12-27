//! Online dersler ve etkinlik fotoğrafları

use crate::{
    Durum, Hata, Paylasilan,
    db::{Db, Ders},
    dogrula::metin,
    govde_oku, vt,
    yonetim::{BULUNAMADI, hatali},
};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

const EN_BUYUK_FOTO: usize = 4 * 1024 * 1024;

pub fn herkese_acik() -> Router<Arc<Durum>> {
    Router::new()
        .route("/api/dersler", get(dersler))
        .route("/api/fotograflar", get(fotograflar))
        .route("/fotograf/{id}", get(fotograf))
}

/// Yönetici girişi `yonetim::yollar` içinde denetlenir.
pub fn yonetici() -> Router<Arc<Durum>> {
    Router::new()
        .route("/api/yonetim/dersler", post(ders_ekle))
        .route(
            "/api/yonetim/dersler/{id}",
            put(ders_guncelle).delete(ders_sil),
        )
        .route(
            "/api/yonetim/fotograflar/{id}",
            put(foto_guncelle).delete(foto_sil),
        )
        .route(
            "/api/yonetim/fotograflar",
            post(foto_ekle).layer(DefaultBodyLimit::max(EN_BUYUK_FOTO)),
        )
}

fn tamam(oldu: bool) -> Result<Json<Value>, Hata> {
    if oldu {
        Ok(Json(json!({ "tamam": true })))
    } else {
        Err(BULUNAMADI)
    }
}

// ---- dersler ----

async fn dersler(State(d): Paylasilan) -> Result<Json<Value>, Hata> {
    Ok(Json(vt(&d, Db::dersler).await?.into()))
}

fn ders_oku(govde: &[u8]) -> Result<Ders, Hata> {
    let g = govde_oku(govde)?;
    let sira = g["sira"]
        .as_i64()
        .filter(|s| (1..=999).contains(s))
        .ok_or(hatali("Sıra 1 ile 999 arasında olmalı."))?;
    let ders = Ders {
        sira,
        baslik: metin(&g, "baslik"),
        aciklama: metin(&g, "aciklama"),
        baglanti: metin(&g, "baglanti"),
        tarih: metin(&g, "tarih"),
    };
    if ders.baslik.is_empty() {
        return Err(hatali("Dersin adını yaz."));
    }
    if !(ders.baglanti.starts_with("https://") || ders.baglanti.starts_with("http://")) {
        return Err(hatali("Ders bağlantısı https:// ile başlamalı."));
    }
    if !ders.tarih.is_empty() && OffsetDateTime::parse(&ders.tarih, &Rfc3339).is_err() {
        return Err(hatali("Ders tarihi okunamadı."));
    }
    let uzun = |s: &str, n| s.chars().count() > n;
    if uzun(&ders.baslik, 100) || uzun(&ders.aciklama, 400) || uzun(&ders.baglanti, 300) {
        return Err(hatali("Bazı yazılar çok uzun. Kısaltıp yeniden dene."));
    }
    Ok(ders)
}

async fn ders_ekle(State(d): Paylasilan, govde: Bytes) -> Result<Json<Value>, Hata> {
    let ders = ders_oku(&govde)?;
    tamam(vt(&d, move |db| db.ders_yaz(None, &ders)).await?)
}
async fn ders_guncelle(
    State(d): Paylasilan,
    Path(id): Path<i64>,
    govde: Bytes,
) -> Result<Json<Value>, Hata> {
    let ders = ders_oku(&govde)?;
    tamam(vt(&d, move |db| db.ders_yaz(Some(id), &ders)).await?)
}
async fn ders_sil(State(d): Paylasilan, Path(id): Path<i64>) -> Result<Json<Value>, Hata> {
    tamam(vt(&d, move |db| db.ders_sil(id)).await?)
}

// ---- fotoğraflar ----

async fn fotograflar(State(d): Paylasilan) -> Result<Json<Value>, Hata> {
    Ok(Json(vt(&d, Db::fotograflar).await?.into()))
}

async fn fotograf(State(d): Paylasilan, Path(id): Path<i64>) -> Result<Response, Hata> {
    let veri = vt(&d, move |db| db.fotograf(id)).await?;
    let veri = veri.ok_or(Hata::Mesaj(StatusCode::NOT_FOUND, "Fotoğraf bulunamadı."))?;
    // Silinen fotoğraf tarayıcılarda uzun süre kalmasın diye süre bir saat.
    let basliklar = [
        (header::CONTENT_TYPE, "image/jpeg"),
        (header::CACHE_CONTROL, "public, max-age=3600"),
    ];
    Ok((basliklar, veri).into_response())
}

/// JPEG olup olmadığını denetler, boyutunu başlığından okur.
fn jpeg_boyutu(v: &[u8]) -> Option<(u16, u16)> {
    if !v.starts_with(&[0xFF, 0xD8, 0xFF]) || !v.ends_with(&[0xFF, 0xD9]) {
        return None;
    }
    let mut i = 2;
    while let [0xFF, tur, u1, u2, ..] = *v.get(i..)? {
        let uzunluk = usize::from(u16::from_be_bytes([u1, u2]));
        // SOF0..SOF15; C4, C8 ve CC çerçeve başlığı değildir
        if (0xC0..=0xCF).contains(&tur) && ![0xC4, 0xC8, 0xCC].contains(&tur) {
            let b = v.get(i + 5..i + 9)?;
            let (boy, en) = (
                u16::from_be_bytes([b[0], b[1]]),
                u16::from_be_bytes([b[2], b[3]]),
            );
            return (en > 0 && boy > 0).then_some((en, boy));
        }
        if uzunluk < 2 || tur == 0xDA {
            return None;
        }
        i += 2 + uzunluk;
    }
    None
}

#[derive(Deserialize)]
struct FotoBilgi {
    yil: i64,
    #[serde(default)]
    aciklama: String,
}

impl FotoBilgi {
    fn dogrula(self) -> Result<(i64, String), Hata> {
        let aciklama = self
            .aciklama
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if !(1990..=2100).contains(&self.yil) {
            return Err(hatali("Yılı dört haneli yaz."));
        }
        if aciklama.is_empty() || aciklama.chars().count() > 200 {
            return Err(hatali("Fotoğrafta ne olduğunu yaz, en fazla 200 karakter."));
        }
        Ok((self.yil, aciklama))
    }
}

async fn foto_ekle(
    State(d): Paylasilan,
    Query(b): Query<FotoBilgi>,
    govde: Bytes,
) -> Result<Json<Value>, Hata> {
    let (yil, aciklama) = b.dogrula()?;
    let boyut = jpeg_boyutu(&govde).ok_or(hatali("Fotoğraf JPEG biçiminde olmalı."))?;
    vt(&d, move |db| {
        db.fotograf_ekle(yil, &aciklama, boyut, &govde)
    })
    .await?;
    tamam(true)
}
async fn foto_guncelle(
    State(d): Paylasilan,
    Path(id): Path<i64>,
    govde: Bytes,
) -> Result<Json<Value>, Hata> {
    let b: FotoBilgi =
        serde_json::from_slice(&govde).map_err(|_| hatali("Yılı dört haneli yaz."))?;
    let (yil, aciklama) = b.dogrula()?;
    tamam(vt(&d, move |db| db.fotograf_guncelle(id, yil, &aciklama)).await?)
}
async fn foto_sil(State(d): Paylasilan, Path(id): Path<i64>) -> Result<Json<Value>, Hata> {
    tamam(vt(&d, move |db| db.fotograf_sil(id)).await?)
}

#[cfg(test)]
mod testler {
    use super::jpeg_boyutu;

    #[test]
    fn jpeg() {
        let v = [
            0xFF, 0xD8, 0xFF, 0xE0, 0, 4, 1, 1, 0xFF, 0xC0, 0, 11, 8, 0, 20, 0, 30, 1, 1, 0x11, 0,
            0xFF, 0xD9,
        ];
        assert_eq!(jpeg_boyutu(&v), Some((30, 20)));
        for v in [
            &b""[..],
            b"<svg>",
            b"\x89PNG",
            &v[..12],
            &[0xFF, 0xD8, 0xFF, 0xD9],
            &[0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0xFF, 0xD9],
        ] {
            assert_eq!(jpeg_boyutu(v), None);
        }
    }
}
