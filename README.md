# Bir Kitap, Bir Piksel

İhtiyaç sahibi bir köy okulunun kütüphanesine kitap, defter, kırtasiye ve eğitim materyalleri kazandırmak amacıyla geliştirilen, **sıfır generative AI** kuralına bağlı deterministik ve etkileşimli **100x100 dayanışma tuvali** platformu.

> **"Yapay zekâ karar verir, kod uygular, insanlar iyiliği büyütür."**

---

## 1. Projenin Amacı ve Özellikleri

- **100x100 Etkileşimli Dayanışma Tuvali:** 10.000 hücrelik ortak tuval üzerinde 1x1, 2x2 ve 3x3 boyutlarındaki eğitim materyalleri gerçek kapladıkları alanla görüntülenir.
- **24 Onaylı ve Dondurulmuş Bileşen Kataloğu:** Tüm bileşen boyutları, token maliyetleri ve renk/rozet seçenekleri kök dizindeki tekil kaynak `components.json` dosyasından okunur; hem uygulama hem veritabanı katmanında değiştirilemez (frozen) tutulur.
- **Deterministik Niyet Eşleştirme (Sıfır Generative AI):** Kullanıcı doğal dille ne bağışlamak istediğini yazar; Gemini Decision Model yalnızca 24 onaylı bileşen arasından en uygun ID'yi seçer. HTML/CSS/JS/SVG veya serbest kullanıcı metni üretmez, fiyat belirlemez, token düşmez.
- **Atomik Token Ekonomisi ve Overwrite:**
  - Her yeni kullanıcı kayıt sırasında tek seferlik **10 ücretsiz token** alır (`signup_bonus`).
  - Boş hücrelere bileşen yerleştirme (`POST /api/canvas/place`) ve dolu hücrelerin üzerine daha yüksek maliyetli bileşenle net fark ödeyerek yerleştirme (`POST /api/canvas/overwrite`) işlemleri kullanıcı onayı olmadan gerçekleşmez.
  - Tüm token hareketleri silinemez ve güncellenemez (append-only) `token_ledger` tablosunda tutulur.
- **Güvenli Oturum Yönetimi:** `scrypt` şifre hashleme, HS256 JWT + `HttpOnly` / `SameSite=Lax` (production'da `Secure`) cookie oturumu ve cookie tabanlı mutasyonlarda `Origin`/`Referer` CSRF koruması.
- **Şeffaflık Notu:** Token paketleri köy okulu kütüphane kampanyasının görsel dayanışma birimlerini temsil eder; belirli bir ürünün tekil bir öğrenciye doğrudan teslimat garantisi vermez.

---

## 2. Kullanılan Teknolojiler

- **Frontend:** React 19, TypeScript 5.9, Vite 6, Tailwind CSS 4, React Router 7
- **Backend:** Node.js 24, Express 5, TypeScript, Zod, JWT (`jsonwebtoken`), Helmet, CORS, `express-rate-limit`
- **Veritabanı (Production):** Supabase PostgreSQL (`pg.Pool`, Supavisor Transaction Pooler port `6543`, RLS aktif)
- **Veritabanı (Yerel / Test Fallback):** Node.js yerleşik `node:sqlite` (`WAL` + `PRAGMA foreign_keys = ON`)
- **Decision Model:** Resmi `@google/genai` SDK (`temperature: 0`, katı JSON şeması)
- **Barındırma / Yayın:** Vercel (Statik SPA + Node.js 24 Serverless Functions, tek domain mimarisi)
- **Ödeme Altyapısı:** Shopier ürün bağlantıları + Shopier OSB HMAC-SHA256 webhook doğrulaması (gerçek hesap tanımlanana kadar güvenli kapalı mod)
- **Test:** Node Test Runner (`node --test`), Vitest + Testing Library, Playwright (Chromium Masaüstü + Mobil)

---

## 3. Sistem Mimarisi

```text
Tarayıcı (React 19 + Vite SPA)
        │  Same-origin relative /api/* (credentials: include)
        ▼
Vercel Edge & Rewrites (vercel.json)
  ├── /((?!api(?:/|$)).*)  ──▶  dist/index.html (Statik SPA & 24 statik SVG ikon)
  └── /api/(.*)            ──▶  api/index.ts (Vercel Serverless Function, fra1)
                                    │
                                    ├── Express 5 App (server/src/app.ts)
                                    │     ├── Helmet, CORS, Rate Limit, CSRF Origin Guard
                                    │     ├── Auth (HS256 JWT + HttpOnly Cookie)
                                    │     └── AppRepository ──▶ PgRepository (pg.Pool, max <= 2)
                                    │                                 │
                                    │                                 ▼
                                    │                  Supabase PostgreSQL (eu-central-1)
                                    │                  Supavisor Transaction Pooler :6543
                                    │
                                    ├── POST /api/decide ──▶ Gemini Decision Model (Backend-only)
                                    └── POST /api/payment/shopier-webhook ──▶ Shopier OSB (HMAC-SHA256)
```

---

## 4. Frontend ve Backend Klasör Yapısı

```text
bir-kitap-bir-piksel/
├── api/
│   └── index.ts                   # Vercel Serverless Function giriş noktası (singleton pg.Pool + Express)
├── vercel.json                    # Build, install (--include=dev) ve SPA / API rewrite kuralları
├── components.json                # 24 onaylı bileşen (Single Source of Truth)
├── .env.example                   # Ortam değişkeni şablonu (gerçek gizli değer içermez)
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
├── server/                        # Node.js + Express backend
│   ├── src/
│   │   ├── app.ts                 # Express 5 uygulama fabrikası (yerel ve serverless ortak)
│   │   ├── index.ts               # Yerel geliştirme sunucusu giriş noktası
│   │   ├── config/                # env.ts, validateProductionReadiness, componentsCatalog.ts
│   │   ├── controllers/           # auth, decision, canvas, token, payment
│   │   ├── database/
│   │   │   ├── pg.ts              # pg.Pool (Supavisor Transaction Mode), withPgTransaction
│   │   │   ├── schema.pg.sql      # PostgreSQL şeması, trigger, indeks ve RLS kuralları
│   │   │   ├── seed-components.pg.sql # 24 bileşenli katalog seed SQL'i
│   │   │   ├── repositories/      # AppRepository arayüzü, PgRepository, SqliteRepository
│   │   │   ├── db.ts              # Yerel/test SQLite bağlantısı (WAL, FK, BEGIN IMMEDIATE)
│   │   │   └── schema.sql         # Yerel/test SQLite şeması
│   │   ├── middleware/            # auth (Bearer + Cookie), csrf (Origin/Referer), error
│   │   ├── routes/                # Express Router modülleri
│   │   ├── schemas/               # Zod doğrulama şemaları
│   │   ├── services/              # auth, decision, canvas, token, payment (async/await)
│   │   └── utils/                 # password (scrypt), jwt, cookies, shopier, messages
│   └── tests/                     # Aşama 1–7 + PostgreSQL birim/entegrasyon testleri
├── e2e/                           # Playwright gerçek tarayıcı E2E testleri (Masaüstü + Mobil)
└── scripts/
    ├── test-shopier-webhook.js    # Yerel Shopier OSB test script'i (production'da engelli)
    └── backup-db.mjs              # Yerel SQLite (VACUUM INTO) yedekleme script'i
```

---

## 5. Supabase PostgreSQL Veritabanı Mimarisi

Production veritabanı Supabase PostgreSQL (`eu-central-1`) üzerinde çalışır:

- **9 Tablo:** `users`, `components`, `canvas_items`, `canvas_cells`, `token_ledger`, `payments`, `canvas_history`, `system_locks`, `payment_audit_logs`.
- **27 İndeks ve Kısıtlama:** Foreign key ilişkileri, `CHECK (token_balance >= 0)`, tekil `signup_bonus` kısmi benzersiz indeksi, hücre çakışmasını engelleyen `(x, y)` benzersizliği, ödeme idempotency için benzersiz `order_ref` ve `shopier_order_id`, finansal tutarlar için `NUMERIC(12,2)`.
- **5 Değişmezlik (Immutability) Trigger'ı:**
  - `components` tablosu (24 sabit bileşen) runtime `INSERT`, `UPDATE`, `DELETE` işlemlerine kapalıdır.
  - `token_ledger` tablosu append-only olarak `UPDATE` ve `DELETE` işlemlerine kapalıdır.
- **Row Level Security (RLS):** 9/9 tabloda RLS etkinleştirilmiştir; `anon` ve `authenticated` rollerine doğrudan tablo erişim politikası verilmemiştir. Tüm veritabanı erişimi yalnızca backend sunucusu üzerinden gerçekleşir.
- **Eş Zamanlılık ve Atomiklik:** Supavisor Transaction Pooler (port `6543`) ile uyumlu isimsiz parametreli sorgular (`$1, $2`), token hareketlerinde `SELECT ... FOR UPDATE`, tuval yerleştirme/overwrite işlemlerinde `pg_advisory_xact_lock` kullanılır.

---

## 6. Gemini Karar Mekanizması (`POST /api/decide`)

- Gemini API yalnızca backend üzerinden (`server/src/services/decision.service.ts`) çağrılır; API anahtarı frontend bundle'ına kesinlikle taşınmaz.
- `temperature: 0` ve katı JSON `responseSchema` kullanılır.
- Dönen JSON, backend'de `DecisionModelOutputSchema` (Zod) ve dondurulmuş `components.json` kataloğu ile doğrulanır.
- Katalogda olmayan ID, serbest metin veya desteklenmeyen özellik çıktıları reddedilir; kullanıcıya yalnızca statik mesaj şablonları (`server/src/utils/messages.ts`) gösterilir.
- Model hiçbir zaman kullanıcı adına yerleştirme yapmaz veya token düşmez; kullanıcı her zaman açık onay verir.

---

## 7. Yerel Geliştirme Ortamı Kurulumu

### Gereksinimler
- **Node.js `>= 24.0.0`**
- **npm `>= 10`**

### Kurulum Adımları
```bash
# 1. Kök dizinde bağımlılıkları kurun
npm install

# 2. Backend bağımlılıklarını kurun
cd server
npm install
cd ..

# 3. Ortam değişkenleri dosyasını oluşturun (.env dosyası .gitignore içindedir)
cp .env.example .env
```

`.env` dosyasını açarak yerel geliştirme için gerekli değerleri girin (`DATABASE_URL` tanımlıysa PostgreSQL, tanımlı değilse yerel geliştirme/test için SQLite kullanılır).

### Geliştirme Sunucularını Başlatma
İki ayrı terminalde çalıştırın:

```bash
# Terminal 1 — Backend API (http://127.0.0.1:3001)
cd server
npm run dev

# Terminal 2 — Frontend Vite Dev Server (http://localhost:5173, /api -> 3001 proxy)
npm run dev
```

---

## 8. Gerekli Environment Variable İsimleri

Aşağıda kullanılan ortam değişkenlerinin yalnızca isimleri ve amaçları listelenmiştir. **Gerçek gizli anahtarları, veritabanı şifrelerini veya `.env` dosyasını kesinlikle Git deposuna eklemeyin.**

| Değişken Adı | Kapsam | Zorunluluk | Açıklama |
|---|---|---|---|
| `NODE_ENV` | Backend | Production'da zorunlu | `development`, `test` veya `production` |
| `DATABASE_URL` | Backend | Production'da zorunlu | Supabase PostgreSQL Transaction Pooler (port `6543`) bağlantı URI'si |
| `PG_POOL_MAX` | Backend | Önerilen | `pg.Pool` maksimum bağlantı sayısı (Vercel Serverless için `1` veya `2`) |
| `DATABASE_PATH` | Backend | Yalnızca yerel SQLite fallback | Yerel SQLite dosya yolu |
| `JWT_SECRET` | Backend | **Zorunlu** | HS256 JWT imzalama anahtarı (production'da en az 32 rastgele karakter) |
| `JWT_EXPIRES_IN` | Backend | Opsiyonel | JWT ve oturum çerezi geçerlilik süresi (varsayılan `7d`) |
| `CORS_ORIGIN` | Backend | **Zorunlu** | İzin verilen frontend origin adresi (ör. production domain) |
| `GEMINI_API_KEY` | Backend | Canlı `/api/decide` için | Google AI Studio Gemini API anahtarı |
| `GEMINI_MODEL` | Backend | Opsiyonel | Decision Model sürümü (production'da `gemini-3.1-flash-lite`) |
| `GEMINI_TIMEOUT_MS` | Backend | Opsiyonel | Decision Model istek zaman aşımı (ms) |
| `CANVAS_COLUMNS` | Backend | Opsiyonel | Tuval sütun sayısı (varsayılan `100`) |
| `CANVAS_ROWS` | Backend | Opsiyonel | Tuval satır sayısı (varsayılan `100`) |
| `SHOPIER_OSB_USERNAME` | Backend | Canlı ödeme için | Shopier OSB kullanıcı adı |
| `SHOPIER_OSB_KEY` | Backend | Canlı ödeme için | Shopier OSB gizli anahtarı |
| `SHOPIER_LINK_10` | Backend | Canlı ödeme için | +10 Token Shopier ürün bağlantısı |
| `SHOPIER_LINK_25` | Backend | Canlı ödeme için | +25 Token Shopier ürün bağlantısı |
| `SHOPIER_LINK_50` | Backend | Canlı ödeme için | +50 Token Shopier ürün bağlantısı |
| `SHOPIER_PRICE_10` | Backend | Canlı ödeme için | +10 Token beklenen fiyat tutarı |
| `SHOPIER_PRICE_25` | Backend | Canlı ödeme için | +25 Token beklenen fiyat tutarı |
| `SHOPIER_PRICE_50` | Backend | Canlı ödeme için | +50 Token beklenen fiyat tutarı |
| `SHOPIER_CURRENCY` | Backend | Opsiyonel | Beklenen Shopier para birimi kodu (`0`=TRY, `1`=USD, `2`=EUR) |
| `PORT` | Backend | Yalnızca yerel sunucu | Yerel Express dinleme portu (varsayılan `3001`) |
| `SERVE_FRONTEND_DIST` | Backend | Yalnızca yerel/tek sunucu | `true` ise Express `dist/` klasörünü servis eder |
| `TEST_DATABASE_URL` | Test | Opsiyonel (izole test DB) | Canlı PostgreSQL entegrasyon/yarış koşulu testleri için ayrı test DB URI'si |

---

## 9. Test Komutları

```bash
# Backend TypeScript kontrolü ve otomatik testler
cd server
npm run typecheck
npm test

# Frontend TypeScript kontrolü, Vitest testleri ve production build
cd ..
npm run typecheck
npm test
npm run build

# Playwright gerçek tarayıcı E2E testleri (Masaüstü 1280x800 + Mobil 390x844, izole geçici DB)
npm run test:e2e
```

> **Not:** Canlı PostgreSQL entegrasyon ve eş zamanlılık testleri (`TEST_DATABASE_URL`) production veritabanını korumak için yalnızca ayrı bir test veritabanı URI'si verildiğinde çalışır; tanımlı değilse otomatik olarak atlanır.

---

## 10. Vercel Deployment Yapısı

Proje tek bir Vercel projesi altında aynı domain'den sunulur:

- **Framework:** `vite` | **Node.js Runtime:** `24.x` | **Function Bölgesi:** `fra1` (Supabase `eu-central-1` ile aynı bölge)
- **`vercel.json` Yapılandırması:**
  - `installCommand`: `npm install --include=dev` (`NODE_ENV=production` aktifken `tsc` ve `vite` kurulumunu garanti eder)
  - `buildCommand`: `npm run build` (`dist/` çıktı dizini)
  - `/api/(.*)` → `/api` (`api/index.ts` Serverless Function; `app.listen()` çağrılmaz, modül seviyesi tekil `pg.Pool` kullanılır)
  - `/((?!api(?:/|$)).*)` → `/index.html` (React Router SPA yönlendirmesi)
- **TypeScript ESM Uyumluluğu:** `tsconfig.json` ve `server/tsconfig.json` içerisinde `"rewriteRelativeImportExtensions": true` etkinleştirilmiştir.
- **Deployment Protection (SSO):** Vercel takım varsayılanı olarak `all_except_custom_domains` SSO koruması etkin olabilir; dış kullanıcıların `*.vercel.app` adresine erişebilmesi için Deployment Protection ayarı manuel olarak kapatılmalı veya özel alan adı (custom domain) bağlanmalıdır.

---

## 11. Henüz Tamamlanmamış Entegrasyonlar ve Sınırlamalar

1. **Shopier Canlı Ödeme (Dış Hesap Bekliyor):** Gerçek Shopier satıcı hesabı, ürün bağlantıları (`SHOPIER_LINK_*`), gerçek paket fiyatları (`SHOPIER_PRICE_*`) ve OSB kimlik bilgileri tanımlanmadığı için ödeme akışı güvenli kapalı moddadır (`available: false`). Ayrıca Shopier klasik OSB'yi legacy olarak işaretlediği için ileride modern Shopier Webhook API'sine geçiş planlanmalıdır.
2. **Vercel Deployment Protection / SSO (Manuel İşlem):** Projede Vercel SSO koruması açık durumdadır; herkese açık erişim için Vercel Dashboard üzerinden kapatılması veya özel alan adı bağlanması gerekir.
3. **Canlı Üretimde Yazma Gerektiren Akışlar (Manuel Doğrulama):** Production veritabanını test verisiyle kirletmemek için canlı ortamda kullanıcı kayıt/giriş, `HttpOnly` cookie oturumu ve JWT gerektiren canlı `POST /api/decide` uç noktası çalıştırılmamıştır; bu akışlar yerel testlerde ve Playwright E2E'de doğrulanmıştır.
4. **İzole PostgreSQL Test Veritabanı:** Ayrı bir `TEST_DATABASE_URL` henüz tanımlanmadığı için 14 canlı PostgreSQL entegrasyon/yarış koşulu testi atlanmıştır (birim testleri ve SQLite tabanlı 71 backend testi geçmektedir).
5. **Serverless Rate Limiting:** `express-rate-limit` varsayılan bellek içi (in-memory) depolama kullanır; serverless ortamda soğuk başlangıçlar ve farklı instance'lar arasında paylaşılmaz. Yüksek trafikte Redis/Upstash tabanlı dağıtık rate limiting'e geçilmesi önerilir.
6. **Küçük Teknik Borç:** Runtime loglarında `express-rate-limit` default export deprecation uyarısı görülmektedir (`import { rateLimit }` ile giderilebilir).
