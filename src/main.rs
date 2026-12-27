use gamejam_web::{
    Ayar,
    db::Db,
    eposta::{Eposta, EpostaAyari},
    uygulama,
};
use std::{env, error::Error, fs, net::SocketAddr, path::PathBuf};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

fn oku(ad: &str, varsayilan: &str) -> String {
    env::var(ad)
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| varsayilan.into())
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    match dotenvy::dotenv() {
        Err(e) if !e.not_found() => return Err(format!(".env okunamadı: {e}").into()),
        _ => {}
    }
    let port: u16 = oku("PORT", "3000")
        .parse()
        .map_err(|_| "PORT bir sayı olmalı.")?;
    let vekil = oku("VEKIL_SAYISI", "0")
        .parse()
        .map_err(|_| "VEKIL_SAYISI bir sayı olmalı.")?;
    let son_basvuru = match oku("SON_BASVURU", "") {
        v if v.is_empty() => None,
        v => Some(OffsetDateTime::parse(v.trim(), &Rfc3339).map_err(|_| {
            format!("SON_BASVURU okunamadı: \"{v}\". Örnek: 2027-03-01T23:59:00+03:00")
        })?),
    };
    let yol = PathBuf::from(oku("VERITABANI", "data/playbaun.db"));
    if let Some(klasor) = yol.parent() {
        fs::create_dir_all(klasor)?;
    }

    let yonetici_sifresi = Some(oku("YONETICI_SIFRESI", "")).filter(|s| !s.is_empty());
    if yonetici_sifresi
        .as_ref()
        .is_some_and(|s| s.chars().count() < 10)
    {
        return Err("YONETICI_SIFRESI en az 10 karakter olmalı.".into());
    }
    let smtp = oku("SMTP_SUNUCU", "");
    let eposta = match smtp.is_empty() {
        true => None,
        false => Some(Eposta::yeni(EpostaAyari {
            sunucu: &smtp,
            port: oku("SMTP_PORT", "587")
                .parse()
                .map_err(|_| "SMTP_PORT bir sayı olmalı.")?,
            kullanici: &oku("SMTP_KULLANICI", ""),
            sifre: &oku("SMTP_SIFRE", ""),
            gonderen: &oku("EPOSTA_GONDEREN", ""),
            site: &oku("SITE_ADRESI", &format!("http://localhost:{port}")),
        })?),
    };
    let yonetim_acik = yonetici_sifresi.is_some();

    let app = uygulama(Ayar {
        db: Db::ac(&yol)?,
        son_basvuru,
        vekil,
        limit: 60,
        yonetici_sifresi,
        eposta,
        simdi: OffsetDateTime::now_utc,
    })?;
    let dinleyici = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    println!("PLAYBAÜN hazır: http://localhost:{port}");
    if yonetim_acik {
        println!("Yönetici sayfası: http://localhost:{port}/yonetim");
    } else {
        println!("Yönetici sayfası kapalı. Açmak için .env dosyasına YONETICI_SIFRESI yaz.");
    }
    axum::serve(
        dinleyici,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(kapanma())
    .await?;
    Ok(())
}

/// Ctrl+C ya da SIGTERM gelince süren istekler bitirilip çıkılır.
async fn kapanma() {
    let ctrl_c = async { drop(tokio::signal::ctrl_c().await) };
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        if let Ok(mut term) = signal(SignalKind::terminate()) {
            tokio::select! { _ = ctrl_c => {}, _ = term.recv() => {} }
            return;
        }
    }
    ctrl_c.await;
}
