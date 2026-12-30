import { ArrowLeft, ArrowRight, Globe, Heart, Lock, MessageCircle, Mic, Sparkles, Gift, Compass, Check } from 'lucide-react';
import type { Language } from '../types';
import { MEDIA } from '../assets/media';
import { GAME_MODES } from '../data/content';
import { MediaImage } from './MediaImage';

interface LandingPageProps {
  lang: Language;
  onToggleLang: () => void;
  onGetStarted: () => void;
}

export function LandingPage({ lang, onToggleLang, onGetStarted }: LandingPageProps) {
  const isAr = lang === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  return (
    <div className="min-h-screen bg-[#0E0818] text-[#F7F1FC] overflow-x-hidden">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-[#0E0818]/90 backdrop-blur-md border-b border-[#2C1B45]">
        <div className="max-w-7xl mx-auto px-5 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark only */}
          <a
            href="#top"
            className="font-display-serif text-xl font-bold tracking-tight text-[#F7F1FC] whitespace-nowrap shrink-0"
          >
            LOVE DUEL
          </a>

          {/* Zone 2: 4 single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm text-[#C7B3DC]">
            <a href="#games" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              {isAr ? 'الألعاب' : 'Games'}
            </a>
            <a href="#world" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              {isAr ? 'عالمنا' : 'Our World'}
            </a>
            <a href="#love-ai" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              {isAr ? 'الذكاء الرومانسي' : 'Love AI'}
            </a>
            <a href="#privacy" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              {isAr ? 'الخصوصية' : 'Privacy'}
            </a>
          </nav>

          {/* Zone 3: 1 primary action */}
          <button
            type="button"
            onClick={onGetStarted}
            className="px-5 py-2.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isAr ? 'ابدأ الآن' : 'Start Playing'}
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Split Section */}
        <section className="max-w-7xl mx-auto px-5 lg:px-8 pt-12 pb-16 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-center space-y-6">
              <div className="flex items-center gap-2 text-xs text-[#F472B6]">
                <Heart className="w-3.5 h-3.5 fill-current" />
                <span dir="ltr">Two Hearts. One Game.</span>
                <span aria-hidden="true">·</span>
                <span>{isAr ? 'مخصص لشخصين فقط' : 'Built for two'}</span>
              </div>

              <h1 className="text-[clamp(2.2rem,4vw,3.6rem)] font-bold leading-[1.15] text-balance">
                {isAr
                  ? 'مساحتكما الخاصة للعب، والمفاجآت، وصناعة الذكريات.'
                  : 'Your private space to play, connect, and grow closer.'}
              </h1>

              <p className="text-base lg:text-lg text-[#C7B3DC] leading-relaxed max-w-[54ch]">
                {isAr
                  ? 'ادخلا معًا داخل غرفة خاصة بكود فريد من 6 أحرف. العبا 10 ألعاب تفاعلية بإجابات سرية تُكشف في لحظة واحدة، وتواصلا كتابيًا وصوتيًا مباشرًا.'
                  : 'Step into a private room unlocked by a 6-character code. Play 10 interactive games with locked secret answers revealed together, backed by live chat and voice.'}
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold transition-all glow-rose cursor-pointer"
                >
                  <span>{isAr ? 'أنشئ غرفتكما الخاصة' : 'Create Private Room'}</span>
                  <ArrowIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onToggleLang}
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-[#180F28] hover:bg-[#24173B] border border-[#352352] text-[#E9DDF7] text-sm font-medium transition-colors cursor-pointer"
                >
                  <Globe className="w-4 h-4 text-[#C084FC]" />
                  <span>{isAr ? 'English' : 'العربية'}</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 relative">
              <div className="h-full min-h-[300px] lg:min-h-[460px] rounded-2xl overflow-hidden border border-[#352352] relative glow-violet">
                <MediaImage
                  src={MEDIA.hero}
                  alt={isAr ? 'أمسية رومانسية مع فوانيس دافئة وأضواء مدينة بعيدة' : 'Romantic twilight rooftop terrace with glowing rose-gold lanterns'}
                  className="w-full h-full object-cover"
                  fallbackTitle="LOVE DUEL"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0E0818]/85 via-[#0E0818]/15 to-transparent" />
                <div className="absolute bottom-6 start-6 end-6 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p dir="ltr" className="font-display-serif text-2xl text-white">Two Hearts. One Game.</p>
                    <p className="text-sm text-[#E0CFE8] mt-1">
                      {isAr ? 'مزامنة لحظية · إجابات سرية محمية · مكالمات صوتية خاصة' : 'Real-time sync · Protected secret answers · Private voice calls'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Full-width 4-column Highlights Strip below hero */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 mt-12 pt-8 border-t border-[#2C1B45]">
            {[
              { value: '10', label: isAr ? 'ألعاب وتحديات مستقلة' : 'Distinct game modes' },
              { value: '2', label: isAr ? 'الحد الأقصى لكل غرفة' : 'Players max per room' },
              { value: '24h', label: isAr ? 'تجديد المفاجآت بتوقيت القاهرة' : 'Daily Cairo surprise reset' },
              { value: '100%', label: isAr ? 'خصوصية الإجابات السرية' : 'Locked until both submit' },
            ].map((item) => (
              <div key={item.label} className="space-y-1">
                <div className="text-2xl lg:text-3xl font-bold text-[#F7F1FC] tabular-nums">{item.value}</div>
                <div className="text-xs lg:text-sm text-[#B8A5CC]">{item.label}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 10 Games Section */}
        <section id="games" className="max-w-7xl mx-auto px-5 lg:px-8 py-16 border-t border-[#221536]">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs text-[#F472B6]">{isAr ? 'وضع اللعب التفاعلي' : 'Interactive Play'}</p>
              <h2 className="text-3xl font-bold text-balance">
                {isAr ? 'عشر ألعاب مصممة لتكتشفا بعضكما أكثر' : 'Ten games crafted to know each other deeply'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onGetStarted}
              className="text-sm text-[#F472B6] hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>{isAr ? 'ادخل غرفة اللعب' : 'Open game lobby'}</span>
              <ArrowIcon className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            {GAME_MODES.map((game, idx) => (
              <div
                key={game.id}
                className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-[#E11D74]/60 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="text-xs font-mono-code text-[#B8A5CC] tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </div>
                  <h3 className="text-base font-bold text-white leading-snug">
                    {isAr ? game.titleAr : game.titleEn}
                  </h3>
                  <p className="text-xs text-[#B8A5CC] leading-relaxed">
                    {isAr ? game.descAr : game.descEn}
                  </p>
                </div>
                <div className="text-[11px] text-[#E9DDF7]/70 pt-2 border-t border-[#2A1B42]">
                  {isAr ? 'كشف متزامن · نقاط فورية' : 'Simultaneous reveal · Live score'}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Our World & Daily Surprise Feature Showcase */}
        <section id="world" className="max-w-7xl mx-auto px-5 lg:px-8 py-16 border-t border-[#221536]">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl overflow-hidden flex flex-col">
              <div className="aspect-[16/10] overflow-hidden">
                <MediaImage
                  src={MEDIA.ourHome}
                  alt={isAr ? 'بيتنا الخاص الافتراضي' : 'Virtual cozy home living room'}
                  className="w-full h-full object-cover"
                  fallbackTitle={isAr ? 'بيتنا الخاص' : 'Our Home'}
                />
              </div>
              <div className="p-6 space-y-2">
                <h3 className="text-lg font-bold text-white">{isAr ? 'بيتنا الخاص وجزيرتنا' : 'Our Home & Island'}</h3>
                <p className="text-sm text-[#B8A5CC] leading-relaxed">
                  {isAr
                    ? 'افتحا غرف المنزل والديكورات ومناطق الجزيرة الرومانسية كلما جمعتما نقاطًا وإنجازات معًا.'
                    : 'Unlock new home rooms, decor accents, and twilight island landmarks using your shared points.'}
                </p>
              </div>
            </div>

            <div className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl overflow-hidden flex flex-col">
              <div className="aspect-[16/10] overflow-hidden">
                <MediaImage
                  src={MEDIA.memoryMuseum}
                  alt={isAr ? 'متحف الذكريات المشترك' : 'Private memory museum corridor'}
                  className="w-full h-full object-cover"
                  fallbackTitle={isAr ? 'متحف الذكريات' : 'Memory Museum'}
                />
              </div>
              <div className="p-6 space-y-2">
                <h3 className="text-lg font-bold text-white">{isAr ? 'متحف الذكريات ورسائل المستقبل' : 'Memories & Future Letters'}</h3>
                <p className="text-sm text-[#B8A5CC] leading-relaxed">
                  {isAr
                    ? 'وثّقا لحظاتكما المهمة على خط زمني جميل، واكتبا رسائل زمنية لا تُفتح قبل موعدها المحدد.'
                    : 'Keep your favorite dates and photos on a timeline, and seal time-locked letters until their unlock date.'}
                </p>
              </div>
            </div>

            <div className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl overflow-hidden flex flex-col">
              <div className="aspect-[16/10] overflow-hidden">
                <MediaImage
                  src={MEDIA.dailySurprise}
                  alt={isAr ? 'صندوق المفاجآت اليومية' : 'Daily surprise velvet keepsake box'}
                  className="w-full h-full object-cover"
                  fallbackTitle={isAr ? 'المفاجآت اليومية' : 'Daily Surprise'}
                />
              </div>
              <div className="p-6 space-y-2">
                <h3 className="text-lg font-bold text-white">{isAr ? 'مفاجآت يومية وStreak' : 'Daily Surprises & Streak'}</h3>
                <p className="text-sm text-[#B8A5CC] leading-relaxed">
                  {isAr
                    ? 'مفاجأة جديدة كل يوم بتوقيت القاهرة: أسئلة، هدايا افتراضية، تحديات لطيفة، ونظام أيام متتالية.'
                    : 'A fresh surprise every day on Cairo time: prompts, virtual gifts, notes, and a shared streak.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Love AI & Communication Split */}
        <section id="love-ai" className="max-w-7xl mx-auto px-5 lg:px-8 py-16 border-t border-[#221536]">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
            <div className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl p-8 space-y-5">
              <Sparkles className="w-6 h-6 text-[#C084FC]" />
              <h2 className="text-2xl font-bold">{isAr ? 'Love AI — رفيقكما الذكي' : 'Love AI — Your Couples Companion'}</h2>
              <p className="text-sm text-[#C7B3DC] leading-relaxed">
                {isAr
                  ? 'يعمل بأمان من جهة الخادم ليقترح أسئلة جديدة، وأفكار مواعيد، ورسائل رومانسية أو مضحكة، واختبارات مخصصة، مع احترام كامل لخصوصية المحادثات.'
                  : 'Runs securely server-side to suggest fresh questions, date ideas, heartfelt notes, and custom quizzes—while keeping every conversation strictly private.'}
              </p>
              <ul className="space-y-2.5 text-sm text-[#E9DDF7]">
                {[
                  isAr ? 'اختيار الأسلوب: رومانسي، مضحك، عفوي، أو ذكي' : 'Choose tone: romantic, funny, spontaneous, or smart',
                  isAr ? 'تقارير توافق ترفيهية فقط بدون أحكام علمية' : 'Playful entertainment-only compatibility reflections',
                  isAr ? 'لا يشارك محادثاتك الخاصة مع الطرف الآخر' : 'Private chats stay strictly visible to their owner',
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2.5">
                    <Check className="w-4 h-4 text-[#F472B6] shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div id="privacy" className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl p-8 space-y-5">
              <Lock className="w-6 h-6 text-[#F472B6]" />
              <h2 className="text-2xl font-bold">{isAr ? 'خصوصية حقيقية وتواصل مباشر' : 'True Privacy & Live Connection'}</h2>
              <p className="text-sm text-[#C7B3DC] leading-relaxed">
                {isAr
                  ? 'بُني LOVE DUEL بقواعد أمان صارمة تحصر كل غرفة بين شخصين فقط، وتخفي الإجابات السرية ورسائل المستقبل على مستوى قاعدة البيانات.'
                  : 'LOVE DUEL enforces strict security rules locking every room to two members, protecting secret answers and future letters right at the database level.'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="space-y-1.5">
                  <MessageCircle className="w-4 h-4 text-[#C084FC]" />
                  <h3 className="text-sm font-semibold">{isAr ? 'شات كتابي لحظي' : 'Live Text Chat'}</h3>
                  <p className="text-xs text-[#B8A5CC]">{isAr ? 'إيموجي، ردود، علامات قراءة، وحذف للجميع أو لنفسك.' : 'Stickers, replies, read receipts, and message controls.'}</p>
                </div>
                <div className="space-y-1.5">
                  <Mic className="w-4 h-4 text-[#F472B6]" />
                  <h3 className="text-sm font-semibold">{isAr ? 'مكالمات صوتية WebRTC' : 'WebRTC Voice Calls'}</h3>
                  <p className="text-xs text-[#B8A5CC]">{isAr ? 'بموافقة الميكروفون فقط وبدون أي تسجيل.' : 'Microphone consent required, zero call recording.'}</p>
                </div>
                <div className="space-y-1.5">
                  <Gift className="w-4 h-4 text-[#F472B6]" />
                  <h3 className="text-sm font-semibold">{isAr ? 'بدون ضغط أو إحراج' : 'Zero Pressure Play'}</h3>
                  <p className="text-xs text-[#B8A5CC]">{isAr ? 'منافسة دافئة وممتعة تكافئ التفاعل والمشاركة.' : 'Warm, encouraging scoring built for laughter.'}</p>
                </div>
                <div className="space-y-1.5">
                  <Compass className="w-4 h-4 text-[#C084FC]" />
                  <h3 className="text-sm font-semibold">{isAr ? 'حذف كامل للبيانات' : 'Full Data Control'}</h3>
                  <p className="text-xs text-[#B8A5CC]">{isAr ? 'إعدادات خصوصية واضحة وخيار حذف الحساب.' : 'Clear privacy toggles and account deletion.'}</p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-[#221536] py-8 mt-8">
        <div className="max-w-7xl mx-auto px-5 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#B8A5CC]">
          <div className="flex items-center gap-3">
            <span className="font-display-serif text-sm text-white">LOVE DUEL</span>
            <span aria-hidden="true">·</span>
            <span>Two Hearts. One Game.</span>
          </div>
          <div className="flex items-center gap-5">
            <button type="button" onClick={onToggleLang} className="hover:text-white transition-colors cursor-pointer">
              {isAr ? 'Switch to English' : 'التحويل إلى العربية'}
            </button>
            <button type="button" onClick={onGetStarted} className="hover:text-white transition-colors cursor-pointer">
              {isAr ? 'تسجيل الدخول' : 'Sign In'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
