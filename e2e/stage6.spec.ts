import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';

const SCREENSHOT_DIR =
  process.env.E2E_SCREENSHOT_DIR ||
  path.resolve('e2e-screenshots');

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const API_DIRECT = 'http://127.0.0.1:3099';
const OSB_USER = 'e2e_osb_user';
const OSB_KEY = 'e2e_osb_secret_key';

function buildSignedOsbBody(payload: Record<string, unknown>): string {
  const resBase64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const hash = crypto
    .createHmac('sha256', OSB_KEY)
    .update(`${resBase64}${OSB_USER}`, 'utf8')
    .digest('hex');
  const form = new URLSearchParams();
  form.set('res', resBase64);
  form.set('hash', hash);
  return form.toString();
}

test('End-to-End full user journey (16 scenarios) across Desktop & Mobile', async ({
  page,
}, testInfo) => {
  const viewportTag = testInfo.project.name; // 'desktop' | 'mobile'
  const suffix = crypto.randomBytes(3).toString('hex');
  const username = `okur_${viewportTag}_${suffix}`;
  const email = `${username}@example.com`;
  const password = 'StrongPassword123!';

  // Offset coordinates by project so desktop & mobile runs don't collide on the shared temp DB
  const baseCellX = viewportTag === 'desktop' ? 2 : 12;
  const baseCellY = viewportTag === 'desktop' ? 2 : 12;

  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  // 1. Ana sayfanın açılması
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: /Her hücre bir dayanışma izi/i })
  ).toBeVisible();
  await expect(page.getByText(/Token Sistemi ve Şeffaflık/i)).toBeVisible();
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${viewportTag}-01-home.png`),
    fullPage: true,
  });

  // 2. Kullanıcı kaydı
  await page.getByRole('link', { name: /Kayıt Ol/i }).first().click();
  await page.getByLabel('Kullanıcı Adı').fill(username);
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre').fill(password);
  await page.getByRole('button', { name: /Kayıt Ol ve 10 Token Al/i }).click();

  // 5. 100x100 tuvalin yüklenmesi + HttpOnly cookie oturumu kontrolü
  await expect(page.getByTestId('canvas-grid')).toBeVisible();
  await expect(page.getByTestId('header-token-balance')).toHaveText('10 Token');
  await expect(page.getByText('100x100')).toBeVisible();

  // Verify HttpOnly cookie persists session across full page reload & zero localStorage token
  const lsLength = await page.evaluate(() => window.localStorage.length);
  expect(lsLength).toBe(0);
  await page.reload();
  await expect(page.getByTestId('header-token-balance')).toHaveText('10 Token');

  // 16a & 3. Çıkış ve tekrar giriş
  await page.getByRole('button', { name: 'Çıkış' }).click();
  await expect(page.getByRole('link', { name: 'Giriş Yap' }).first()).toBeVisible();

  await page.getByRole('link', { name: 'Giriş Yap' }).first().click();
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre').fill(password);
  await page.getByRole('button', { name: 'Giriş Yap' }).click();
  await expect(page.getByTestId('canvas-grid')).toBeVisible();
  await expect(page.getByTestId('header-token-balance')).toHaveText('10 Token');

  // Zoom controls check
  await page.getByRole('button', { name: 'Yakınlaştır', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Yakınlaştırmayı sıfırla' })).toHaveText('%122');
  await page.getByRole('button', { name: 'Yakınlaştırmayı sıfırla' }).click();
  await expect(page.getByRole('button', { name: 'Yakınlaştırmayı sıfırla' })).toHaveText('%100');

  // 6 & 11. Katalogdan 1x1 bileşen seçilmesi, onaysız token harcanmaması ve onaylı yerleştirme
  await page.getByTestId('catalog-item-pencil_set').click();
  const grid = page.getByTestId('canvas-grid');

  // Click cell (baseCellX, baseCellY) at default cellSize = 18px
  await grid.click({ position: { x: baseCellX * 18 + 9, y: baseCellY * 18 + 9 } });
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('Yerleştirme Onayı')).toBeVisible();

  // Cancel first -> confirm ZERO tokens spent without user confirmation
  await page.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(page.getByTestId('header-token-balance')).toHaveText('10 Token');

  // Now click again and confirm placement (10 -> 8 Token)
  await grid.click({ position: { x: baseCellX * 18 + 9, y: baseCellY * 18 + 9 } });
  await page.getByTestId('confirm-canvas-action-btn').click();
  await expect(page.getByTestId('header-token-balance')).toHaveText('8 Token');

  // 10 & 12. Çakışan bileşen için overwrite önizlemesi ve onay sonrası bakiye güncellemesi (Mikroskop 7 - Kalem 2 = 5 -> 8 - 5 = 3 Token)
  await page.getByTestId('catalog-item-microscope').click();
  await page
    .getByRole('button', { name: new RegExp(`Kalem & Silgi Seti, koordinat ${baseCellX}, ${baseCellY}`) })
    .click();
  await expect(page.getByText('Üzerine Yazma Onayı')).toBeVisible();
  await expect(page.getByText('Ödenecek Net Fark:')).toBeVisible();
  await page.getByTestId('confirm-canvas-action-btn').click();
  await expect(page.getByTestId('header-token-balance')).toHaveText('3 Token');

  // 9. Yetersiz token durumunun gösterilmesi (Dolu Kitaplık = 20 Token, bakiye = 3 Token)
  await page.getByTestId('catalog-item-bookshelf').click();
  await grid.click({ position: { x: (baseCellX + 4) * 18 + 9, y: baseCellY * 18 + 9 } });
  await expect(page.getByText(/yeterli token bakiyeniz bulunmuyor/i)).toBeVisible();
  await expect(page.getByTestId('confirm-canvas-action-btn')).toBeDisabled();
  await page.getByRole('button', { name: 'Vazgeç' }).click();

  // 13. Decision Model önerisinin doğru gösterilmesi
  await page
    .getByLabel('Bağış isteğiniz')
    .fill('Çocuklar için bir hikâye kitabı eklemek istiyorum.');
  await page.getByRole('button', { name: 'Uygun Bileşeni Bul' }).click();
  await expect(page.getByTestId('decision-result-box')).toContainText(
    'Seçildi: Hikaye Kitabı (%96 eşleşme) — 2 Token'
  );
  await expect(page.getByTestId('catalog-item-story_book')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  // 14 & 15. Token siparişi oluşturulması ve pending siparişin paid gibi gösterilmemesi
  await page.getByRole('button', { name: 'Token Yükle' }).click();
  await page.getByTestId('select-package-25').click();
  await expect(page.getByTestId('created-order-panel')).toBeVisible();
  const orderRef = (await page.getByTestId('order-ref-code').textContent())?.trim() ?? '';
  expect(orderRef).toMatch(/^BKBP-[A-F0-9]{16}$/);
  await expect(page.getByTestId('order-status-label')).toHaveText('Ödeme Bekleniyor');
  await expect(page.getByTestId('header-token-balance')).toHaveText('3 Token');

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${viewportTag}-02-token-modal.png`),
  });

  // Simulate real Shopier OSB webhook delivery to top up +25 tokens (3 -> 28) so we can verify 2x2 and 3x3 placements
  const webhookRes = await page.request.post(`${API_DIRECT}/api/payment/shopier-webhook`, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    data: buildSignedOsbBody({
      orderid: `E2E-SHP-${suffix}`,
      email,
      price: 250,
      currency: 0,
      customernote: `Sipariş notu ${orderRef}`,
      istest: 1,
    }),
  });
  expect(webhookRes.status()).toBe(200);
  expect(await webhookRes.text()).toBe('success');

  await page.getByRole('button', { name: 'Durumu Kontrol Et' }).click();
  await expect(page.getByTestId('order-status-label')).toHaveText('Ödendi (Token Eklendi)');
  await expect(page.getByTestId('header-token-balance')).toHaveText('28 Token');
  await page.getByRole('button', { name: 'Kapat' }).click();

  // 7. 2x2 bileşen yerleştirilmesi (Dünya Küresi — 7 Token -> 28 - 7 = 21 Token)
  await page.getByTestId('catalog-item-globe').click();
  await grid.click({ position: { x: (baseCellX + 3) * 18 + 9, y: baseCellY * 18 + 9 } });
  await page.getByTestId('confirm-canvas-action-btn').click();
  await expect(page.getByTestId('header-token-balance')).toHaveText('21 Token');

  // 8. 3x3 bileşen yerleştirilmesi (Dolu Kitaplık — 20 Token -> 21 - 20 = 1 Token)
  await page.getByTestId('catalog-item-bookshelf').click();
  await grid.click({ position: { x: (baseCellX + 6) * 18 + 9, y: baseCellY * 18 + 9 } });
  await page.getByTestId('confirm-canvas-action-btn').click();
  await expect(page.getByTestId('header-token-balance')).toHaveText('1 Token');

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${viewportTag}-03-canvas.png`),
    fullPage: true,
  });

  // 4. Kullanıcı panelinin açılması
  await page.getByRole('link', { name: 'Panelim' }).click();
  await expect(page.getByRole('heading', { name: 'Kullanıcı Paneli' })).toBeVisible();
  await expect(page.getByText('Defter toplamı: 1 Token')).toBeVisible();
  await expect(page.getByText(orderRef)).toBeVisible();
  await expect(page.getByText('Dolu Kitaplık', { exact: true })).toBeVisible();

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${viewportTag}-04-dashboard.png`),
    fullPage: true,
  });

  // 16. Kullanıcı çıkış işlemi
  await page.getByRole('button', { name: 'Çıkış Yap' }).click();
  await expect(
    page.getByRole('heading', { name: /Her hücre bir dayanışma izi/i })
  ).toBeVisible();

  // Filter out the expected initial unauthenticated /api/auth/me 401 console log from browser
  const unexpectedErrors = consoleErrors.filter((e) => !e.includes('401'));
  expect(unexpectedErrors).toEqual([]);
});
