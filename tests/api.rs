use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use gamejam_web::{Ayar, db::Db, uygulama};
use serde_json::{Value, json};
use std::sync::atomic::{AtomicI64, Ordering};
use time::OffsetDateTime;
use tower::ServiceExt;

fn site(limit: u32) -> Router {
    uygulama(Ayar {
        db: Db::bellekte().unwrap(),
        son_basvuru: None,
        vekil: 0,
        limit,
        simdi: OffsetDateTime::now_utc,
    })
}

fn ornek() -> Value {
    json!({
        "ad": " Deneme  Kişi ", "eposta": "Deneme@Ornek.com", "bolum": "Bilgisayar Mühendisliği", "sinif": "4. sınıf",
        "gno": "2,85", "github": "https://github.com/deneme", "rol": "Programcı", "ilgi": "", "takim": "baun1", "onay": true,
    })
}
fn degisik(ad: &str, deger: Value) -> Value {
    let mut o = ornek();
    o[ad] = deger;
    o
}

async fn iste(
    app: &Router,
    yontem: &str,
    yol: &str,
    govde: Option<Value>,
    kod: &str,
) -> (StatusCode, Value) {
    let istek = Request::builder()
        .method(yontem)
        .uri(yol)
        .header("content-type", "application/json")
        .header("x-kayit-kodu", kod)
        .body(govde.map_or(Body::empty(), |g| Body::from(g.to_string())))
        .unwrap();
    let c = app.clone().oneshot(istek).await.unwrap();
    let durum = c.status();
    (
        durum,
        serde_json::from_slice(&to_bytes(c.into_body(), 1 << 20).await.unwrap())
            .unwrap_or(Value::Null),
    )
}
const YENI: &str = "/api/basvurular";
const BENIM: &str = "/api/basvurular/benim";

#[tokio::test]
async fn kayit_acilir_okunur_duzenlenir() {
    let app = site(60);
    let (durum, v) = iste(&app, "POST", YENI, Some(ornek()), "").await;
    assert_eq!(durum, 201);
    let kod = v["kod"].as_str().unwrap();
    assert_eq!(kod.len(), 14);
    let (_, v) = iste(&app, "GET", BENIM, None, &kod.to_lowercase()).await;
    let k = &v["kayit"];
    assert_eq!(
        (k["ad"].as_str(), k["eposta"].as_str()),
        (Some("Deneme Kişi"), Some("deneme@ornek.com"))
    );
    assert_eq!(
        (k["gno"].as_str(), k["github"].as_str(), k["takim"].as_str()),
        (Some("2.85"), Some("deneme"), Some("BAUN1"))
    );
    assert_eq!(
        iste(
            &app,
            "PUT",
            BENIM,
            Some(degisik("rol", "Çizer".into())),
            kod
        )
        .await
        .0,
        200
    );
    assert_eq!(
        iste(&app, "GET", BENIM, None, kod).await.1["kayit"]["rol"],
        "Çizer"
    );
}

#[tokio::test]
async fn hatali_bilgi_reddedilir() {
    let app = site(60);
    let g = json!({ "ad": 5, "eposta": "x", "bolum": "Tarih", "sinif": "9", "gno": "4,5", "rol": "Çizer", "onay": "evet" });
    let (durum, v) = iste(&app, "POST", YENI, Some(g), "").await;
    assert_eq!(durum, 422);
    let alanlar: Vec<_> = v["hatalar"].as_object().unwrap().keys().cloned().collect();
    assert_eq!(alanlar, ["ad", "eposta", "sinif", "gno", "onay"]);
    for g in [json!([]), json!("x"), Value::Null] {
        assert_eq!(iste(&app, "POST", YENI, Some(g), "").await.0, 422);
    }
    assert_eq!(iste(&app, "POST", YENI, None, "").await.0, 400);
    assert_eq!(
        iste(
            &app,
            "POST",
            YENI,
            Some(degisik("ilgi", "a".repeat(20_000).into())),
            ""
        )
        .await
        .0,
        413
    );
}

#[tokio::test]
async fn ayni_eposta_ikinci_kez_kaydolamaz() {
    let app = site(60);
    iste(&app, "POST", YENI, Some(ornek()), "").await;
    assert_eq!(iste(&app, "POST", YENI, Some(ornek()), "").await.0, 409);
    let (_, v) = iste(
        &app,
        "POST",
        YENI,
        Some(degisik("eposta", "b@ornek.com".into())),
        "",
    )
    .await;
    assert_eq!(
        iste(
            &app,
            "PUT",
            BENIM,
            Some(ornek()),
            v["kod"].as_str().unwrap()
        )
        .await
        .0,
        409
    );
}

#[tokio::test]
async fn yanlis_kod_kayit_gostermez() {
    let app = site(60);
    iste(&app, "POST", YENI, Some(ornek()), "").await;
    for kod in ["", "AAAA-BBBB-CCCC", "' OR 1=1 --"] {
        assert_eq!(iste(&app, "GET", BENIM, None, kod).await.0, 404);
        assert_eq!(
            iste(
                &app,
                "PUT",
                BENIM,
                Some(degisik("eposta", "c@ornek.com".into())),
                kod
            )
            .await
            .0,
            404
        );
    }
}

static AN: AtomicI64 = AtomicI64::new(1_000);
#[tokio::test]
async fn sure_dolunca_kapanir_okuma_acik_kalir() {
    let app = uygulama(Ayar {
        db: Db::bellekte().unwrap(),
        vekil: 0,
        limit: 60,
        son_basvuru: Some(OffsetDateTime::from_unix_timestamp(2_000).unwrap()),
        simdi: || OffsetDateTime::from_unix_timestamp(AN.load(Ordering::SeqCst)).unwrap(),
    });
    let (_, v) = iste(&app, "POST", YENI, Some(ornek()), "").await;
    let kod = v["kod"].as_str().unwrap();
    AN.store(2_000, Ordering::SeqCst);
    let (_, jam) = iste(&app, "GET", "/api/jam", None, "").await;
    assert_eq!(
        (&jam["acik"], jam["sonBasvuru"].as_str()),
        (&json!(false), Some("1970-01-01T00:33:20Z"))
    );
    assert_eq!(
        iste(
            &app,
            "POST",
            YENI,
            Some(degisik("eposta", "b@ornek.com".into())),
            ""
        )
        .await
        .0,
        403
    );
    assert_eq!(iste(&app, "PUT", BENIM, Some(ornek()), kod).await.0, 403);
    assert_eq!(iste(&app, "GET", BENIM, None, kod).await.0, 200);
}

#[tokio::test]
async fn cok_fazla_deneme_sinirlanir() {
    let app = site(2);
    for _ in 0..2 {
        assert_eq!(iste(&app, "GET", BENIM, None, "X").await.0, 404);
    }
    assert_eq!(iste(&app, "GET", BENIM, None, "X").await.0, 429);
    assert_eq!(iste(&app, "GET", "/api/jam", None, "").await.0, 200);
}

#[tokio::test]
async fn site_dosyalari() {
    let app = site(60);
    for (yol, durum) in [
        ("/", 200),
        ("/game.js", 200),
        ("/yok", 404),
        ("/../Cargo.toml", 404),
        ("/%2e%2e/Cargo.toml", 404),
        ("/api/yok", 404),
    ] {
        let c = app
            .clone()
            .oneshot(Request::get(yol).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(c.status(), durum, "{yol}");
        assert!(c.headers().contains_key("content-security-policy"));
    }
    let c = app
        .clone()
        .oneshot(Request::get("/").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(c.headers()["content-type"], "text/html; charset=utf-8");
    let etiket = c.headers()["etag"].clone();
    let c = app
        .oneshot(
            Request::get("/")
                .header("if-none-match", etiket)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(c.status(), 304);
}
