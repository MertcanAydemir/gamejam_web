# PLAYBAÜN

Game Jam kayıt sitesi. Başvuru, tarayıcıda oynanan bir platform oyunu bölümü olarak yapılır: her `?` bloğu bir soru sorar, boru takım kodunu alır, bayrak kaydı tamamlar. Oynamak istemeyenler aynı bilgileri düz formla girebilir.

## Çalıştırma

Node.js 22.13 veya üstü gerekir.

```bash
npm install
cp .env.example .env
npm run dev
```

Site `http://localhost:3000` adresinde açılır. Testler: `npm test`

## Ayarlar (`.env`)

| Ayar | Anlamı |
| --- | --- |
| `PORT` | Sunucu portu |
| `SON_BASVURU` | Son başvuru anı, örneğin `2027-03-01T23:59:00+03:00`. Boşsa başvurular açık kalır. |
| `VERITABANI` | SQLite dosyasının yeri |
| `VEKIL_SAYISI` | Sitenin önündeki ters vekil sayısı |

## Dosyalar

| Dosya | Görevi |
| --- | --- |
| `public/fields.js` | Sorular ve doğrulama kuralları. Hem tarayıcı hem sunucu kullanır. |
| `public/game.js` | Oyun dünyası, fizik ve çizim |
| `public/app.js` | Pencereler, form ve sunucuyla konuşma |
| `server/app.js` | API ve güvenlik ayarları |
| `server/db.js` | Veritabanı |

## API

| İstek | Sonuç |
| --- | --- |
| `GET /api/jam` | Başvurular açık mı, son tarih ne |
| `POST /api/basvurular` | Yeni kayıt açar, kayıt kodunu bir kez döndürür |
| `GET /api/basvurular/benim` | `X-Kayit-Kodu` başlığındaki kodla kaydı getirir |
| `PUT /api/basvurular/benim` | Aynı kodla kaydı günceller; süre dolunca kapanır |

Kayıt kodunun yalnızca SHA-256 özeti saklanır.
