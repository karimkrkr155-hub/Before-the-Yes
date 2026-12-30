import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ArrowLeft, ArrowRight, Globe, Heart, Lock, Mail, User } from 'lucide-react';
import type { Language } from '../types';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { AVATAR_PRESETS } from '../data/content';
import { MEDIA } from '../assets/media';
import { MediaImage } from './MediaImage';

interface AuthScreenProps {
  lang: Language;
  onToggleLang: () => void;
  onBack: () => void;
}

type AuthMode = 'login' | 'signup' | 'reset';

export function AuthScreen({ lang, onToggleLang, onBack }: AuthScreenProps) {
  const isAr = lang === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;

  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatar, setAvatar] = useState(AVATAR_PRESETS[0]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function ensureUserDoc(uid: string, name: string, chosenAvatar: string) {
    const ref = doc(db, 'users', uid);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          uid,
          displayName: name.slice(0, 60) || (isAr ? 'شريك' : 'Player'),
          avatar: chosenAvatar.slice(0, 500) || '🌹',
          language: lang,
          currentRoomId: '',
          relationshipStartDate: '',
          privacyShareAiContext: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  }

  function formatAuthError(err: unknown): string {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      return isAr
        ? 'تسجيل الدخول بالبريد وكلمة المرور غير مفعل بعد في Firebase Console. فعّل Email/Password من Authentication > Sign-in method، أو استخدم الدخول بحساب Google الآن.'
        : 'Email/Password sign-in is not yet enabled in Firebase Console. Enable it under Authentication > Sign-in method, or sign in with Google now.';
    }
    if (code === 'auth/email-already-in-use') {
      return isAr ? 'هذا البريد الإلكتروني مسجل بالفعل.' : 'This email is already registered.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return isAr ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' : 'Invalid email or password.';
    }
    if (code === 'auth/weak-password') {
      return isAr ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' : 'Password must be at least 6 characters.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return isAr ? 'تم إغلاق نافذة تسجيل الدخول.' : 'Sign-in popup was closed.';
    }
    return err instanceof Error ? err.message : isAr ? 'حدث خطأ أثناء تسجيل الدخول.' : 'Authentication error.';
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!email.trim()) {
      setError(isAr ? 'يرجى إدخال البريد الإلكتروني.' : 'Please enter your email.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, email.trim());
        setNotice(
          isAr
            ? 'تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني.'
            : 'Password reset link sent to your email.'
        );
      } else if (mode === 'signup') {
        if (!displayName.trim()) {
          setError(isAr ? 'يرجى إدخال اسمك الظاهر.' : 'Please enter your display name.');
          setLoading(false);
          return;
        }
        if (password.length < 6) {
          setError(isAr ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' : 'Password must be at least 6 characters.');
          setLoading(false);
          return;
        }
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 60) });
        await ensureUserDoc(cred.user.uid, displayName.trim(), avatar);
      } else {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        await ensureUserDoc(
          cred.user.uid,
          cred.user.displayName || email.split('@')[0],
          avatar
        );
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await ensureUserDoc(
        cred.user.uid,
        cred.user.displayName || cred.user.email?.split('@')[0] || 'Player',
        cred.user.photoURL || '🌹'
      );
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0E0818] text-[#F7F1FC] grid grid-cols-1 lg:grid-cols-12">
      {/* Form Column */}
      <div className="lg:col-span-6 flex flex-col justify-between p-6 lg:p-12">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm text-[#B8A5CC] hover:text-white transition-colors min-h-[44px] cursor-pointer"
          >
            <BackIcon className="w-4 h-4" />
            <span>{isAr ? 'العودة للرئيسية' : 'Back home'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 text-sm text-[#B8A5CC] hover:text-white min-h-[44px] cursor-pointer"
          >
            <Globe className="w-4 h-4 text-[#C084FC]" />
            <span>{isAr ? 'English' : 'العربية'}</span>
          </button>
        </div>

        <div className="max-w-md w-full mx-auto py-8 space-y-6 animate-fade-in">
          <div className="space-y-2">
            <div className="font-display-serif text-2xl text-white">LOVE DUEL</div>
            <h1 className="text-2xl lg:text-3xl font-bold">
              {mode === 'login'
                ? isAr ? 'مرحبًا بعودتكما' : 'Welcome back'
                : mode === 'signup'
                  ? isAr ? 'أنشئ حسابك الخاص' : 'Create your account'
                  : isAr ? 'استعادة كلمة المرور' : 'Reset password'}
            </h1>
            <p className="text-sm text-[#B8A5CC]">
              {isAr
                ? 'سجّل الدخول لإنشاء غرفتكما الخاصة أو الانضمام إليها بكود الدعوة.'
                : 'Sign in to create or join your private room using an invite code.'}
            </p>
          </div>

          {/* Segmented mode switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#180F28] border border-[#2F1F4A] rounded-xl">
            {(
              [
                { id: 'login', ar: 'دخول', en: 'Sign In' },
                { id: 'signup', ar: 'حساب جديد', en: 'Sign Up' },
                { id: 'reset', ar: 'استعادة', en: 'Reset' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setError('');
                  setNotice('');
                }}
                className={`py-2.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  mode === tab.id ? 'bg-[#E11D74] text-white' : 'text-[#B8A5CC] hover:text-white'
                }`}
              >
                {isAr ? tab.ar : tab.en}
              </button>
            ))}
          </div>

          {/* Google Sign In */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full min-h-[48px] px-4 rounded-xl bg-[#221638] hover:bg-[#2D1D4A] border border-[#3C285F] text-white text-sm font-semibold flex items-center justify-center gap-3 transition-colors cursor-pointer disabled:opacity-60"
          >
            <Heart className="w-4 h-4 text-[#F472B6] fill-current" />
            <span>{isAr ? 'المتابعة بحساب Google' : 'Continue with Google'}</span>
          </button>

          <div className="flex items-center gap-3 text-xs text-[#8D77A6]">
            <div className="flex-1 h-px bg-[#2C1B45]" />
            <span>{isAr ? 'أو بالبريد الإلكتروني' : 'or with email'}</span>
            <div className="flex-1 h-px bg-[#2C1B45]" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <>
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#D5C3E8]">{isAr ? 'الاسم الظاهر' : 'Display name'}</span>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#8D77A6] absolute top-1/2 -translate-y-1/2 start-3.5" />
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={60}
                      placeholder={isAr ? 'مثال: كريم' : 'e.g. Karim'}
                      className="w-full min-h-[46px] ps-10 pe-4 rounded-xl bg-[#180F28] border border-[#352352] focus:border-[#E11D74] focus:outline-none text-sm text-white placeholder:text-[#74608C]"
                    />
                  </div>
                </label>

                <div className="space-y-1.5">
                  <span className="text-xs text-[#D5C3E8] block">{isAr ? 'اختر رمز صورتك' : 'Choose your avatar'}</span>
                  <div className="flex flex-wrap gap-2">
                    {AVATAR_PRESETS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setAvatar(emoji)}
                        aria-label={`Avatar ${emoji}`}
                        className={`w-11 h-11 rounded-xl text-lg flex items-center justify-center transition-colors cursor-pointer border ${
                          avatar === emoji
                            ? 'bg-[#E11D74]/25 border-[#E11D74]'
                            : 'bg-[#180F28] border-[#352352] hover:border-[#6D4C9E]'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <label className="block space-y-1.5">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'البريد الإلكتروني' : 'Email address'}</span>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#8D77A6] absolute top-1/2 -translate-y-1/2 start-3.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full min-h-[46px] ps-10 pe-4 rounded-xl bg-[#180F28] border border-[#352352] focus:border-[#E11D74] focus:outline-none text-sm text-white placeholder:text-[#74608C]"
                />
              </div>
            </label>

            {mode !== 'reset' && (
              <label className="block space-y-1.5">
                <span className="text-xs text-[#D5C3E8]">{isAr ? 'كلمة المرور' : 'Password'}</span>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#8D77A6] absolute top-1/2 -translate-y-1/2 start-3.5" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[46px] ps-10 pe-4 rounded-xl bg-[#180F28] border border-[#352352] focus:border-[#E11D74] focus:outline-none text-sm text-white placeholder:text-[#74608C]"
                  />
                </div>
              </label>
            )}

            {error && (
              <div role="alert" className="p-3.5 rounded-xl bg-[#3D1227] border border-[#E11D74]/50 text-xs text-[#FBCFE8] leading-relaxed">
                {error}
              </div>
            )}

            {notice && (
              <div className="p-3.5 rounded-xl bg-[#1E2E2B] border border-[#10B981]/40 text-xs text-[#A7F3D0] leading-relaxed">
                {notice}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold transition-colors glow-rose cursor-pointer disabled:opacity-60"
            >
              {loading
                ? isAr ? 'جارٍ التنفيذ...' : 'Working...'
                : mode === 'login'
                  ? isAr ? 'تسجيل الدخول' : 'Sign In'
                  : mode === 'signup'
                    ? isAr ? 'إنشاء الحساب' : 'Create Account'
                    : isAr ? 'إرسال رابط الاستعادة' : 'Send Reset Link'}
            </button>
          </form>
        </div>

        <p className="text-xs text-[#8D77A6] text-center">
          {isAr
            ? 'بياناتك محفوظة بأمان باستخدام Firebase Authentication وFirestore.'
            : 'Your account is secured with Firebase Authentication & Firestore.'}
        </p>
      </div>

      {/* Visual Column */}
      <div className="hidden lg:block lg:col-span-6 relative p-6">
        <div className="h-full rounded-3xl overflow-hidden relative border border-[#2F1F4A]">
          <MediaImage
            src={MEDIA.ourHome}
            alt="LOVE DUEL romantic interior"
            className="w-full h-full object-cover"
            fallbackTitle="LOVE DUEL"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0E0818]/90 via-[#0E0818]/25 to-transparent" />
          <div className="absolute bottom-10 start-10 end-10 space-y-2">
            <p dir="ltr" className="font-display-serif text-3xl text-white">Two Hearts. One Game.</p>
            <p className="text-sm text-[#DECBE8] max-w-md leading-relaxed">
              {isAr
                ? 'كل لعبة، كل سر، كل رسالة مستقبلية، وكل مكالمة صوتية محفوظة داخل غرفتكما الخاصة فقط.'
                : 'Every game, every secret answer, every future letter, and every voice call stays inside your private room.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
