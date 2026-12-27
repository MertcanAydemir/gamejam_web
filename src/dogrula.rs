//! Başvuru alanlarının kuralları. Son söz buradadır; `public/fields.js` aynı
//! kuralları yalnızca kullanıcıya anında geri bildirim vermek için uygular.

use serde_json::{Map, Value};

const SINIFLAR: [&str; 6] = [
    "Hazırlık",
    "1. sınıf",
    "2. sınıf",
    "3. sınıf",
    "4. sınıf",
    "Yüksek lisans",
];
const ROLLER: [&str; 4] = ["Programcı", "Çizer", "Ses ve müzik", "Oyun tasarımcısı"];

#[derive(Debug, Clone, PartialEq)]
pub struct Basvuru {
    pub ad: String,
    pub eposta: String,
    pub bolum: String,
    pub sinif: String,
    pub gno: f64,
    pub github: String,
    pub rol: String,
    pub ilgi: String,
    pub takim: String,
}

/// Alan adı -> kullanıcıya gösterilecek mesaj
pub type Hatalar = Map<String, Value>;

/// Baştaki ve sondaki boşlukları atar, aradakileri teke indirir.
pub(crate) fn metin(v: &Value, ad: &str) -> String {
    let ham = v.get(ad).and_then(Value::as_str).unwrap_or_default();
    ham.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn eposta_mi(v: &str) -> bool {
    let Some((yerel, alan)) = v.split_once('@') else {
        return false;
    };
    !yerel.is_empty()
        && !alan.contains('@')
        && !v.contains(char::is_whitespace)
        && alan
            .char_indices()
            .any(|(i, c)| c == '.' && i > 0 && alan[i + 1..].chars().count() >= 2)
}

/// "2,85" ya da "2.85"; en fazla iki ondalık, 0 ile 4 arası.
fn gno_oku(v: &str) -> Option<f64> {
    let v = v.replace(',', ".");
    let (tam, kesir) = v.split_once('.').unwrap_or((&v, "0"));
    let rakam =
        |s: &str, en_cok| (1..=en_cok).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit());
    if !rakam(tam, 1) || !rakam(kesir, 2) {
        return None;
    }
    v.parse().ok().filter(|n| *n <= 4.0)
}

fn github_adi(v: String) -> String {
    let kucuk = v.to_ascii_lowercase();
    let mut bas = 0;
    for on_ek in ["https://", "http://"] {
        if kucuk.starts_with(on_ek) {
            bas = on_ek.len();
            break;
        }
    }
    if kucuk[bas..].starts_with("www.") {
        bas += 4;
    }
    let ad = if kucuk[bas..].starts_with("github.com/") {
        &v[bas + 11..]
    } else {
        &v
    };
    let ad = ad.strip_prefix('@').unwrap_or(ad);
    ad.strip_suffix('/').unwrap_or(ad).to_owned()
}

fn github_mi(v: &str) -> bool {
    v.is_empty()
        || (v.len() <= 39
            && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            && !v.starts_with('-')
            && !v.ends_with('-')
            && !v.contains("--"))
}

pub fn dogrula(girdi: &Value) -> Result<Basvuru, Hatalar> {
    let mut hatalar = Hatalar::new();
    let mut kontrol = |ad: &str, v: &str, en_cok: usize, gecerli: bool, mesaj: &str| {
        if v.chars().count() > en_cok {
            hatalar.insert(ad.into(), format!("En fazla {en_cok} karakter yaz.").into());
        } else if !gecerli {
            hatalar.insert(ad.into(), mesaj.into());
        }
    };

    let ad = metin(girdi, "ad");
    kontrol(
        "ad",
        &ad,
        80,
        ad.chars().count() >= 3 && ad.contains(' '),
        "Adını ve soyadını yaz.",
    );
    let eposta = metin(girdi, "eposta").to_lowercase();
    kontrol(
        "eposta",
        &eposta,
        120,
        eposta_mi(&eposta),
        "E-posta adresini ad@ornek.com biçiminde yaz.",
    );
    let bolum = metin(girdi, "bolum");
    kontrol(
        "bolum",
        &bolum,
        80,
        bolum.chars().count() >= 3,
        "Bölümünün adını yaz.",
    );
    let sinif = metin(girdi, "sinif");
    kontrol(
        "sinif",
        &sinif,
        80,
        SINIFLAR.contains(&sinif.as_str()),
        "Sınıfını seç.",
    );
    let gno = metin(girdi, "gno");
    let gno_sayi = gno_oku(&gno);
    kontrol(
        "gno",
        &gno,
        4,
        gno_sayi.is_some(),
        "0 ile 4 arasında bir sayı yaz, örneğin 2,85.",
    );
    let github = github_adi(metin(girdi, "github"));
    kontrol(
        "github",
        &github,
        100,
        github_mi(&github),
        "Yalnızca kullanıcı adını yaz. Hesabın yoksa boş bırak.",
    );
    let rol = metin(girdi, "rol");
    kontrol(
        "rol",
        &rol,
        80,
        ROLLER.contains(&rol.as_str()),
        "Bir rol seç.",
    );
    let ilgi = metin(girdi, "ilgi");
    kontrol("ilgi", &ilgi, 300, true, "");
    let takim = metin(girdi, "takim").to_uppercase();
    let takim_gecerli = takim.is_empty()
        || (takim.len() >= 4
            && takim
                .bytes()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit()));
    kontrol(
        "takim",
        &takim,
        8,
        takim_gecerli,
        "4 ile 8 karakter arası, yalnızca İngilizce harf ve rakam kullan.",
    );

    if girdi.get("onay") != Some(&Value::Bool(true)) {
        hatalar.insert(
            "onay".into(),
            "Başvurmak için bilgilerinin kullanılmasını onayla.".into(),
        );
    }
    if !hatalar.is_empty() {
        return Err(hatalar);
    }
    let gno = gno_sayi.unwrap_or_default();
    Ok(Basvuru {
        ad,
        eposta,
        bolum,
        sinif,
        gno,
        github,
        rol,
        ilgi,
        takim,
    })
}

#[cfg(test)]
mod testler {
    use super::*;

    #[test]
    fn eposta() {
        for v in ["a@b.co", "ad.soyad@baun.edu.tr"] {
            assert!(eposta_mi(v), "{v}");
        }
        for v in [
            "", "x", "@b.co", "a@b", "a@b.c", "a@@b.co", "a@b@c.co", "a@.co", "a b@c.co",
        ] {
            assert!(!eposta_mi(v), "{v}");
        }
    }

    #[test]
    fn gno() {
        assert_eq!(gno_oku("2,85"), Some(2.85));
        assert_eq!(gno_oku("4"), Some(4.0));
        for v in [
            "", "4,01", "5", "-1", "2.", ".5", "2.855", "1e0", "NaN", "2,8,5",
        ] {
            assert_eq!(gno_oku(v), None, "{v}");
        }
    }

    #[test]
    fn github() {
        for v in [
            "https://github.com/Deneme/",
            "github.com/Deneme",
            "HTTP://www.GitHub.com/Deneme",
            "@Deneme",
            "Deneme",
        ] {
            assert_eq!(github_adi(v.into()), "Deneme", "{v}");
        }
        assert!(github_mi("") && github_mi("a-b1"));
        for v in ["-a", "a-", "a--b", "a_b", "çizer", "a/b"] {
            assert!(!github_mi(v), "{v}");
        }
    }
}
