export const MESSAGES = Object.freeze({
  // Auth
  AUTH_EMAIL_EXISTS: 'Bu e-posta adresi ile zaten bir hesap bulunuyor.',
  AUTH_USERNAME_EXISTS: 'Bu kullanıcı adı zaten kullanılıyor.',
  AUTH_INVALID_CREDENTIALS: 'E-posta veya şifre hatalı.',
  AUTH_UNAUTHORIZED: 'Bu işlem için giriş yapmanız gerekiyor.',
  AUTH_INVALID_TOKEN: 'Oturum bilginiz geçersiz veya süresi dolmuş. Lütfen tekrar giriş yapın.',
  AUTH_SIGNUP_BONUS_DESC: 'İlk kayıt hediye tokenı (10 Token)',

  // Decision Model (static templates only — zero generative text)
  DECISION_NOT_FOUND: 'Bu isteğe uygun bir bileşen bulunamadı.',
  DECISION_UNSUPPORTED: 'İstenen özellik şu anda desteklenmiyor.',
  DECISION_SERVICE_UNAVAILABLE: 'Karar servisine şu anda ulaşılamıyor.',
  DECISION_INVALID_OUTPUT: 'Karar servisi geçerli bir yanıt üretemedi.',

  // General API
  VALIDATION_ERROR: 'Gönderilen veriler geçersiz.',
  INVALID_JSON: 'Geçersiz JSON istek gövdesi.',
  RATE_LIMIT_EXCEEDED: 'Çok fazla istek gönderdiniz. Lütfen kısa bir süre sonra tekrar deneyin.',
  NOT_FOUND: 'İstenen kaynak bulunamadı.',
  INTERNAL_ERROR: 'Beklenmeyen bir sunucu hatası oluştu.',

  // Canvas & Token Economy
  CANVAS_CONFIRMATION_REQUIRED: 'İşlemi tamamlamak için açık onay gereklidir.',
  CANVAS_OUT_OF_BOUNDS: 'Seçilen bileşen tuval sınırlarının dışına taşıyor.',
  CANVAS_CELLS_OCCUPIED: 'Seçilen hücreler dolu. Boş bir alan seçin veya üzerine yazma işlemini kullanın.',
  CANVAS_NO_OVERLAP_TO_OVERWRITE: 'Üzerine yazma işlemi yalnızca dolu hücrelerde yapılabilir.',
  CANVAS_OVERWRITE_COST_TOO_LOW:
    'Yeni bileşenin maliyeti, kaldırılacak mevcut bileşenlerin toplam maliyetinden kesinlikle yüksek olmalıdır.',
  CANVAS_FEATURE_NOT_SUPPORTED: 'Seçilen bileşen bu özelliği desteklemiyor.',
  TOKEN_INSUFFICIENT_BALANCE: 'Bu işlem için yeterli token bakiyeniz bulunmuyor.',

  // Payment & Shopier OSB
  PAYMENT_INVALID_PACKAGE: 'Geçersiz token paketi seçildi.',
  PAYMENT_LINK_NOT_CONFIGURED:
    'Bu token paketi için Shopier ödeme bağlantısı henüz yapılandırılmamış.',
  PAYMENT_ORDER_NOT_FOUND: 'Sipariş kaydı bulunamadı.',
  PAYMENT_ORDER_FORBIDDEN: 'Bu sipariş kaydına erişim yetkiniz yok.',
  PAYMENT_WEBHOOK_MISCONFIGURED: 'Shopier OSB doğrulama bilgileri yapılandırılmamış.',
  PAYMENT_WEBHOOK_MISSING_PARAMS: 'Eksik webhook parametreleri.',
  PAYMENT_WEBHOOK_INVALID_SIGNATURE: 'Geçersiz Shopier OSB imzası.',
  PAYMENT_WEBHOOK_INVALID_PAYLOAD: 'Geçersiz Shopier OSB sipariş verisi.',
  PAYMENT_WEBHOOK_TEST_BLOCKED: 'Production ortamında test veya mock ödeme bildirimleri kabul edilmez.',
  PAYMENT_WEBHOOK_USER_MISMATCH: 'Sipariş sahibi ile ödeme bilgileri eşleşmiyor.',
  PAYMENT_PRICE_NOT_CONFIGURED:
    'Bu token paketi için beklenen ödeme tutarı sunucuda yapılandırılmamış.',
  PAYMENT_PRICE_MISMATCH: 'Ödeme tutarı beklenen paket fiyatıyla eşleşmiyor.',
  PAYMENT_CURRENCY_MISMATCH: 'Ödeme para birimi beklenen para birimiyle eşleşmiyor.',
  PAYMENT_ALREADY_PROCESSED: 'Bu sipariş referansı daha önce farklı bir ödeme ile tamamlanmış.',
  PAYMENT_FAILED: 'Ödeme başarısız olduğu için token yüklenmedi.',
  PAYMENT_NOTE_INSTRUCTION:
    'Ödeme sırasında Shopier sipariş notu/açıklaması alanına mutlaka aşağıdaki sipariş kodunu eksiksiz yazın:',
});

export function formatDecisionSelected(
  componentName: string,
  confidence: number,
  tokenCost: number
): string {
  const percent = Math.round(confidence * 100);
  return `Seçildi: ${componentName} (%${percent} eşleşme) — ${tokenCost} Token`;
}
