import { useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Award,
  Camera,
  Check,
  Copy,
  Gamepad2,
  Gift,
  Heart,
  Home,
  Lock,
  MessageCircle,
  Minimize2,
  Palmtree,
  Settings,
  Sparkles,
} from 'lucide-react';
import type {
  AppNotification,
  Language,
  PrivateWorld,
  Room,
  RoomMember,
  UserProfile,
  WorkspaceTab,
} from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { GamesPanel } from './GamesPanel';
import { DailySurprisePanel } from './DailySurprisePanel';
import { LoveAiPanel } from './LoveAiPanel';
import { OurWorldPanel } from './OurWorldPanel';
import { MemoriesPanel } from './MemoriesPanel';
import { ChatVoicePanel } from './ChatVoicePanel';
import { StatsPanel } from './StatsPanel';
import { ProfileSettingsPanel } from './ProfileSettingsPanel';
import { OurSecretPanel, type SecretBoxPrefill } from './OurSecretPanel';
import { playSoftChime } from '../utils/celebrate';

interface RoomWorkspaceProps {
  lang: Language;
  roomId: string;
  profile: UserProfile;
  onToggleLang: () => void;
  onProfileChange: (next: Partial<UserProfile>) => void;
  onLeaveRoom: () => void;
}

export function RoomWorkspace({
  lang,
  roomId,
  profile,
  onToggleLang,
  onProfileChange,
  onLeaveRoom,
}: RoomWorkspaceProps) {
  const isAr = lang === 'ar';
  const [tab, setTab] = useState<WorkspaceTab>('home');
  const [room, setRoom] = useState<Room | null>(null);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [world, setWorld] = useState<PrivateWorld | null>(null);
  const [notifs, setNotifs] = useState<AppNotification[]>([]);
  const [copied, setCopied] = useState(false);
  const [miniChatOpen, setMiniChatOpen] = useState(false);
  const [secretPrefill, setSecretPrefill] = useState<SecretBoxPrefill | null>(null);
  const prevUnreadCountRef = useRef(0);

  // Presence heartbeat
  useEffect(() => {
    const memberRef = doc(db, 'rooms', roomId, 'members', profile.uid);
    updateDoc(memberRef, { online: true, updatedAt: serverTimestamp() }).catch(() => {});
    const onVis = () => {
      updateDoc(memberRef, {
        online: document.visibilityState === 'visible',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      updateDoc(memberRef, { online: false, typing: false, updatedAt: serverTimestamp() }).catch(() => {});
    };
  }, [roomId, profile.uid]);

  // Live room, members, world, notifications listeners
  useEffect(() => {
    const u1 = onSnapshot(
      doc(db, 'rooms', roomId),
      (snap) => setRoom(snap.exists() ? (snap.data() as Room) : null),
      (err) => handleFirestoreError(err, OperationType.GET, `rooms/${roomId}`)
    );
    const u2 = onSnapshot(
      query(collection(db, 'rooms', roomId, 'members'), limit(4)),
      (snap) => setMembers(snap.docs.map((d) => d.data() as RoomMember)),
      (err) => handleFirestoreError(err, OperationType.LIST, `rooms/${roomId}/members`)
    );
    const u3 = onSnapshot(
      doc(db, 'rooms', roomId, 'private_world', 'main'),
      (snap) => setWorld(snap.exists() ? (snap.data() as PrivateWorld) : null),
      () => {}
    );
    const u4 = onSnapshot(
      query(
        collection(db, 'rooms', roomId, 'notifications'),
        where('targetUid', '==', profile.uid),
        limit(10)
      ),
      (snap) => {
        const unread = snap.docs
          .map((d) => d.data() as AppNotification)
          .filter((n) => !n.read);
        if (unread.length > prevUnreadCountRef.current && unread.length > 0) playSoftChime('notify');
        prevUnreadCountRef.current = unread.length;
        setNotifs(unread);
      },
      () => {}
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [roomId, profile.uid]);

  const me = members.find((m) => m.uid === profile.uid);
  const partner = members.find((m) => m.uid !== profile.uid);

  function copyInviteLink() {
    const url = `${window.location.origin}/?join=${roomId}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  function dismissNotif(id: string) {
    updateDoc(doc(db, 'rooms', roomId, 'notifications', id), { read: true }).catch(() => {});
  }

  const navItems: { id: WorkspaceTab; ar: string; en: string; Icon: typeof Home }[] = [
    { id: 'home', ar: 'الغرفة', en: 'Room', Icon: Home },
    { id: 'games', ar: 'الألعاب', en: 'Games', Icon: Gamepad2 },
    { id: 'our_secret', ar: 'سرّنا', en: 'Our Secret', Icon: Lock },
    { id: 'surprises', ar: 'المفاجآت', en: 'Surprises', Icon: Gift },
    { id: 'love_ai', ar: 'Love AI', en: 'Love AI', Icon: Sparkles },
    { id: 'world', ar: 'عالمنا', en: 'Our World', Icon: Palmtree },
    { id: 'memories', ar: 'الذكريات', en: 'Memories', Icon: Camera },
    { id: 'chat', ar: 'الشات', en: 'Chat', Icon: MessageCircle },
    { id: 'stats', ar: 'النتائج', en: 'Stats', Icon: Award },
    { id: 'profile', ar: 'الإعدادات', en: 'Settings', Icon: Settings },
  ];

  const mobileNav = [navItems[0], navItems[1], navItems[2], navItems[3], navItems[7]];

  if (!room) {
    return (
      <div className="min-h-screen bg-[#0E0818] text-[#F7F1FC] flex items-center justify-center p-6">
        <div className="text-sm text-[#B8A5CC]">{isAr ? 'جارٍ تحميل الغرفة الخاصة...' : 'Loading private room...'}</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0E0818] text-[#F7F1FC] pb-20 lg:pb-0">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-[#0E0818]/92 backdrop-blur-md border-b border-[#2C1B45]">
        <div className="max-w-7xl mx-auto px-4 lg:px-6 h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display-serif text-lg text-white whitespace-nowrap shrink-0">LOVE DUEL</span>
            <span className="text-[#4E3574] hidden sm:inline">·</span>
            <span className="text-xs text-[#C7B3DC] truncate hidden sm:inline">{room.name}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={copyInviteLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#180F28] border border-[#352352] hover:border-[#E11D74] text-xs font-mono-code text-[#F472B6] cursor-pointer"
              title={isAr ? 'نسخ رابط الدعوة' : 'Copy invite link'}
            >
              <span>{room.code}</span>
              {copied ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            {tab !== 'chat' && (
              <button
                type="button"
                onClick={() => setMiniChatOpen((v) => !v)}
                aria-label={isAr ? 'فتح الشات المصغر' : 'Toggle mini chat'}
                className="p-2 rounded-lg bg-[#180F28] border border-[#352352] text-[#E9DDF7] hover:text-[#F472B6] cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* In-app Notification Toast */}
      {notifs.length > 0 && (
        <div className="max-w-7xl mx-auto px-4 lg:px-6 pt-3">
          <div className="p-3 rounded-xl bg-[#221638] border border-[#E11D74]/50 flex items-center justify-between gap-3 text-xs">
            <span>
              <strong className="text-[#F472B6]">{isAr ? notifs[0].titleAr : notifs[0].titleEn}:</strong>{' '}
              {isAr ? notifs[0].bodyAr : notifs[0].bodyEn}
            </span>
            <button type="button" onClick={() => dismissNotif(notifs[0].id)} className="text-[#D5C3E8] hover:text-white cursor-pointer">
              {isAr ? 'تم' : 'OK'}
            </button>
          </div>
        </div>
      )}

      {/* Main Layout */}
      <div className="max-w-7xl mx-auto px-4 lg:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Desktop Sidebar Navigation */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col gap-5">
          {/* Couple Status Card */}
          <div className="bg-[#180F28] border border-[#352352] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#221638] flex items-center justify-center text-lg overflow-hidden shrink-0">
                  {me?.avatar?.startsWith('http') ? (
                    <img src={me.avatar} alt={me.displayName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    me?.avatar || '🌹'
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">{me?.displayName || profile.displayName}</div>
                  <div className="text-[11px] text-[#F472B6] tabular-nums">{me?.totalPoints || 0} pts</div>
                </div>
              </div>
              <Heart className="w-4 h-4 text-[#E11D74] fill-current shrink-0" />
              <div className="flex items-center gap-2.5 min-w-0 text-end">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    {partner?.displayName || (isAr ? 'بانتظار الشريك' : 'Waiting')}
                  </div>
                  <div className="text-[11px] text-[#B8A5CC] flex items-center justify-end gap-1.5">
                    {partner && (
                      <span
                        className={`inline-block w-1.5 h-1.5 rounded-full ${partner.online ? 'bg-[#10B981]' : 'bg-[#6B5A80]'}`}
                        aria-label={partner.online ? 'Online' : 'Offline'}
                      />
                    )}
                    <span className="tabular-nums">{partner ? `${partner.totalPoints} pts` : '1/2'}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <nav className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl p-2 space-y-1">
            {navItems.map(({ id, ar, en, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors cursor-pointer ${
                  tab === id ? 'bg-[#E11D74] text-white' : 'text-[#C7B3DC] hover:bg-[#221638] hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{isAr ? ar : en}</span>
              </button>
            ))}
          </nav>
        </aside>

        {/* Active Content Pane */}
        <main className="lg:col-span-9 min-w-0">
          {tab === 'home' && (
            <div className="space-y-6 animate-fade-in">
              <div className="bg-[#180F28] border border-[#352352] rounded-2xl p-6 lg:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-2">
                  <h1 className="text-2xl lg:text-3xl font-bold text-white">{room.name}</h1>
                  <p className="text-sm text-[#B8A5CC]">
                    {partner
                      ? isAr
                        ? `أنت و${partner.displayName} متصلان في غرفتكما الخاصة.`
                        : `You and ${partner.displayName} are connected in your private room.`
                      : isAr
                        ? `شارك الكود ${room.code} مع شريكك لينضم إليك داخل الغرفة.`
                        : `Share invite code ${room.code} with your partner so they can join.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('games')}
                  className="px-6 py-3.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold glow-rose whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isAr ? 'العب الآن' : 'Play Now'}
                </button>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                {[
                  { id: 'games' as WorkspaceTab, ar: 'الألعاب (10)', en: '10 Games', subAr: 'إجابات سرية وكشف لحظي', subEn: 'Secret reveals', Icon: Gamepad2 },
                  { id: 'our_secret' as WorkspaceTab, ar: 'سرّنا · Our Secret', en: 'Our Secret', subAr: 'صناديق زمنية ورسائل حب', subEn: 'Time-locked vault', Icon: Lock },
                  { id: 'surprises' as WorkspaceTab, ar: 'المفاجآت اليومية', en: 'Daily Surprise', subAr: `${world?.streakDays || 0} أيام متتالية`, subEn: `${world?.streakDays || 0} day streak`, Icon: Gift },
                  { id: 'love_ai' as WorkspaceTab, ar: 'Love AI', en: 'Love AI', subAr: 'أفكار ورسائل خاصة', subEn: 'Private companion', Icon: Sparkles },
                  { id: 'world' as WorkspaceTab, ar: 'عالمنا الخاص', en: 'Our World', subAr: 'بيتنا وجزيرتنا', subEn: 'Home & island', Icon: Palmtree },
                ].map(({ id, ar, en, subAr, subEn, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`text-start bg-[#180F28] hover:bg-[#221638] border ${id === 'our_secret' ? 'border-[#E11D74]/50' : 'border-[#2F1F4A]'} hover:border-[#E11D74]/80 rounded-2xl p-5 space-y-3 transition-colors cursor-pointer`}
                  >
                    <Icon className="w-5 h-5 text-[#F472B6]" />
                    <div>
                      <div className="text-sm font-bold text-white">{isAr ? ar : en}</div>
                      <div className="text-xs text-[#B8A5CC] mt-0.5">{isAr ? subAr : subEn}</div>
                    </div>
                  </button>
                ))}
              </div>

              {/* Quick access to secondary sections */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() => setTab('memories')}
                  className="text-start p-5 rounded-2xl bg-[#180F28] border border-[#2F1F4A] hover:border-[#C084FC]/60 cursor-pointer space-y-1"
                >
                  <div className="text-sm font-bold text-white">{isAr ? 'متحف الذكريات' : 'Memory Museum'}</div>
                  <div className="text-xs text-[#B8A5CC]">{isAr ? 'أضيفا صوركما وتواريخكما' : 'Preserve photos & moments'}</div>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('chat')}
                  className="text-start p-5 rounded-2xl bg-[#180F28] border border-[#2F1F4A] hover:border-[#C084FC]/60 cursor-pointer space-y-1"
                >
                  <div className="text-sm font-bold text-white">{isAr ? 'الشات والمكالمة الصوتية' : 'Chat & Voice Call'}</div>
                  <div className="text-xs text-[#B8A5CC]">{isAr ? 'رسائل مباشرة وصوت بدون تسجيل' : 'Live text & WebRTC audio'}</div>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('profile')}
                  className="text-start p-5 rounded-2xl bg-[#180F28] border border-[#2F1F4A] hover:border-[#C084FC]/60 cursor-pointer space-y-1"
                >
                  <div className="text-sm font-bold text-white">{isAr ? 'الإعدادات والخصوصية' : 'Settings & Privacy'}</div>
                  <div className="text-xs text-[#B8A5CC]">{isAr ? 'تعديل الحساب واللغة والغرفة' : 'Profile, language, controls'}</div>
                </button>
              </div>
            </div>
          )}

          {tab === 'games' && (
            <GamesPanel
              lang={lang}
              roomId={roomId}
              currentUid={profile.uid}
              members={members}
              onPointsAwarded={(delta) => {
                if (world) {
                  updateDoc(doc(db, 'rooms', roomId, 'private_world', 'main'), {
                    sharedPoints: world.sharedPoints + delta,
                    updatedAt: serverTimestamp(),
                  }).catch(() => {});
                }
              }}
            />
          )}

          {tab === 'our_secret' && (
            <OurSecretPanel
              lang={lang}
              roomId={roomId}
              currentUid={profile.uid}
              currentDisplayName={me?.displayName || profile.displayName}
              members={members}
              world={world}
              prefill={secretPrefill}
              onConsumePrefill={() => setSecretPrefill(null)}
            />
          )}

          {tab === 'surprises' && (
            <DailySurprisePanel
              lang={lang}
              roomId={roomId}
              currentUid={profile.uid}
              members={members}
              world={world}
            />
          )}

          {tab === 'love_ai' && (
            <LoveAiPanel
              lang={lang}
              roomId={roomId}
              currentUid={profile.uid}
              privacyShareAiContext={profile.privacyShareAiContext}
            />
          )}

          {tab === 'world' && (
            <OurWorldPanel
              lang={lang}
              roomId={roomId}
              currentUid={profile.uid}
              members={members}
              world={world}
              onCreateSecretFromEvent={(ev) => {
                setSecretPrefill({
                  title: ev.title,
                  date: ev.date,
                  description: ev.note || (isAr ? `مفاجأة بمناسبة ${ev.title}` : `Surprise for ${ev.title}`),
                });
                setTab('our_secret');
              }}
            />
          )}

          {tab === 'memories' && (
            <MemoriesPanel
              lang={lang}
              roomId={roomId}
              currentUid={profile.uid}
              onOpenOurSecret={() => setTab('our_secret')}
            />
          )}

          {tab === 'chat' && (
            <ChatVoicePanel
              lang={lang}
              roomId={roomId}
              currentUid={profile.uid}
              members={members}
            />
          )}

          {tab === 'stats' && (
            <StatsPanel lang={lang} roomId={roomId} members={members} />
          )}

          {tab === 'profile' && (
            <ProfileSettingsPanel
              lang={lang}
              profile={profile}
              room={room}
              onToggleLang={onToggleLang}
              onProfileChange={onProfileChange}
              onLeaveRoom={onLeaveRoom}
            />
          )}
        </main>
      </div>

      {/* Minimizable Floating Chat Drawer during games */}
      {miniChatOpen && tab !== 'chat' && (
        <div className="fixed bottom-20 lg:bottom-5 end-4 lg:end-6 z-40 w-[min(92vw,380px)] bg-[#140B22] border border-[#4D3475] rounded-2xl shadow-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white">{isAr ? 'شات سريع' : 'Quick Chat'}</span>
            <button
              type="button"
              onClick={() => setMiniChatOpen(false)}
              aria-label={isAr ? 'تصغير الشات' : 'Minimize chat'}
              className="p-1 text-[#C7B3DC] hover:text-white cursor-pointer"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          </div>
          <ChatVoicePanel
            lang={lang}
            roomId={roomId}
            currentUid={profile.uid}
            members={members}
            compact
          />
        </div>
      )}

      {/* Mobile Bottom Tab Navigation */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-[#0E0818]/95 backdrop-blur-md border-t border-[#2C1B45] grid grid-cols-5">
        {mobileNav.map(({ id, ar, en, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] cursor-pointer ${
              tab === id ? 'text-[#F472B6]' : 'text-[#A892BF]'
            }`}
          >
            <Icon className="w-5 h-5" />
            <span className="text-[10px] font-medium whitespace-nowrap">{isAr ? ar : en}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
