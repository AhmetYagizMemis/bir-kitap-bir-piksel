import { Link } from 'react-router-dom';
import { ComponentIcon } from '../components/icons/ComponentIcons';
import type { CanvasStatsResponse } from '../types/api';

interface HomePageProps {
  stats: CanvasStatsResponse | null;
}

export function HomePage({ stats }: HomePageProps) {
  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-14">
      {/* Editorial Intro */}
      <section className="border-b border-[#DCD4C3] pb-10 space-y-6">
        <p className="font-mono text-xs uppercase tracking-widest text-[#1E4D3B]">
          Köy Okulu Kütüphanesi Dayanışma Tuvali
        </p>
        <h1 className="font-serif text-3xl sm:text-5xl font-semibold text-[#1A2332] leading-tight max-w-3xl">
          Her hücre bir dayanışma izi, her iz büyüyen bir köy okulu kütüphanesi.
        </h1>
        <p className="text-base sm:text-lg text-[#4A5568] max-w-2xl leading-relaxed">
          Bir Kitap, Bir Piksel; ihtiyaç sahibi bir köy okulunun kütüphanesine kitap, defter, fen seti ve çalışma alanları kazandırmayı hedefleyen 100x100 hücrelik ortak bir dijital tuvaldir.
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link
            to="/tuval"
            className="px-5 py-3 text-sm font-medium bg-[#1E4D3B] text-[#F8F5EE] hover:bg-[#15382A]"
          >
            100x100 Tuvale Geç
          </Link>
          <Link
            to="/kayit"
            className="px-5 py-3 text-sm font-medium border border-[#1A2332] text-[#1A2332] hover:bg-[#EFE9DC]"
          >
            Ücretsiz 10 Token ile Katıl
          </Link>
        </div>

        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4">
            <div className="border border-[#DCD4C3] bg-[#FDFBF7] p-3.5">
              <div className="font-mono text-xs text-[#4A5568]">Tuval Doluluğu</div>
              <div className="font-mono text-xl font-semibold text-[#1A2332] mt-1">
                %{stats.occupancy_percentage}
              </div>
            </div>
            <div className="border border-[#DCD4C3] bg-[#FDFBF7] p-3.5">
              <div className="font-mono text-xs text-[#4A5568]">Yerleştirilen Kalem</div>
              <div className="font-mono text-xl font-semibold text-[#1A2332] mt-1">
                {stats.total_placed_components}
              </div>
            </div>
            <div className="border border-[#DCD4C3] bg-[#FDFBF7] p-3.5">
              <div className="font-mono text-xs text-[#4A5568]">Toplam Token Desteği</div>
              <div className="font-mono text-xl font-semibold text-[#1E4D3B] mt-1">
                {stats.total_tokens_used}
              </div>
            </div>
            <div className="border border-[#DCD4C3] bg-[#FDFBF7] p-3.5">
              <div className="font-mono text-xs text-[#4A5568]">Katkı Veren Kişi</div>
              <div className="font-mono text-xl font-semibold text-[#1A2332] mt-1">
                {stats.total_donors}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Three Steps */}
      <section aria-labelledby="how-it-works-heading" className="space-y-6">
        <h2 id="how-it-works-heading" className="font-serif text-2xl font-semibold text-[#1A2332]">
          Nasıl Çalışır?
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <article className="border border-[#DCD4C3] bg-[#FDFBF7] p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold text-[#1E4D3B]">ADIM 01</span>
              <ComponentIcon componentId="story_book" className="w-6 h-6" />
            </div>
            <h3 className="font-serif text-lg font-semibold text-[#1A2332]">
              Niyetini Yaz veya Seç
            </h3>
            <p className="text-sm text-[#4A5568] leading-relaxed">
              Onaylı 24 eğitim materyalinden birini doğrudan katalogdan seçin ya da niyetinizi yazın; karar katmanı uygun bileşeni sizin için işaretlesin.
            </p>
          </article>

          <article className="border border-[#DCD4C3] bg-[#FDFBF7] p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold text-[#1E4D3B]">ADIM 02</span>
              <ComponentIcon componentId="microscope" className="w-6 h-6" />
            </div>
            <h3 className="font-serif text-lg font-semibold text-[#1A2332]">
              Konumu Belirle ve Onayla
            </h3>
            <p className="text-sm text-[#4A5568] leading-relaxed">
              100x100 tuval üzerinde boş bir alan seçin ya da daha yüksek değerli bir eğitim setiyle mevcut alanın değerini büyütün. Onayınız olmadan token harcanmaz.
            </p>
          </article>

          <article className="border border-[#DCD4C3] bg-[#FDFBF7] p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold text-[#1E4D3B]">ADIM 03</span>
              <ComponentIcon componentId="bookshelf" className="w-6 h-6" />
            </div>
            <h3 className="font-serif text-lg font-semibold text-[#1A2332]">
              Dayanışma Büyüsün
            </h3>
            <p className="text-sm text-[#4A5568] leading-relaxed">
              Yapılan her yerleştirme ortak tuvalde kalıcı olarak görünür. Tüm token hareketleri kayıtlı ve şeffaf bir defterde (ledger) izlenir.
            </p>
          </article>
        </div>
      </section>

      {/* Token Economy & Transparency */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-[#DCD4C3] pt-10">
        <div className="space-y-3">
          <h2 className="font-serif text-xl font-semibold text-[#1A2332]">
            Token Sistemi ve Şeffaflık
          </h2>
          <p className="text-sm text-[#4A5568] leading-relaxed">
            İlk kez kayıt olan her kullanıcıya platformu deneyimlemesi için tek seferlik{' '}
            <strong className="font-mono text-[#1E4D3B]">10 ücretsiz token</strong> tanımlanır.
            Daha büyük eğitim setleri eklemek isteyen kullanıcılar Shopier üzerinden +10, +25 veya +50 token paketleri yükleyebilir.
          </p>
          <p className="text-sm text-[#4A5568] leading-relaxed">
            <strong>Önemli bilgilendirme:</strong> Tuvaldeki bileşenler ve token paketleri köy okulu kütüphane kampanyasının görsel dayanışma birimlerini temsil eder. Token satın alımı, belirli bir fiziksel ürünün tekil bir öğrenciye doğrudan teslimatı garantisi yerine okulun öncelikli kütüphane ve kırtasiye ihtiyaç havuzuna katkı sağlar.
          </p>
        </div>

        <div className="border border-[#DCD4C3] bg-[#EFE9DC] p-5 space-y-3">
          <h2 className="font-serif text-xl font-semibold text-[#1A2332]">
            Desteklenen Köy Okulu ve Çocuklar
          </h2>
          <p className="text-sm text-[#1A2332] leading-relaxed">
            Kampanyanın hedefi; kırsal bölgedeki bir köy okulunda öğrencilerin hikâye kitaplarına, ansiklopedilere, temel fen deney araçlarına ve ferah bir okuma köşesine erişmesini sağlamaktır.
          </p>
          <p className="font-mono text-xs text-[#4A5568]">
            &ldquo;Yapay zekâ karar verir, kod uygular, insanlar iyiliği büyütür.&rdquo;
          </p>
          <div className="pt-2">
            <Link
              to="/tuval"
              className="inline-block px-4 py-2 text-sm font-medium bg-[#1A2332] text-[#F8F5EE] hover:bg-[#1E4D3B]"
            >
              Tuvali İncele ve Destek Ol
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
