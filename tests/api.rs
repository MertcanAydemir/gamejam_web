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

const SIFRE: &str = "deneme-sifresi-1";

fn site(limit: u32) -> Router {
    uygulama(Ayar {
        db: Db::bellekte().unwrap(),
        son_basvuru: None,
        vekil: 0,
        limit,
        yonetici_sifresi: Some(SIFRE.into()),
        eposta: None,
        simdi: OffsetDateTime::now_utc,
    })
    .unwrap()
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
        yonetici_sifresi: None,
        eposta: None,
        son_basvuru: Some(OffsetDateTime::from_unix_timestamp(2_000).unwrap()),
        simdi: || OffsetDateTime::from_unix_timestamp(AN.load(Ordering::SeqCst)).unwrap(),
    })
    .unwrap();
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

// ---- yönetim ----

async fn yonet(
    app: &Router,
    yontem: &str,
    yol: &str,
    govde: Option<Value>,
    cerez: &str,
) -> (StatusCode, Value) {
    let istek = Request::builder()
        .method(yontem)
        .uri(format!("/api/yonetim/{yol}"))
        .header("cookie", cerez)
        .header("x-yonetim", "1")
        .body(govde.map_or(Body::empty(), |g| Body::from(g.to_string())))
        .unwrap();
    let c = app.clone().oneshot(istek).await.unwrap();
    let durum = c.status();
    let b = to_bytes(c.into_body(), 1 << 20).await.unwrap();
    (
        durum,
        serde_json::from_slice(&b)
            .unwrap_or_else(|_| String::from_utf8_lossy(&b).into_owned().into()),
    )
}

async fn giris(app: &Router) -> String {
    let istek = Request::post("/api/yonetim/giris")
        .body(Body::from(json!({ "sifre": SIFRE }).to_string()))
        .unwrap();
    let c = app.clone().oneshot(istek).await.unwrap();
    assert_eq!(c.status(), 200);
    let cerez = c.headers()["set-cookie"].to_str().unwrap().to_owned();
    assert!(cerez.contains("HttpOnly") && cerez.contains("SameSite=Strict"));
    cerez.split(';').next().unwrap().to_owned()
}

#[tokio::test]
async fn yonetim_girissiz_kapali() {
    let app = site(60);
    for (y, yol) in [
        ("GET", "basvurular"),
        ("GET", "basvurular.csv"),
        ("PUT", "basvurular/1"),
        ("PUT", "sonuclar"),
        ("POST", "arsiv"),
        ("PUT", "arsiv/1"),
        ("DELETE", "arsiv/1"),
        ("POST", "eposta"),
        ("PUT", "son-basvuru"),
        ("POST", "dersler"),
        ("DELETE", "dersler/1"),
        ("POST", "fotograflar?yil=2024&aciklama=a"),
        ("DELETE", "fotograflar/1"),
    ] {
        for cerez in ["", "playbaun_yonetim=", "playbaun_yonetim=abc"] {
            assert_eq!(
                yonet(&app, y, yol, Some(json!({})), cerez).await.0,
                401,
                "{y} {yol}"
            );
        }
    }
    for _ in 0..10 {
        assert_eq!(
            yonet(
                &app,
                "POST",
                "giris",
                Some(json!({ "sifre": "yanlis" })),
                ""
            )
            .await
            .0,
            403
        );
    }
    assert_eq!(
        yonet(&app, "POST", "giris", Some(json!({ "sifre": SIFRE })), "")
            .await
            .0,
        429
    );
}

#[tokio::test]
async fn cikis_ve_ozel_baslik() {
    let app = site(60);
    let c = giris(&app).await;
    let basliksiz = Request::put("/api/yonetim/sonuclar")
        .header("cookie", &c)
        .body(Body::from("{\"aciklandi\":true}"))
        .unwrap();
    assert_eq!(app.clone().oneshot(basliksiz).await.unwrap().status(), 403);
    assert_eq!(yonet(&app, "POST", "cikis", None, &c).await.0, 200);
    assert_eq!(yonet(&app, "GET", "basvurular", None, &c).await.0, 401);
}

#[tokio::test]
async fn karar_aciklanana_kadar_gizli_sonra_teyit() {
    let app = site(60);
    let c = giris(&app).await;
    let (_, v) = iste(&app, "POST", YENI, Some(ornek()), "").await;
    let kod = v["kod"].as_str().unwrap();
    let teyit = "/api/basvurular/benim/teyit";
    assert_eq!(
        yonet(
            &app,
            "PUT",
            "basvurular/1",
            Some(json!({ "karar": "belki" })),
            &c
        )
        .await
        .0,
        422
    );
    assert_eq!(
        yonet(
            &app,
            "PUT",
            "basvurular/9",
            Some(json!({ "karar": "kabul" })),
            &c
        )
        .await
        .0,
        404
    );
    assert_eq!(
        yonet(
            &app,
            "PUT",
            "basvurular/1",
            Some(json!({ "karar": "kabul", "not": "gizli not" })),
            &c
        )
        .await
        .0,
        200
    );

    let (_, v) = iste(&app, "GET", BENIM, None, kod).await;
    assert_eq!(v["sonuc"], Value::Null);
    assert!(!v.to_string().contains("kabul") && !v.to_string().contains("gizli"));
    assert_eq!(
        iste(&app, "PUT", teyit, Some(json!({ "geliyor": true })), kod)
            .await
            .0,
        403
    );

    // karardan sonra düzenleme yöneticiye işaretlenir
    tokio::time::sleep(std::time::Duration::from_millis(5)).await;
    assert_eq!(
        iste(&app, "PUT", BENIM, Some(degisik("gno", "2".into())), kod)
            .await
            .0,
        200
    );
    assert_eq!(
        yonet(&app, "GET", "basvurular", None, &c).await.1["basvurular"][0]["sonradanDegisti"],
        true
    );

    assert_eq!(
        yonet(
            &app,
            "PUT",
            "sonuclar",
            Some(json!({ "aciklandi": true })),
            &c
        )
        .await
        .0,
        200
    );
    let (_, v) = iste(&app, "GET", BENIM, None, kod).await;
    assert_eq!((&v["sonuc"], &v["acik"]), (&json!("kabul"), &json!(false)));
    assert!(!v.to_string().contains("gizli"));
    assert_eq!(iste(&app, "PUT", BENIM, Some(ornek()), kod).await.0, 403);
    assert_eq!(
        iste(&app, "PUT", teyit, Some(json!({ "geliyor": true })), kod)
            .await
            .0,
        200
    );
    assert_eq!(
        yonet(&app, "GET", "basvurular", None, &c).await.1["basvurular"][0]["teyit"],
        "geliyor"
    );

    // karar değişirse teyit düşer
    yonet(
        &app,
        "PUT",
        "basvurular/1",
        Some(json!({ "karar": "yedek" })),
        &c,
    )
    .await;
    let (_, v) = iste(&app, "GET", BENIM, None, kod).await;
    assert_eq!((&v["sonuc"], &v["teyit"]), (&json!("yedek"), &json!("")));
    assert_eq!(
        iste(&app, "PUT", teyit, Some(json!({ "geliyor": true })), kod)
            .await
            .0,
        403
    );
    let (_, csv) = yonet(&app, "GET", "basvurular.csv", None, &c).await;
    assert!(csv.as_str().unwrap().contains("\"Deneme Kişi\""));
}

#[tokio::test]
async fn arsiv_eklenir_duzenlenir_silinir() {
    let app = site(60);
    let c = giris(&app).await;
    let y = json!({ "yil": 2024, "ad": "Deneme Jam", "tema": "Zaman", "dereceler": [
        { "takim": "A", "oyun": "Bir", "baglanti": "https://ornek.com" }, { "takim": "B", "oyun": "İki" }] });
    assert_eq!(
        yonet(&app, "POST", "arsiv", Some(y.clone()), &c).await.0,
        200
    );
    let mut kotu = y.clone();
    kotu["dereceler"][0]["baglanti"] = "javascript:alert(1)".into();
    assert_eq!(yonet(&app, "POST", "arsiv", Some(kotu), &c).await.0, 422);
    let mut yeni = y;
    yeni["dereceler"] = json!([{ "takim": "C", "oyun": "Üç" }]);
    assert_eq!(
        yonet(&app, "PUT", "arsiv/1", Some(yeni.clone()), &c)
            .await
            .0,
        200
    );
    assert_eq!(yonet(&app, "PUT", "arsiv/7", Some(yeni), &c).await.0, 404);
    let (_, liste) = iste(&app, "GET", "/api/arsiv", None, "").await;
    assert_eq!(
        (liste.as_array().unwrap().len(), &liste[0]["dereceler"]),
        (
            1,
            &json!([{ "sira": 1, "takim": "C", "oyun": "Üç", "baglanti": "" }])
        )
    );
    assert_eq!(yonet(&app, "DELETE", "arsiv/1", None, &c).await.0, 200);
    assert_eq!(iste(&app, "GET", "/api/arsiv", None, "").await.1, json!([]));
}

#[tokio::test]
async fn dersler_ve_fotograflar() {
    let app = site(60);
    let c = giris(&app).await;
    let ders = json!({ "sira": 1, "baslik": "Giriş", "baglanti": "https://ornek.com", "tarih": "2027-01-05T17:00:00Z" });
    assert_eq!(
        yonet(&app, "POST", "dersler", Some(ders.clone()), &c)
            .await
            .0,
        200
    );
    for (ad, v) in [
        ("baglanti", json!("javascript:alert(1)")),
        ("baslik", json!(" ")),
        ("tarih", json!("yarın")),
        ("sira", json!(0)),
    ] {
        let mut kotu = ders.clone();
        kotu[ad] = v;
        assert_eq!(
            yonet(&app, "POST", "dersler", Some(kotu), &c).await.0,
            422,
            "{ad}"
        );
    }
    let mut yeni = ders;
    yeni["baslik"] = "Motor seçimi".into();
    assert_eq!(yonet(&app, "PUT", "dersler/1", Some(yeni), &c).await.0, 200);
    let (_, liste) = iste(&app, "GET", "/api/dersler", None, "").await;
    assert_eq!(
        (liste.as_array().unwrap().len(), liste[0]["baslik"].as_str()),
        (1, Some("Motor seçimi"))
    );
    assert_eq!(yonet(&app, "DELETE", "dersler/1", None, &c).await.0, 200);

    let jpeg: &[u8] = &[
        0xFF, 0xD8, 0xFF, 0xC0, 0, 11, 8, 0, 20, 0, 30, 1, 1, 0x11, 0, 0xFF, 0xD9,
    ];
    for (adres, veri, durum) in [
        (
            "fotograflar?yil=2024&aciklama=%C3%96d%C3%BCl",
            jpeg.to_vec(),
            200,
        ),
        ("fotograflar?yil=2024&aciklama=", jpeg.to_vec(), 422),
        (
            "fotograflar?yil=2024&aciklama=a",
            b"<script>alert(1)</script>".to_vec(),
            422,
        ),
        ("fotograflar?yil=2024&aciklama=a", vec![0xFF; 5 << 20], 413),
    ] {
        let istek = Request::post(format!("/api/yonetim/{adres}"))
            .header("cookie", &c)
            .header("x-yonetim", "1")
            .body(Body::from(veri))
            .unwrap();
        assert_eq!(
            app.clone().oneshot(istek).await.unwrap().status(),
            durum,
            "{adres}"
        );
    }
    assert_eq!(
        iste(&app, "GET", "/api/fotograflar", None, "").await.1,
        json!([{ "id": 1, "yil": 2024, "aciklama": "Ödül", "en": 30, "boy": 20 }])
    );
    let r = app
        .clone()
        .oneshot(Request::get("/fotograf/1").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(
        (
            r.status().as_u16(),
            r.headers()["content-type"].to_str().unwrap()
        ),
        (200, "image/jpeg")
    );
    assert_eq!(
        yonet(&app, "DELETE", "fotograflar/1", None, &c).await.0,
        200
    );
    assert_eq!(iste(&app, "GET", "/fotograf/1", None, "").await.0, 404);
}

#[tokio::test]
async fn eposta_ayarsiz_gonderilmez() {
    let app = site(60);
    let c = giris(&app).await;
    assert_eq!(yonet(&app, "POST", "eposta", None, &c).await.0, 422);
}

#[tokio::test]
async fn son_basvuruyu_yonetici_belirler() {
    let app = site(60);
    let c = giris(&app).await;
    let yaz = async |tarih: &str| {
        yonet(
            &app,
            "PUT",
            "son-basvuru",
            Some(json!({ "tarih": tarih })),
            &c,
        )
        .await
        .0
    };
    let jam = async || iste(&app, "GET", "/api/jam", None, "").await.1;
    assert_eq!(yaz("yarın").await, 422);
    assert_eq!(
        (&jam().await["acik"], &jam().await["sonBasvuru"]),
        (&json!(true), &Value::Null)
    );
    assert_eq!(yaz("2020-01-01T00:00:00+03:00").await, 200);
    assert_eq!(
        (&jam().await["acik"], &jam().await["sonBasvuru"]),
        (&json!(false), &json!("2019-12-31T21:00:00Z"))
    );
    assert_eq!(iste(&app, "POST", YENI, Some(ornek()), "").await.0, 403);
    assert_eq!(yaz("2100-01-01T00:00:00Z").await, 200);
    assert_eq!(iste(&app, "POST", YENI, Some(ornek()), "").await.0, 201);
    assert_eq!(yaz("").await, 200);
    assert_eq!(
        (&jam().await["acik"], &jam().await["sonBasvuru"]),
        (&json!(true), &Value::Null)
    );
}
