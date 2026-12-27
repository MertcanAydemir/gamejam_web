# PLAYBAÜN

Game Jam kayıt sitesi. Başvuru, tarayıcıda oynanan bir platform oyunu bölümü olarak yapılır: her `?` bloğu bir soru sorar, boru takım kodunu alır, bayrak kaydı tamamlar. Oynamak istemeyenler aynı bilgileri düz formla girebilir.

Sunucu Rust ile yazıldı (Axum, Tokio, SQLite). Oyun, tarayıcıda çalışan sade JavaScript'tir; Node.js ve derleme adımı gerekmez.

## Ekranlar

- **Harita:** Her bina bir bölüm. Ok tuşları ve Enter ile, fareyle ya da dokunarak gezilir.
- **Kayıt (1-1):** Başvuru bölümü.
- **Sonuç (1-2):** Sonuçlar açıklanınca başvuran kayıt koduyla girer, bloğa vurur; kabul edildiyse kalenin kapısı açılır ve katılıp katılmayacağını bildirir.
- **Geçmiş yıllar:** Önceki yarışmaların kürsüsü.
- **Dersler:** Online dersler sırayla. YouTube videoları site içinde açılır.
- **Fotoğraflar:** Yıllara göre etkinlik ve ödül fotoğrafları.
- **Yönetim (`/yonetim`):** Başvuruları değerlendirme, sonuçları toplu açıklama ve e-postayla haber verme, ders, fotoğraf ve geçmiş yarışma düzenleme, Excel'e aktarma.

## Çalıştırma

[Rust](https://rustup.rs) gerekir. Windows'ta kurulum sırasında istenen Visual Studio C++ Build Tools da kurulmalı.

```bash
cp .env.example .env
cargo run
```

Site `http://localhost:3000` adresinde açılır. Geliştirirken `public/` diskten okunur; oradaki değişiklik için sayfayı yenilemek yeter.

Testler: `cargo test`

Yayın sürümü: `cargo build --release`. Çıkan `target/release/gamejam_web` tek başına yeter, site dosyaları içine gömülüdür.

## Ayarlar (`.env`)

| Ayar | Anlamı |
| --- | --- |
| `PORT` | Sunucu portu |
| `SON_BASVURU` | Son başvuru anı, örneğin `2027-03-01T23:59:00+03:00`. Boşsa başvurular açık kalır. |
| `YONETICI_SIFRESI` | `/yonetim` sayfasının şifresi, en az 10 karakter. Boşsa sayfa kapalıdır. |
| `SMTP_SUNUCU`, `SMTP_PORT`, `SMTP_KULLANICI`, `SMTP_SIFRE` | E-posta sunucusu. `SMTP_SUNUCU` boşsa e-posta gönderilmez. |
| `EPOSTA_GONDEREN` | Gönderen, örneğin `'PLAYBAÜN <jam@ornek.com>'` |
| `SITE_ADRESI` | E-postadaki bağlantıların başı |
| `VERITABANI` | SQLite dosyasının yeri. Fotoğraflar da bu dosyada durur. |
| `VEKIL_SAYISI` | Sitenin önündeki ters vekil sayısı |

## Dosyalar

| Dosya | Görevi |
| --- | --- |
| `public/fields.js` | Sorular ve tarayıcıdaki anında kontroller |
| `public/game.js` | Oyun dünyası, fizik ve çizim |
| `public/harita.js` | İzometrik dünya haritası |
| `public/app.js` | Pencereler, form ve sunucuyla konuşma |
| `public/yonetim.*` | Yönetici sayfası |
| `src/main.rs` | Ayarları okur, sunucuyu başlatır |
| `src/lib.rs` | API, güvenlik başlıkları, site dosyaları |
| `src/yonetim.rs` | Yönetici girişi, kararlar, sonuç açıklama, arşiv |
| `src/eposta.rs` | Sonuç e-postaları |
| `src/icerik.rs` | Dersler ve fotoğraflar |
| `src/dogrula.rs` | Başvuru kuralları (son söz burada) |
| `src/db.rs` | Veritabanı |
| `src/sinir.rs` | IP başına istek sınırı |

## API

| İstek | Sonuç |
| --- | --- |
| `GET /api/jam` | Başvurular açık mı, son tarih ne |
| `POST /api/basvurular` | Yeni kayıt açar, kayıt kodunu bir kez döndürür |
| `GET /api/basvurular/benim` | `X-Kayit-Kodu` başlığındaki kodla kaydı getirir |
| `PUT /api/basvurular/benim` | Aynı kodla kaydı günceller; süre dolunca kapanır |
| `PUT /api/basvurular/benim/teyit` | Kabul edilen kişi katılımını bildirir |
| `GET /api/arsiv` | Geçmiş yarışmalar |
| `GET /api/dersler`, `GET /api/fotograflar`, `GET /fotograf/{id}` | Dersler ve fotoğraflar |
| `/api/yonetim/...` | Yönetici işlemleri, giriş gerekir |

Kararlar, yönetici sonuçları açıklayana kadar hiçbir cevapta yer almaz. Kayıt kodunun yalnızca SHA-256 özeti saklanır.
