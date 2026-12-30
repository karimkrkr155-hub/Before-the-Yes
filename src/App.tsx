import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { WifiOff } from 'lucide-react';
import type { Language, UserProfile } from './types';
import { auth, db, testConnection } from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { RoomWorkspace } from './components/RoomWorkspace';

function MainApp() {
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('love_duel_lang');
    return saved === 'en' ? 'en' : 'ar';
  });
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [activeRoomId, setActiveRoomId] = useState<string>('');
  const [inviteJoinCode, setInviteJoinCode] = useState('');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  // Sync RTL/LTR direction and lang attribute
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('love_duel_lang', lang);
  }, [lang]);

  // Network status listener
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Read URL params (?join=CODE or ?autostart=1) and run Firestore startup check
  useEffect(() => {
    testConnection();
    const params = new URLSearchParams(window.location.search);
    const join = params.get('join');
    if (join) {
      setInviteJoinCode(join.toUpperCase().slice(0, 6));
      setShowAuth(true);
    }
    if (params.get('autostart') === '1') {
      setShowAuth(true);
    }
  }, []);

  // Firebase Auth state gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setActiveRoomId('');
        setAuthReady(true);
        return;
      }

      try {
        const ref = doc(db, 'users', user.uid);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          setProfile(data);
          const urlJoinCode = new URLSearchParams(window.location.search).get('join');
          if (data.currentRoomId && !urlJoinCode) {
            setActiveRoomId(data.currentRoomId);
          }
        } else {
          const fresh: UserProfile = {
            uid: user.uid,
            displayName: (user.displayName || user.email?.split('@')[0] || 'Player').slice(0, 60),
            avatar: (user.photoURL || '🌹').slice(0, 500),
            language: lang,
            currentRoomId: '',
            relationshipStartDate: '',
            privacyShareAiContext: false,
          };
          await setDoc(ref, {
            ...fresh,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setProfile(fresh);
        }
      } catch (err) {
        console.error('Failed loading user profile:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  const toggleLang = () => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'));

  return (
    <>
      {isOffline && (
        <div className="bg-[#3D1227] border-b border-[#E11D74]/50 text-[#FBCFE8] text-xs py-2 px-4 flex items-center justify-center gap-2">
          <WifiOff className="w-3.5 h-3.5" />
          <span>
            {lang === 'ar'
              ? 'أنت غير متصل بالإنترنت حاليًا. ستتم إعادة المزامنة تلقائيًا فور عودة الاتصال.'
              : 'You are currently offline. Data will resync automatically when reconnected.'}
          </span>
        </div>
      )}

      {!authReady ? (
        <div className="min-h-screen bg-[#0E0818] text-[#F7F1FC] flex items-center justify-center">
          <div className="text-center space-y-3">
            <div className="font-display-serif text-3xl text-white">LOVE DUEL</div>
            <p dir="ltr" className="text-xs text-[#B8A5CC]">Two Hearts. One Game.</p>
          </div>
        </div>
      ) : !firebaseUser || !profile ? (
        showAuth ? (
          <AuthScreen
            lang={lang}
            onToggleLang={toggleLang}
            onBack={() => setShowAuth(false)}
          />
        ) : (
          <LandingPage
            lang={lang}
            onToggleLang={toggleLang}
            onGetStarted={() => setShowAuth(true)}
          />
        )
      ) : activeRoomId ? (
        <RoomWorkspace
          lang={lang}
          roomId={activeRoomId}
          profile={profile}
          onToggleLang={toggleLang}
          onProfileChange={(next) => setProfile((prev) => (prev ? { ...prev, ...next } : prev))}
          onLeaveRoom={() => setActiveRoomId('')}
        />
      ) : (
        <DashboardView
          lang={lang}
          profile={profile}
          initialJoinCode={inviteJoinCode}
          onToggleLang={toggleLang}
          onEnterRoom={(roomId) => {
            setActiveRoomId(roomId);
            setInviteJoinCode('');
          }}
          onProfileUpdate={(next) => setProfile((prev) => (prev ? { ...prev, ...next } : prev))}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
