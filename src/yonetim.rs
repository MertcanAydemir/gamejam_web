//! Yönetici girişi, başvuru değerlendirme, sonuç açıklama ve yarışma arşivi.

use crate::{
    COK_DENEME, Durum, Hata, OKUNAMADI, Paylasilan,
    db::{Derece, Yarisma},
    dogrula::metin,
    govde_oku, iso, istek_ip,
    sinir::Sinir,
    vt,
};
use axum::{
    Json, Router,
    body::{Bytes, to_bytes},
    extract::{DefaultBodyLimit, Path, Request, State},
    http::{HeaderMap, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, atomic::Ordering},
    time::{Duration, Instant},
};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

const OTURUM_SURESI: Duration = Duration::from_secs(8 * 60 * 60);
const CEREZ: &str = "playbaun_yonetim";
type Ozet = [u8; 32];

/// Oturumlar bellekte durur: sunucu yeniden başlayınca yeniden giriş gerekir.
pub struct Oturumlar {
    acik: Mutex<HashMap<Ozet, Instant>>,
    giris_siniri: Sinir,
}

fn ozet(v: &str) -> Ozet {
    Sha256::digest(v).into()
}

impl Oturumlar {
    pub fn yeni() -> Self {
        Self {
            acik: Mutex::default(),
            giris_siniri: Sinir::yeni(10),
        }
    }
    fn ac(&self) -> String {
        let anahtar: String = rand::random::<[u8; 32]>()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        let mut acik = self.acik.lock().unwrap_or_else(|z| z.into_inner());
        acik.retain(|_, bas| bas.elapsed() < OTURUM_SURESI);
        acik.insert(ozet(&anahtar), Instant::now());
        anahtar
    }
    fn gecerli(&self, anahtar: &str) -> bool {
        let acik = self.acik.lock().unwrap_or_else(|z| z.into_inner());
        acik.get(&ozet(anahtar))
            .is_some_and(|bas| bas.elapsed() < OTURUM_SURESI)
    }
    fn kapat(&self, anahtar: &str) {
        self.acik
            .lock()
            .unwrap_or_else(|z| z.into_inner())
            .remove(&ozet(anahtar));
    }
}

pub fn yollar(durum: &Arc<Durum>) -> Router<Arc<Durum>> {
    Router::new()
        .route("/api/yonetim/basvurular", get(basvurular))
        .route("/api/yonetim/basvurular/{id}", put(karar))
        .route("/api/yonetim/basvurular.csv", get(csv))
        .route("/api/yonetim/sonuclar", put(sonuclar))
        .route("/api/yonetim/arsiv", post(yarisma_ekle))
        .route(
            "/api/yonetim/arsiv/{id}",
            put(yarisma_guncelle).delete(yarisma_sil),
        )
        .route("/api/yonetim/son-basvuru", put(son_basvuru))
        .route("/api/yonetim/eposta", post(eposta_gonder))
        .merge(crate::icerik::yonetici())
        .route("/api/yonetim/cikis", post(cikis))
        .layer(middleware::from_fn_with_state(
            durum.clone(),
            yonetici_olmali,
        ))
        .route("/api/yonetim/giris", post(giris))
        .layer(DefaultBodyLimit::max(32 * 1024))
}

// ---- oturum ----

fn cerezdeki(basliklar: &HeaderMap) -> &str {
    basliklar
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .find_map(|c| c.trim().strip_prefix(CEREZ)?.strip_prefix('='))
        .unwrap_or_default()
}

fn cerez(d: &Durum, basliklar: &HeaderMap, deger: &str, saniye: u64) -> String {
    let https = d.ayar.vekil > 0
        && basliklar
            .get("x-forwarded-proto")
            .is_some_and(|v| v == "https");
    let guvenli = if https { "; Secure" } else { "" };
    format!(
        "{CEREZ}={deger}; Path=/api/yonetim; HttpOnly; SameSite=Strict; Max-Age={saniye}{guvenli}"
    )
}

/// Değiştiren isteklerde özel başlık da aranır; başka bir site bunu gönderemez.
async fn yonetici_olmali(State(d): Paylasilan, istek: Request, sonraki: Next) -> Response {
    let b = istek.headers();
    if !d.oturumlar.gecerli(cerezdeki(b)) {
        return Hata::Mesaj(
            StatusCode::UNAUTHORIZED,
            "Oturumun kapalı. Yeniden giriş yap.",
        )
        .into_response();
    }
    if istek.method() != Method::GET && !b.contains_key("x-yonetim") {
        return Hata::Mesaj(StatusCode::FORBIDDEN, "İstek reddedildi.").into_response();
    }
    sonraki.run(istek).await
}

async fn giris(State(d): Paylasilan, istek: Request) -> Result<Response, Hata> {
    let Some(sifre) = &d.ayar.yonetici_sifresi else {
        return Err(Hata::Mesaj(
            StatusCode::SERVICE_UNAVAILABLE,
            "Yönetici sayfası kapalı. .env dosyasına YONETICI_SIFRESI yazıp sunucuyu yeniden başlat.",
        ));
    };
    if !d.oturumlar.giris_siniri.izin(istek_ip(&d, &istek)) {
        return Err(COK_DENEME);
    }
    let (parca, govde) = istek.into_parts();
    let govde = to_bytes(govde, 4096).await.map_err(|_| OKUNAMADI)?;
    let girilen = govde_oku(&govde)?["sifre"]
        .as_str()
        .map(ozet)
        .ok_or(OKUNAMADI)?;
    // Özetler karşılaştırılır; süre farkı şifre hakkında bilgi vermez.
    if girilen != ozet(sifre) {
        return Err(Hata::Mesaj(StatusCode::FORBIDDEN, "Şifre yanlış."));
    }
    let c = cerez(
        &d,
        &parca.headers,
        &d.oturumlar.ac(),
        OTURUM_SURESI.as_secs(),
    );
    Ok(([(header::SET_COOKIE, c)], Json(json!({ "tamam": true }))).into_response())
}

async fn cikis(State(d): Paylasilan, basliklar: HeaderMap) -> Response {
    d.oturumlar.kapat(cerezdeki(&basliklar));
    (
        [(header::SET_COOKIE, cerez(&d, &basliklar, "", 0))],
        Json(json!({ "tamam": true })),
    )
        .into_response()
}

// ---- başvurular ----

pub(crate) const BULUNAMADI: Hata =
    Hata::Mesaj(StatusCode::NOT_FOUND, "Kayıt bulunamadı. Sayfayı yenile.");
pub(crate) fn hatali(mesaj: &'static str) -> Hata {
    Hata::Mesaj(StatusCode::UNPROCESSABLE_ENTITY, mesaj)
}

async fn basvurular(State(d): Paylasilan) -> Result<Json<Value>, Hata> {
    let liste = vt(&d, |db| db.hepsi()).await?;
    Ok(Json(json!({ "aciklandi": d.aciklandi(), "acik": d.acik(),
        "sonBasvuru": d.son_basvuru().map(iso),
        "epostaAcik": d.ayar.eposta.is_some(),
        "gonderiliyor": d.gonderiliyor.load(Ordering::SeqCst), "basvurular": liste })))
}

async fn eposta_gonder(State(d): Paylasilan) -> Result<Json<Value>, Hata> {
    if d.ayar.eposta.is_none() {
        return Err(hatali(
            "E-posta ayarları eksik. .env dosyasındaki SMTP satırlarını doldur.",
        ));
    }
    if !d.aciklandi() {
        return Err(hatali("Önce sonuçları açıkla."));
    }
    if !crate::eposta::baslat(&d) {
        return Err(Hata::Mesaj(StatusCode::CONFLICT, "Gönderim zaten sürüyor."));
    }
    Ok(Json(json!({ "tamam": true })))
}

async fn karar(
    State(d): Paylasilan,
    Path(id): Path<i64>,
    govde: Bytes,
) -> Result<Json<Value>, Hata> {
    let girdi = govde_oku(&govde)?;
    let karar = metin(&girdi, "karar");
    if !["bekliyor", "kabul", "yedek", "ret"].contains(&karar.as_str()) {
        return Err(hatali("Geçersiz karar."));
    }
    let not = girdi["not"].as_str().unwrap_or_default().trim().to_owned();
    if not.chars().count() > 1000 {
        return Err(hatali("Not en fazla 1000 karakter olabilir."));
    }
    let an = d.an();
    if !vt(&d, move |db| db.karar_ver(id, &karar, &not, &an)).await? {
        return Err(BULUNAMADI);
    }
    Ok(Json(json!({ "tamam": true })))
}

async fn sonuclar(State(d): Paylasilan, govde: Bytes) -> Result<Json<Value>, Hata> {
    let v = govde_oku(&govde)?["aciklandi"].as_bool().ok_or(OKUNAMADI)?;
    vt(&d, move |db| db.aciklandi_yaz(v)).await?;
    d.aciklandi.store(v, Ordering::SeqCst);
    Ok(Json(json!({ "aciklandi": v })))
}

/// Boş tarih, başvuruların süresiz açık kalması demektir.
async fn son_basvuru(State(d): Paylasilan, govde: Bytes) -> Result<Json<Value>, Hata> {
    let girdi = govde_oku(&govde)?;
    let tarih = match girdi["tarih"].as_str().ok_or(OKUNAMADI)? {
        "" => None,
        v => Some(
            OffsetDateTime::parse(v, &Rfc3339)
                .map_err(|_| hatali("Tarih okunamadı. Gün ve saati birlikte seç."))?,
        ),
    };
    let metin = tarih.map(iso).unwrap_or_default();
    vt(&d, move |db| db.son_basvuru_yaz(&metin)).await?;
    *d.son_basvuru.lock().unwrap_or_else(|z| z.into_inner()) = tarih;
    Ok(Json(json!({ "tamam": true })))
}

/// Türkçe Excel'in doğrudan açabildiği biçim: noktalı virgül ayraç, ondalık virgül.
async fn csv(State(d): Paylasilan) -> Result<Response, Hata> {
    const BASLIKLAR: [(&str, &str); 14] = [
        ("Ad soyad", "ad"),
        ("E-posta", "eposta"),
        ("Bölüm", "bolum"),
        ("Sınıf", "sinif"),
        ("GNO", "gno"),
        ("GitHub", "github"),
        ("Rol", "rol"),
        ("Sevdiği oyunlar", "ilgi"),
        ("Takım kodu", "takim"),
        ("Karar", "karar"),
        ("Teyit", "teyit"),
        ("Not", "not"),
        ("Başvuru zamanı", "olusturma"),
        ("No", "id"),
    ];
    let mut metin = String::from("\u{feff}");
    metin.push_str(&BASLIKLAR.map(|b| b.0).join(";"));
    for satir in vt(&d, |db| db.hepsi()).await? {
        let hucreler = BASLIKLAR.map(|(_, ad)| match &satir[ad] {
            Value::String(s) => csv_hucre(s),
            sayi => sayi.to_string().replace('.', ","),
        });
        metin.push_str("\r\n");
        metin.push_str(&hucreler.join(";"));
    }
    Ok((
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"basvurular.csv\"",
            ),
        ],
        metin,
    )
        .into_response())
}

/// Excel formül sanmasın diye =, +, -, @ ile başlayan metnin önüne kesme konur.
fn csv_hucre(s: &str) -> String {
    let on = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        "'"
    } else {
        ""
    };
    format!("\"{on}{}\"", s.replace('"', "\"\""))
}

// ---- geçmiş yarışmalar ----

fn yarisma_oku(govde: &[u8]) -> Result<Yarisma, Hata> {
    let g = govde_oku(govde)?;
    let yil = g["yil"]
        .as_i64()
        .filter(|y| (1990..=2100).contains(y))
        .ok_or(hatali("Yılı dört haneli yaz."))?;
    let (ad, tema) = (metin(&g, "ad"), metin(&g, "tema"));
    if ad.is_empty() {
        return Err(hatali("Yarışmanın adını yaz."));
    }
    let mut dereceler = Vec::new();
    for d in g["dereceler"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let d = Derece {
            takim: metin(d, "takim"),
            oyun: metin(d, "oyun"),
            baglanti: metin(d, "baglanti"),
        };
        if d.takim.is_empty() || d.oyun.is_empty() {
            return Err(hatali("Her derecenin takım ve oyun adını yaz."));
        }
        if !(d.baglanti.is_empty()
            || d.baglanti.starts_with("https://")
            || d.baglanti.starts_with("http://"))
        {
            return Err(hatali("Oyun bağlantısı https:// ile başlamalı."));
        }
        dereceler.push(d);
    }
    if dereceler.is_empty() || dereceler.len() > 10 {
        return Err(hatali("1 ile 10 arasında derece ekle."));
    }
    let uzun = |s: &String, n| s.chars().count() > n;
    if uzun(&ad, 80)
        || uzun(&tema, 120)
        || dereceler
            .iter()
            .any(|d| uzun(&d.takim, 80) || uzun(&d.oyun, 80) || uzun(&d.baglanti, 300))
    {
        return Err(hatali("Bazı yazılar çok uzun. Kısaltıp yeniden dene."));
    }
    Ok(Yarisma {
        yil,
        ad,
        tema,
        dereceler,
    })
}

async fn yarisma_ekle(State(d): Paylasilan, govde: Bytes) -> Result<Json<Value>, Hata> {
    let y = yarisma_oku(&govde)?;
    vt(&d, move |db| db.yarisma_yaz(None, &y)).await?;
    Ok(Json(json!({ "tamam": true })))
}

async fn yarisma_guncelle(
    State(d): Paylasilan,
    Path(id): Path<i64>,
    govde: Bytes,
) -> Result<Json<Value>, Hata> {
    let y = yarisma_oku(&govde)?;
    if !vt(&d, move |db| db.yarisma_yaz(Some(id), &y)).await? {
        return Err(BULUNAMADI);
    }
    Ok(Json(json!({ "tamam": true })))
}

async fn yarisma_sil(State(d): Paylasilan, Path(id): Path<i64>) -> Result<Json<Value>, Hata> {
    if !vt(&d, move |db| db.yarisma_sil(id)).await? {
        return Err(BULUNAMADI);
    }
    Ok(Json(json!({ "tamam": true })))
}

#[cfg(test)]
mod testler {
    #[test]
    fn csv_formul_calistirmaz() {
        assert_eq!(super::csv_hucre("=1+1"), "\"'=1+1\"");
        assert_eq!(super::csv_hucre("a\"b;c"), "\"a\"\"b;c\"");
    }
}
