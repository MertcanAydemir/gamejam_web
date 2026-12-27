//! Sonuç e-postaları. Ayarlar .env dosyasından gelir; ayar yoksa özellik kapalıdır.

use crate::{Durum, db::Alici, kod_ozeti, kod_uret, vt};
use lettre::{
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, header::ContentType},
    transport::smtp::authentication::Credentials,
};
use std::{
    sync::{Arc, atomic::Ordering},
    time::Duration,
};

/// Sağlayıcılar art arda çok hızlı gönderimi engelleyebilir.
const ARA: Duration = Duration::from_secs(1);

pub struct Eposta {
    tasiyici: AsyncSmtpTransport<Tokio1Executor>,
    gonderen: Mailbox,
    site: String,
}

pub struct EpostaAyari<'a> {
    pub sunucu: &'a str,
    pub port: u16,
    pub kullanici: &'a str,
    pub sifre: &'a str,
    pub gonderen: &'a str,
    pub site: &'a str,
}

impl Eposta {
    pub fn yeni(a: EpostaAyari) -> Result<Self, String> {
        type T = AsyncSmtpTransport<Tokio1Executor>;
        let yerel = ["localhost", "127.0.0.1"].contains(&a.sunucu);
        // Şifresiz bağlantı yalnızca aynı bilgisayardaki deneme sunucusuna kurulur.
        let kurucu = match (yerel, a.port) {
            (true, _) => Ok(T::builder_dangerous(a.sunucu)),
            (_, 465) => T::relay(a.sunucu),
            _ => T::starttls_relay(a.sunucu),
        };
        let mut kurucu = kurucu
            .map_err(|e| format!("SMTP_SUNUCU kullanılamıyor: {e}"))?
            .port(a.port)
            .timeout(Some(Duration::from_secs(20)));
        if !a.kullanici.is_empty() {
            kurucu = kurucu.credentials(Credentials::new(a.kullanici.into(), a.sifre.into()));
        }
        let gonderen = a.gonderen.parse().map_err(|_| {
            format!(
                "EPOSTA_GONDEREN okunamadı: \"{}\". Örnek: PLAYBAÜN <jam@ornek.com>",
                a.gonderen
            )
        })?;
        if !(a.site.starts_with("https://") || a.site.starts_with("http://")) {
            return Err("SITE_ADRESI https:// ya da http:// ile başlamalı.".into());
        }
        Ok(Self {
            tasiyici: kurucu.build(),
            gonderen,
            site: a.site.trim_end_matches('/').into(),
        })
    }

    async fn gonder(&self, kisi: &Alici, kod: &str) -> Result<(), String> {
        let adres = kisi
            .eposta
            .parse()
            .map_err(|_| "E-posta adresi geçersiz.".to_owned())?;
        let ad = kisi.ad.split(' ').next().unwrap_or_default();
        // Kararı yazmaz: sürprizi oyun söylesin, posta yanlış ele geçerse karar görünmesin.
        let metin = format!(
            "Merhaba {ad},\n\n\
             PLAYBAÜN Game Jam başvurun değerlendirildi. Sonucunu görmek için son bölüme gir:\n\n\
             {}/#kod={kod}\n\n\
             Kabul edildiysen katılıp katılmayacağını da aynı sayfadan bildirebilirsin. \
             Bağlantı sana özel, başkasıyla paylaşma.\n\n\
             PLAYBAÜN ekibi\n",
            self.site
        );
        let ileti = Message::builder()
            .from(self.gonderen.clone())
            .to(Mailbox::new(None, adres))
            .subject("PLAYBAÜN Game Jam başvurunun sonucu açıklandı")
            .header(ContentType::TEXT_PLAIN)
            .body(metin)
            .map_err(|e| e.to_string())?;
        self.tasiyici
            .send(ileti)
            .await
            .map(drop)
            .map_err(|e| e.to_string())
    }
}

/// Kararı haber verilmemiş herkese sırayla gönderir. Aynı anda yalnızca bir gönderim çalışır.
pub(crate) fn baslat(d: &Arc<Durum>) -> bool {
    if d.ayar.eposta.is_none() || d.gonderiliyor.swap(true, Ordering::SeqCst) {
        return false;
    }
    let d = d.clone();
    tokio::spawn(async move {
        // Beklenmedik bir çökmede de bayrak iner.
        let ic = d.clone();
        if let Err(e) = tokio::spawn(async move { hepsine(&ic).await }).await {
            eprintln!("e-posta gönderimi durdu: {e}");
        }
        d.gonderiliyor.store(false, Ordering::SeqCst);
    });
    true
}

async fn hepsine(d: &Arc<Durum>) {
    let Some(eposta) = &d.ayar.eposta else { return };
    let mut son = 0;
    // Yönetici sonuçları gizlerse gönderim de durur.
    while d.aciklandi() {
        let Ok(Some(kisi)) = vt(d, move |db| db.siradaki_alici(son)).await else {
            return;
        };
        if son != 0 {
            tokio::time::sleep(ARA).await;
            if !d.aciklandi() {
                return;
            }
        }
        son = kisi.id;
        let id = kisi.id;
        let kod = kod_uret();
        let ozet = kod_ozeti(&kod);
        if vt(d, move |db| db.baglanti_yaz(id, &ozet)).await.is_err() {
            return;
        }
        let hata = eposta.gonder(&kisi, &kod).await.err().unwrap_or_default();
        if !hata.is_empty() {
            eprintln!("e-posta gitmedi (başvuru {id}): {hata}");
            // Daha önce gönderilmiş bağlantı çalışmaya devam etsin.
            let eski = kisi.baglanti_ozeti.clone();
            let _ = vt(d, move |db| db.baglanti_yaz(id, &eski)).await;
        }
        if vt(d, move |db| db.haber_yaz(id, &kisi.karar, &hata))
            .await
            .is_err()
        {
            return;
        }
    }
}
