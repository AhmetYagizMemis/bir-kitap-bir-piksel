# Bir Kitap, Bir Piksel

İhtiyaç sahibi bir köy okulunun kütüphanesine kitap, defter, kırtasiye ve eğitim materyalleri kazandırmak amacıyla geliştirilen, **sıfır generative AI** kuralına bağlı deterministik ve etkileşimli **100x100 dayanışma tuvali** platformu.

> **"Yapay zekâ karar verir, kod uygular, insanlar iyiliği büyütür."**

---

## 1. Projenin Amacı ve Temel İlkeler
- Kullanıcılar kayıt olduklarında tek seferlik **10 ücretsiz token** alır ve 100x100 hücrelik ortak tuvale onaylı 24 eğitim materyalinden birini yerleştirebilir.
- Gemini API yalnızca **deterministik bir Decision Model** (`temperature: 0`, katı JSON şeması) olarak çalışır; HTML/CSS/JS/SVG veya serbest kullanıcı metni üretmez, fiyat değiştirmez, token harcamaz.
- Tüm bileşen boyutları, fiyatları ve izin verilen özellikleri kök dizindeki tekil kaynak `components.json` dosyasından okunur ve hem uygulama hem veritabanı katmanında değiştirilemez (frozen) tutulur.
- **Şeffaflık Notu:** Token paketleri köy okulu kütüphane kampanyasının görsel dayanışma birimlerini temsil eder; belirli bir ürünün tekil bir öğrenciye doğrudan teslimat garantisi vermez.

---

## 2. Kullanılan Teknolojiler
- **Frontend:** React 19, TypeScript 5.7, Vite 6, Tailwind CSS 4, React Router 7
- **Backend:** Node.js (v24+ yerleşik `node:sqlite`), Express 5, TypeScript, Zod, JWT (`jsonwebtoken`), Helmet, CORS, `express-rate-limit`
- **Decision Model:** Resmi `@google/genai` SDK (`gemini-3.8-flash`, Interactions API, `temperature: 0`, katı JSON şeması)
- **Ödeme:** Shopier ürün bağlantıları + Shopier OSB HMAC-SHA256 webhook doğrulaması
- **Test:** Node Test Runner (`node --test`), Vitest + Testing Library, Playwright (Chromium Masaüstü + Mobil)

---

## 3. Mimari ve Klasör Yapısı

```text
bir-kitap-bir-piksel/
├── components.json                # 24 onaylı bileşen (Single Source of Truth)
├── .env.example                   # Ortam değişkeni şablonu
├── index.html                     # Fraunces, Inter, JetBrains Mono fontları
├── src/                           # React + Vite + Tailwind frontend
│   ├── components/
│   │   ├── canvas/                # 100x100 DonationCanvas, ComponentCatalog, DecisionBox
│   │   ├── icons/                 # 24 statik editoryal SVG ikon
│   │   ├── layout/                # Kompakt editoryal Header
│   │   └── modal/                 # ConfirmActionModal, TokenModal
│   ├── constants/                 # components.json yükleyicisi
│   ├── hooks/                     # HttpOnly cookie destekli AuthProvider
│   ├── pages/                     # HomePage, CanvasPage, AuthPage, DashboardPage
│   ├── services/                  # Typed API istemcisi (credentials: 'include')
│   ├── styles/                    # Warm Editorial / Notebook CSS
│   └── types/                     # Backend sözleşmeleriyle birebir API tipleri
├── server/                        # Node.js + Express + SQLite backend
│   ├── src/
│   │   ├── config/                # env.ts, validateProductionReadiness, componentsCatalog.ts
│   │   ├── controllers/           # auth, decision, canvas, token, payment
│   │   ├── database/              # schema.sql, db.ts (WAL, FK, BEGIN IMMEDIATE)
│   │   ├── middleware/            # auth (Bearer + Cookie), csrf (Origin/Referer), error
│   │   ├── routes/                # Express Router modülleri
│   │   ├── schemas/               # Zod doğrulama şemaları
│   │   ├── services/              # auth, decision, canvas, token, payment
│   │   └── utils/                 # password (scrypt), jwt, cookies, shopier, messages
│   └── tests/                     # Aşama 1–7 otomatik backend testleri
├── e2e/                           # Playwright gerçek tarayıcı E2E testleri
└── scripts/
    ├── test-shopier-webhook.js    # Yerel Shopier OSB test script'i (production'da engelli)
    └── backup-db.mjs              # Çevrimiçi güvenli SQLite (VACUUM INTO) yedekleme script'i
```

---

## 4. Gereksinimler
- **Node.js `>= 24.0.0`** (yerleşik `node:sqlite` ve TypeScript çalıştırma desteği için)
- **npm `>= 10`**

---

## 5. Kurulum Adımları

```bash
# 1. Kök dizinde frontend bağımlılıklarını kurun
npm install

# 2. Backend bağımlılıklarını kurun
cd server
npm install
cd ..

# 3. Ortam değişkenlerini hazırlayın (.env dosyası .gitignore içindedir)
cp .env.example .env
```

`.env` dosyasını açıp en azından `JWT_SECRET` (production için en az 32 karakter) değerini girin.

---

## 6. Ortam Değişkenleri (`.env`)

| Değişken | Zorunlu | Varsayılan | Açıklama |
|---|---|---|---|
| `NODE_ENV` | Hayır | `development` | `development`, `test` veya `production` |
| `PORT` | Hayır | `3001` | Backend HTTP portu |
| `DATABASE_PATH` | Production'da kalıcı yol | `./server/data/bir-kitap-bir-piksel.sqlite` | SQLite veritabanı dosya yolu (`production`'da `:memory:` engellenir) |
| `CANVAS_COLUMNS` / `CANVAS_ROWS` | Hayır | `100` / `100` | Tuval hücre boyutları |
| `JWT_SECRET` | **Evet** | — | En az 16 (production'da **32+**) karakter gizli anahtar |
| `JWT_EXPIRES_IN` | Hayır | `7d` | Oturum ve cookie süresi |
| `CORS_ORIGIN` | Evet | `http://localhost:5173` | İzin verilen frontend origin'leri (virgülle ayrılabilir) |
| `SERVE_FRONTEND_DIST` | Hayır | `false` | `true` ise backend tek sunucuda `dist/` klasörünü sunar |
| `GEMINI_API_KEY` | Canlı `/api/decide` için | — | Google Gemini API anahtarı (asla frontend'e taşınmaz) |
| `GEMINI_MODEL` | Hayır | `gemini-3.8-flash` | Decision Model sürümü |
| `GEMINI_TIMEOUT_MS` | Hayır | `10000` | Decision Model zaman aşımı (ms) |
| `SHOPIER_OSB_USERNAME` | Canlı ödeme için | — | Shopier OSB kullanıcı adı |
| `SHOPIER_OSB_KEY` | Canlı ödeme için | — | Shopier OSB gizli anahtarı |
| `SHOPIER_LINK_10/25/50` | Canlı ödeme için | — | Shopier ürün HTTPS bağlantıları |
| `SHOPIER_PRICE_10/25/50` | Canlı ödeme için | `0` | Shopier panelindeki gerçek paket fiyatları (kuruş hassasiyetinde doğrulanır) |
| `SHOPIER_CURRENCY` | Hayır | `0` | Beklenen para birimi (`0`=TL/TRY, `1`=USD, `2`=EUR) |

---

## 7. Geliştirme Ortamında Başlatma

İki ayrı terminalde çalıştırın:

```bash
# Terminal 1 — Backend API (http://127.0.0.1:3001)
cd server
npm run dev

# Terminal 2 — Frontend Vite Dev Server (http://localhost:5173, /api -> 3001 proxy)
npm run dev
```

---

## 8. Testler ve Production Build

```bash
# Backend tip kontrolü ve tüm testler (Aşama 1–7)
cd server
npm run typecheck
npm test

# Frontend tip kontrolü, Vitest birim/entegrasyon testleri ve production build
cd ..
npm run typecheck
npm test
npm run build

# Playwright gerçek tarayıcı E2E testleri (Masaüstü + Mobil, izole geçici DB)
npm run test:e2e
```

---

## 9. Shopier Yapılandırması ve Modern Webhook Geçiş Planı

### Mevcut OSB Yapılandırması
1. Shopier panelinde +10, +25 ve +50 Token ürünlerini oluşturun; HTTPS linklerini `SHOPIER_LINK_*` ve gerçek TL fiyatlarını `SHOPIER_PRICE_*` değişkenlerine girin.
2. Shopier Paneli → **Ayarlar → Otomatik Sipariş Bildirimi (OSB)** ekranında bildirim URL'sini `https://<alan-adiniz>/api/payment/shopier-webhook` olarak tanımlayın.
3. OSB doğrulama akışı:
   - `HMAC-SHA256(res + SHOPIER_OSB_USERNAME, SHOPIER_OSB_KEY)` sabit zamanlı (`crypto.timingSafeEqual`) doğrulanır.
   - `NODE_ENV=production` ortamında `istest=1` ve `x-mock-webhook` istekleri kesin olarak reddedilir (`403`).
   - Gelen `price` ve `currency` değerleri sunucudaki `SHOPIER_PRICE_*` ve `SHOPIER_CURRENCY` ile tam eşleşmelidir.
   - Aynı `shopier_order_id` tekrar geldiğinde token ikinci kez eklenmez (idempotent `200 success`); aynı `order_ref` farklı bir `shopier_order_id` ile gelirse `409` döner.

### İade ve İptal Politikası
- Mevcut `token_ledger` tablosu append-only (silinemez/güncellenemez) olarak tasarlanmıştır.
- Bir ödeme sonradan iade edilirse mevcut kayıt silinmez; ileride eklenecek `refund_adjustment` (negatif tutarlı) ledger kaydı ve yönetici/webhook onayı ile bakiye düzeltmesi yapılmalıdır. İade anında kullanıcının token'ları tuvalde harcanmışsa bakiye eksiye düşürülmez, durum denetim kaydına (`payment_audit_logs`) işlenir.

### Modern Shopier Webhook API Geçiş Planı (`developer.shopier.com/reference/webhooks`)
Shopier klasik OSB sistemini legacy olarak işaretlemektedir. Mevcut OSB akışı yalnızca `server/src/utils/shopier.ts` ve `PaymentService.processShopierWebhook` içinde izoledir. Modern Webhook API'ye geçiş için:
1. Yeni endpoint (örn. `POST /api/payment/shopier-webhook-v2`) eklenip Shopier Webhook aboneliğinden dönen imza başlığı (`Shopier-Signature`) ile ham istek gövdesi (`express.raw`) doğrulanır.
2. `order.created` / `order.refunded` olayları mevcut `payments` ve `token_ledger` transaction katmanına bağlanır; veritabanı şeması ve idempotency kuralları değişmeden korunur.
3. Geçiş döneminde OSB ve modern webhook paralel doğrulanıp OSB kademeli olarak kapatılır.

---

## 10. Veritabanı Yedekleme, Geri Yükleme ve Migration Stratejisi

- SQLite veritabanı `WAL` (Write-Ahead Logging) ve `PRAGMA foreign_keys = ON` modunda çalışır.
- **Çevrimiçi güvenli yedekleme** (sunucu çalışırken bile tutarlı kopya üretir):
  ```bash
  node scripts/backup-db.mjs
  ```
  Yedekler git-ignored `server/backups/` dizinine zaman damgalı olarak kaydedilir. Production'da günlük `cron` veya systemd timer ile uzak depolamaya (S3/GCS/B2) kopyalanması önerilir.
- **Geri yükleme:**
  1. Sunucuyu durdurun.
  2. Mevcut `.sqlite`, `-wal`, `-shm` dosyalarını güvenli bir yere taşıyın.
  3. Yedek `.sqlite` dosyasını `DATABASE_PATH` konumuna kopyalayıp sunucuyu başlatın.
- **Migration Stratejisi:** Şema değişiklikleri geriye dönük uyumlu `ALTER TABLE` veya versiyonlu `schema_migrations` SQL dosyalarıyla uygulanmalıdır; `token_ledger` ve `payments` tablolarında yıkıcı `DROP`/`TRUNCATE` yapılmaz.

---

## 11. Önerilen Deployment Mimarisi
- **Tek Sunucu (VPS / Render / Fly.io + Kalıcı Disk) + Ters Proxy (Caddy veya Nginx):**
  - `npm run build` ile oluşturulan `dist/` klasörü `SERVE_FRONTEND_DIST=true` ayarıyla doğrudan Express sunucusundan servis edilir (same-origin mimari -> CORS karmaşıklığı ve cross-site cookie sorunları sıfırlanır).
  - SQLite dosyası kalıcı disk birimine (persistent volume, örn. `/var/lib/bir-kitap-bir-piksel/db.sqlite`) bağlanır.
  - Caddy veya Nginx + Let's Encrypt ile otomatik HTTPS (TLS) sağlanır; `app.set('trust proxy', 1)` üretimde aktif olduğundan `Secure` çerezler ve rate limiter gerçek istemci IP'siyle çalışır.

---

## 12. Sık Karşılaşılan Hatalar
- **`JWT_SECRET must be at least 32 characters`:** Production'da güçlü, rastgele bir `JWT_SECRET` tanımlayın.
- **`503 DECISION_SERVICE_UNAVAILABLE`:** `.env` içinde geçerli `GEMINI_API_KEY` tanımlı değildir veya API zaman aşımına uğramıştır.
- **`503 PAYMENT_LINK_NOT_CONFIGURED` / `PAYMENT_PRICE_NOT_CONFIGURED`:** İlgili paket için `SHOPIER_LINK_*` veya `SHOPIER_PRICE_*` tanımlı değildir.
- **Sayfa yenilendiğinde oturum düşüyorsa:** Production ortamında `Secure` çerez yalnızca HTTPS üzerinden gönderilir; yerel HTTP geliştirmede `NODE_ENV=development` kullanın.
