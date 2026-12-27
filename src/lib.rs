pub mod db;
pub mod dogrula;
mod sinir;

use axum::{
    Json, Router,
    body::Bytes,
    extract::{ConnectInfo, DefaultBodyLimit, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use db::{Db, Yazma};
use dogrula::{Basvuru, dogrula};
use rust_embed::RustEmbed;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sinir::Sinir;
use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr},
    sync::Arc,
};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

/// `public/` klasörü derlenen programın içine gömülür; geliştirirken diskten okunur.
#[derive(RustEmbed)]
#[folder = "public/"]
struct Dosyalar;

pub struct Ayar {
    pub db: Db,
    pub son_basvuru: Option<OffsetDateTime>,
    /// Sitenin önündeki ters vekil sayısı
    pub vekil: usize,
    /// 15 dakikada IP başına istek. Kampüste çok kişi aynı IP'yi paylaşır, dar tutma.
    pub limit: u32,
    pub simdi: fn() -> OffsetDateTime,
}

struct Durum {
    ayar: Ayar,
    sinir: Sinir,
}
type Paylasilan = State<Arc<Durum>>;

impl Durum {
    fn acik(&self) -> bool {
        self.ayar
            .son_basvuru
            .is_none_or(|son| (self.ayar.simdi)() < son)
    }
    fn an(&self) -> String {
        iso((self.ayar.simdi)())
    }
}

pub fn uygulama(ayar: Ayar) -> Router {
    let durum = Arc::new(Durum {
        sinir: Sinir::yeni(ayar.limit),
        ayar,
    });
    let basvuru = Router::new()
        .route("/api/basvurular", post(ekle))
        .route("/api/basvurular/benim", get(bul).put(guncelle))
        .layer(DefaultBodyLimit::max(10 * 1024))
        .layer(middleware::from_fn_with_state(durum.clone(), sinirla));
    Router::new()
        .route("/api/jam", get(jam))
        .merge(basvuru)
        .fallback(dosya)
        .layer(middleware::from_fn(guvenlik))
        .with_state(durum)
}

// ---- hatalar ----

enum Hata {
    Mesaj(StatusCode, &'static str),
    Alanlar(StatusCode, &'static str, Value),
    Sunucu(String),
}

const KAPANDI: Hata = Hata::Mesaj(
    StatusCode::FORBIDDEN,
    "Başvuru süresi doldu. Kayıtlar artık değiştirilemiyor.",
);
const KOD_YOK: Hata = Hata::Mesaj(
    StatusCode::NOT_FOUND,
    "Bu kodla bir kayıt bulunamadı. Kodu kontrol et.",
);

impl From<rusqlite::Error> for Hata {
    fn from(e: rusqlite::Error) -> Self {
        Hata::Sunucu(e.to_string())
    }
}
impl From<tokio::task::JoinError> for Hata {
    fn from(e: tokio::task::JoinError) -> Self {
        Hata::Sunucu(e.to_string())
    }
}
impl IntoResponse for Hata {
    fn into_response(self) -> Response {
        match self {
            Hata::Mesaj(kod, mesaj) => (kod, Json(json!({ "mesaj": mesaj }))).into_response(),
            Hata::Alanlar(kod, mesaj, hatalar) => {
                (kod, Json(json!({ "mesaj": mesaj, "hatalar": hatalar }))).into_response()
            }
            Hata::Sunucu(ayrinti) => {
                eprintln!("sunucu hatası: {ayrinti}"); // ayrıntı kullanıcıya gitmez
                let mesaj = "Sunucuda bir sorun oluştu. Biraz sonra yeniden dene.";
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({ "mesaj": mesaj })),
                )
                    .into_response()
            }
        }
    }
}

// ---- API ----

async fn jam(State(d): Paylasilan) -> Json<Value> {
    Json(json!({
        "acik": d.acik(),
        "sonBasvuru": d.ayar.son_basvuru.map(iso),
        "sunucuSaati": d.an(),
    }))
}

async fn ekle(State(d): Paylasilan, govde: Bytes) -> Result<Response, Hata> {
    let basvuru = oku(&d, &govde)?;
    let kod = kod_uret();
    let ozet = kod_ozeti(&kod);
    match tokio::task::spawn_blocking(move || d.ayar.db.ekle(&basvuru, &ozet, &d.an())).await?? {
        Yazma::Tamam => Ok((StatusCode::CREATED, Json(json!({ "kod": kod }))).into_response()),
        Yazma::EpostaVar => Err(eposta_var()),
        Yazma::KayitYok => Err(Hata::Sunucu("ekleme satır yazmadı".into())),
    }
}

async fn guncelle(
    State(d): Paylasilan,
    basliklar: HeaderMap,
    govde: Bytes,
) -> Result<Json<Value>, Hata> {
    let basvuru = oku(&d, &govde)?;
    let ozet = basliktaki_kod(&basliklar);
    match tokio::task::spawn_blocking(move || d.ayar.db.guncelle(&basvuru, &ozet, &d.an()))
        .await??
    {
        Yazma::Tamam => Ok(Json(json!({ "tamam": true }))),
        Yazma::EpostaVar => Err(eposta_var()),
        Yazma::KayitYok => Err(KOD_YOK),
    }
}

async fn bul(State(d): Paylasilan, basliklar: HeaderMap) -> Result<Json<Value>, Hata> {
    let ozet = basliktaki_kod(&basliklar);
    let acik = d.acik();
    let b = tokio::task::spawn_blocking(move || d.ayar.db.bul(&ozet))
        .await??
        .ok_or(KOD_YOK)?;
    Ok(Json(json!({
        "acik": acik,
        "kayit": {
            "ad": b.ad, "eposta": b.eposta, "bolum": b.bolum, "sinif": b.sinif, "gno": b.gno.to_string(),
            "github": b.github, "rol": b.rol, "ilgi": b.ilgi, "takim": b.takim,
        },
    })))
}

fn oku(d: &Durum, govde: &[u8]) -> Result<Basvuru, Hata> {
    if !d.acik() {
        return Err(KAPANDI);
    }
    let girdi: Value = serde_json::from_slice(govde)
        .map_err(|_| Hata::Mesaj(StatusCode::BAD_REQUEST, "İstek okunamadı."))?;
    dogrula(&girdi).map_err(|h| {
        Hata::Alanlar(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Bazı bilgiler eksik ya da hatalı.",
            h.into(),
        )
    })
}

fn eposta_var() -> Hata {
    Hata::Alanlar(
        StatusCode::CONFLICT,
        "Bu e-postayla bir kayıt var. Değiştirmek için kayıt kodunu kullan.",
        json!({ "eposta": "Bu e-postayla bir kayıt var." }),
    )
}

// ---- kayıt kodu ----

/// ABCD-EFGH-JKLM biçiminde, 60 bitlik rastgele kod. Karışan I, O, 0 ve 1 yok.
fn kod_uret() -> String {
    const HARFLER: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut kod = String::with_capacity(14);
    for (i, bayt) in rand::random::<[u8; 12]>().into_iter().enumerate() {
        if i > 0 && i % 4 == 0 {
            kod.push('-');
        }
        kod.push(HARFLER[usize::from(bayt & 31)] as char);
    }
    kod
}

/// Kodun kendisi saklanmaz, yalnızca bu özet saklanır.
fn kod_ozeti(kod: &str) -> String {
    let sade: String = kod
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| c.to_ascii_uppercase())
        .collect();
    Sha256::digest(sade)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn basliktaki_kod(basliklar: &HeaderMap) -> String {
    kod_ozeti(
        basliklar
            .get("x-kayit-kodu")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default(),
    )
}

fn iso(an: OffsetDateTime) -> String {
    let an = an.to_offset(time::UtcOffset::UTC);
    let an = an.replace_millisecond(an.millisecond()).unwrap_or(an);
    an.format(&Rfc3339).unwrap_or_default()
}

// ---- ara katmanlar ----

async fn sinirla(State(d): Paylasilan, istek: Request, sonraki: Next) -> Response {
    let baglanan = istek
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED), |c| c.0.ip());
    if d.sinir
        .izin(istemci_ip(istek.headers(), baglanan, d.ayar.vekil))
    {
        return sonraki.run(istek).await;
    }
    Hata::Mesaj(
        StatusCode::TOO_MANY_REQUESTS,
        "Çok fazla deneme yapıldı. 15 dakika sonra yeniden dene.",
    )
    .into_response()
}

/// Yalnızca güvenilen vekillerin eklediği adreslere bakar; istemcinin yazdığı sahte adresler sayılmaz.
fn istemci_ip(basliklar: &HeaderMap, baglanan: IpAddr, vekil: usize) -> IpAddr {
    if vekil == 0 {
        return baglanan;
    }
    let adresler: Vec<&str> = basliklar
        .get_all("x-forwarded-for")
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(','))
        .map(str::trim)
        .collect();
    adresler
        .iter()
        .rev()
        .nth(vekil - 1)
        .or(adresler.first())
        .and_then(|a| a.parse().ok())
        .unwrap_or(baglanan)
}

async fn guvenlik(istek: Request, sonraki: Next) -> Response {
    let api = istek.uri().path().starts_with("/api/");
    let mut cevap = sonraki.run(istek).await;
    let b = cevap.headers_mut();
    for (ad, deger) in [
        (
            header::CONTENT_SECURITY_POLICY,
            "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
        ),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::X_FRAME_OPTIONS, "SAMEORIGIN"),
        (header::REFERRER_POLICY, "no-referrer"),
    ] {
        b.insert(ad, HeaderValue::from_static(deger));
    }
    if api {
        b.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    cevap
}

// ---- site dosyaları ----

async fn dosya(yontem: Method, adres: Uri, basliklar: HeaderMap) -> Response {
    let yol = adres.path().trim_start_matches('/');
    if yol == "api" || yol.starts_with("api/") {
        return Hata::Mesaj(StatusCode::NOT_FOUND, "Böyle bir adres yok.").into_response();
    }
    if yontem != Method::GET && yontem != Method::HEAD {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let yol = if yol.is_empty() { "index.html" } else { yol };
    let Some(d) = Dosyalar::get(yol) else {
        return (StatusCode::NOT_FOUND, "Sayfa bulunamadı.").into_response();
    };
    let etiket: String = d.metadata.sha256_hash()[..12]
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let etiket = format!("\"{etiket}\"");
    let ortak = [
        (header::CACHE_CONTROL, "no-cache".to_owned()),
        (header::ETAG, etiket.clone()),
    ];
    if basliklar
        .get(header::IF_NONE_MATCH)
        .is_some_and(|v| v.as_bytes() == etiket.as_bytes())
    {
        return (StatusCode::NOT_MODIFIED, ortak).into_response();
    }
    let tur = mime_guess::from_path(yol).first_or_octet_stream();
    let tur = if tur.type_() == "text" {
        format!("{tur}; charset=utf-8")
    } else {
        tur.to_string()
    };
    (ortak, [(header::CONTENT_TYPE, tur)], d.data).into_response()
}

#[cfg(test)]
mod testler {
    use super::*;

    #[test]
    fn sahte_ip_sayilmaz() {
        let mut b = HeaderMap::new();
        b.insert(
            "x-forwarded-for",
            HeaderValue::from_static("9.9.9.9, 5.5.5.5"),
        );
        let baglanan: IpAddr = "10.0.0.1".parse().unwrap();
        assert_eq!(istemci_ip(&b, baglanan, 0), baglanan);
        assert_eq!(istemci_ip(&b, baglanan, 1).to_string(), "5.5.5.5");
        assert_eq!(istemci_ip(&HeaderMap::new(), baglanan, 1), baglanan);
    }
}
