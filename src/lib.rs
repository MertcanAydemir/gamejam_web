pub mod db;
pub mod dogrula;
pub mod eposta;
mod icerik;
mod sinir;
mod yonetim;

use axum::{
    Json, Router,
    body::Bytes,
    extract::{ConnectInfo, DefaultBodyLimit, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use db::{Db, Yazma};
use dogrula::{Basvuru, dogrula};
use rust_embed::RustEmbed;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sinir::Sinir;
use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

/// `public/` klasörü derlenen programın içine gömülür; geliştirirken diskten okunur.
#[derive(RustEmbed)]
#[folder = "public/"]
struct Dosyalar;

pub struct Ayar {
    pub db: Db,
    /// Yönetici sayfadan tarih girene kadar geçerli olan ilk değer
    pub son_basvuru: Option<OffsetDateTime>,
    /// Sitenin önündeki ters vekil sayısı
    pub vekil: usize,
    /// 15 dakikada IP başına istek. Kampüste çok kişi aynı IP'yi paylaşır, dar tutma.
    pub limit: u32,
    /// Boşsa yönetici sayfası kapalıdır.
    pub yonetici_sifresi: Option<String>,
    /// Boşsa e-posta gönderilmez.
    pub eposta: Option<eposta::Eposta>,
    pub simdi: fn() -> OffsetDateTime,
}

struct Durum {
    ayar: Ayar,
    sinir: Sinir,
    /// Veritabanındaki ayarın bellekteki kopyası
    aciklandi: AtomicBool,
    son_basvuru: Mutex<Option<OffsetDateTime>>,
    oturumlar: yonetim::Oturumlar,
    /// Sonuç e-postaları şu an gidiyor mu
    gonderiliyor: AtomicBool,
}
type Paylasilan = State<Arc<Durum>>;

impl Durum {
    fn son_basvuru(&self) -> Option<OffsetDateTime> {
        *self.son_basvuru.lock().unwrap_or_else(|z| z.into_inner())
    }
    fn aciklandi(&self) -> bool {
        self.aciklandi.load(Ordering::SeqCst)
    }
    /// Sonuçlar açıklanınca süre dolmamış olsa bile başvurular kapanır.
    fn acik(&self) -> bool {
        !self.aciklandi()
            && self
                .son_basvuru()
                .is_none_or(|son| (self.ayar.simdi)() < son)
    }
    fn an(&self) -> String {
        iso((self.ayar.simdi)())
    }
}

/// SQLite çağrıları bekletebilir; sunucuyu tıkamasın diye ayrı iş parçacığında çalışır.
async fn vt<T: Send + 'static>(
    d: &Arc<Durum>,
    is: impl FnOnce(&Db) -> rusqlite::Result<T> + Send + 'static,
) -> Result<T, Hata> {
    let d = d.clone();
    Ok(tokio::task::spawn_blocking(move || is(&d.ayar.db)).await??)
}

pub fn uygulama(ayar: Ayar) -> rusqlite::Result<Router> {
    let durum = Arc::new(Durum {
        sinir: Sinir::yeni(ayar.limit),
        aciklandi: AtomicBool::new(ayar.db.aciklandi()?),
        son_basvuru: Mutex::new(match ayar.db.son_basvuru()? {
            Some(v) => OffsetDateTime::parse(&v, &Rfc3339).ok(),
            None => ayar.son_basvuru,
        }),
        oturumlar: yonetim::Oturumlar::yeni(),
        gonderiliyor: AtomicBool::new(false),
        ayar,
    });
    let basvuru = Router::new()
        .route("/api/basvurular", post(ekle))
        .route("/api/basvurular/benim", get(bul).put(guncelle))
        .route("/api/basvurular/benim/teyit", put(teyit))
        .layer(DefaultBodyLimit::max(10 * 1024))
        .layer(middleware::from_fn_with_state(durum.clone(), sinirla));
    Ok(Router::new()
        .route("/api/jam", get(jam))
        .route("/api/arsiv", get(arsiv))
        .merge(icerik::herkese_acik())
        .merge(basvuru)
        .merge(yonetim::yollar(&durum))
        .fallback(dosya)
        .layer(middleware::from_fn(guvenlik))
        .with_state(durum))
}

// ---- hatalar ----

enum Hata {
    Mesaj(StatusCode, &'static str),
    Alanlar(StatusCode, &'static str, Value),
    Sunucu(String),
}

const OKUNAMADI: Hata = Hata::Mesaj(StatusCode::BAD_REQUEST, "İstek okunamadı.");
fn govde_oku(govde: &[u8]) -> Result<Value, Hata> {
    serde_json::from_slice(govde).map_err(|_| OKUNAMADI)
}
const KAPANDI: Hata = Hata::Mesaj(
    StatusCode::FORBIDDEN,
    "Başvurular kapandı. Kayıtlar artık değiştirilemiyor.",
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
        "aciklandi": d.aciklandi(),
        "sonBasvuru": d.son_basvuru().map(iso),
        "sunucuSaati": d.an(),
    }))
}

async fn arsiv(State(d): Paylasilan) -> Result<Json<Value>, Hata> {
    Ok(Json(vt(&d, Db::arsiv).await?.into()))
}

async fn ekle(State(d): Paylasilan, govde: Bytes) -> Result<Response, Hata> {
    let basvuru = oku(&d, &govde)?;
    let kod = kod_uret();
    let (ozet, an) = (kod_ozeti(&kod), d.an());
    match vt(&d, move |db| db.ekle(&basvuru, &ozet, &an)).await? {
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
    let (ozet, an) = (basliktaki_kod(&basliklar), d.an());
    match vt(&d, move |db| db.guncelle(&basvuru, &ozet, &an)).await? {
        Yazma::Tamam => Ok(Json(json!({ "tamam": true }))),
        Yazma::EpostaVar => Err(eposta_var()),
        Yazma::KayitYok => Err(KOD_YOK),
    }
}

async fn bul(State(d): Paylasilan, basliklar: HeaderMap) -> Result<Json<Value>, Hata> {
    let ozet = basliktaki_kod(&basliklar);
    let k = vt(&d, move |db| db.bul(&ozet)).await?.ok_or(KOD_YOK)?;
    let (b, aciklandi) = (k.basvuru, d.aciklandi());
    Ok(Json(json!({
        "acik": d.acik(),
        // Açıklanmadan önce karar hiçbir biçimde dışarı verilmez
        "sonuc": aciklandi.then_some(k.karar),
        "teyit": if aciklandi { k.teyit } else { String::new() },
        "kayit": {
            "ad": b.ad, "eposta": b.eposta, "bolum": b.bolum, "sinif": b.sinif, "gno": b.gno.to_string(),
            "github": b.github, "rol": b.rol, "ilgi": b.ilgi, "takim": b.takim,
        },
    })))
}

async fn teyit(
    State(d): Paylasilan,
    basliklar: HeaderMap,
    govde: Bytes,
) -> Result<Json<Value>, Hata> {
    let geliyor = govde_oku(&govde)?["geliyor"].as_bool().ok_or(OKUNAMADI)?;
    let ozet = basliktaki_kod(&basliklar);
    let deger = if geliyor { "geliyor" } else { "gelmiyor" };
    if !d.aciklandi() || !vt(&d, move |db| db.teyit_et(&ozet, deger)).await? {
        return Err(Hata::Mesaj(
            StatusCode::FORBIDDEN,
            "Yalnızca kabul edilen başvurular teyit verebilir.",
        ));
    }
    Ok(Json(json!({ "teyit": deger })))
}

fn oku(d: &Durum, govde: &[u8]) -> Result<Basvuru, Hata> {
    if !d.acik() {
        return Err(KAPANDI);
    }
    let girdi = govde_oku(govde)?;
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
    if d.sinir.izin(istek_ip(&d, &istek)) {
        return sonraki.run(istek).await;
    }
    COK_DENEME.into_response()
}

const COK_DENEME: Hata = Hata::Mesaj(
    StatusCode::TOO_MANY_REQUESTS,
    "Çok fazla deneme yapıldı. 15 dakika sonra yeniden dene.",
);

fn istek_ip(d: &Durum, istek: &Request) -> IpAddr {
    let baglanan = istek
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED), |c| c.0.ip());
    istemci_ip(istek.headers(), baglanan, d.ayar.vekil)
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
            "default-src 'self'; frame-src https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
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
    let yol = match yol {
        "" => "index.html",
        "yonetim" => "yonetim.html",
        _ => yol,
    };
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
