import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { ArrowLeft, ArrowRight, Globe, Heart, KeyRound, LogOut, Plus, User } from 'lucide-react';
import type { Language, Room, UserProfile } from '../types';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { generateRoomCode, isValidRoomCodeInput } from '../utils/gameLogic';

interface DashboardViewProps {
  lang: Language;
  profile: UserProfile;
  initialJoinCode?: string;
  onToggleLang: () => void;
  onEnterRoom: (roomId: string) => void;
  onProfileUpdate: (next: Partial<UserProfile>) => void;
}

export function DashboardView({
  lang,
  profile,
  initialJoinCode = '',
  onToggleLang,
  onEnterRoom,
}: DashboardViewProps) {
  const isAr = lang === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  const [rooms, setRooms] = useState<Room[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [roomName, setRoomName] = useState('');
  const [joinCode, setJoinCode] = useState(initialJoinCode.toUpperCase());
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadMyRooms() {
      setLoadingRooms(true);
      try {
        const q = query(
          collection(db, 'rooms'),
          where('memberUids', 'array-contains', profile.uid),
          limit(10)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const list = snap.docs
          .map((d) => d.data() as Room)
          .filter((r) => r.status !== 'closed');
        setRooms(list);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'rooms');
      } finally {
        if (active) setLoadingRooms(false);
      }
    }
    loadMyRooms();
    return () => {
      active = false;
    };
  }, [profile.uid]);

  async function handleCreateRoom(e: FormEvent) {
    e.preventDefault();
    setError('');
    const title = roomName.trim() || (isAr ? `غرفة ${profile.displayName}` : `${profile.displayName}'s Room`);
    setCreating(true);
    try {
      const code = generateRoomCode(6);
      const roomRef = doc(db, 'rooms', code);
      await setDoc(roomRef, {
        roomId: code,
        code,
        name: title.slice(0, 80),
        creatorId: profile.uid,
        partnerId: '',
        memberUids: [profile.uid],
        status: 'waiting',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'rooms', code, 'members', profile.uid), {
        uid: profile.uid,
        displayName: profile.displayName.slice(0, 60),
        avatar: profile.avatar.slice(0, 500),
        online: true,
        typing: false,
        totalPoints: 0,
        wins: 0,
        level: 1,
        role: 'host',
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'rooms', code, 'private_world', 'main'), {
        homeUnlockedRooms: ['living'],
        homeDecorTheme: 'plum_velvet',
        homeFurnitureIds: ['velvet_sofa'],
        islandUnlockedZones: ['beach'],
        sharedPoints: 0,
        streakDays: 0,
        lastSurpriseDay: '',
        relationshipStartDate: profile.relationshipStartDate || new Date().toISOString().slice(0, 10),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'users', profile.uid), {
        currentRoomId: code,
        updatedAt: serverTimestamp(),
      });

      onEnterRoom(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'تعذر إنشاء الغرفة.' : 'Could not create room.');
    } finally {
      setCreating(false);
    }
  }

  async function handleJoinRoom(e: FormEvent) {
    e.preventDefault();
    setError('');
    const code = joinCode.trim().toUpperCase();
    if (!isValidRoomCodeInput(code)) {
      setError(isAr ? 'أدخل كودًا صحيحًا من 6 أحرف أو أرقام.' : 'Enter a valid 6-character invite code.');
      return;
    }

    setJoining(true);
    try {
      const roomRef = doc(db, 'rooms', code);
      const snap = await getDoc(roomRef);
      if (!snap.exists()) {
        setError(isAr ? 'لم يتم العثور على غرفة بهذا الكود.' : 'No room found with this code.');
        setJoining(false);
        return;
      }

      const data = snap.data() as Room;
      if (data.status === 'closed') {
        setError(isAr ? 'تم إغلاق هذه الغرفة.' : 'This room has been closed.');
        setJoining(false);
        return;
      }

      if (data.memberUids.includes(profile.uid)) {
        await updateDoc(doc(db, 'users', profile.uid), {
          currentRoomId: code,
          updatedAt: serverTimestamp(),
        });
        onEnterRoom(code);
        return;
      }

      if (data.memberUids.length >= 2 || (data.partnerId && data.partnerId !== profile.uid)) {
        setError(
          isAr
            ? 'هذه الغرفة مكتملة (مخصصة لشخصين فقط).'
            : 'This room is already full (2 players maximum).'
        );
        setJoining(false);
        return;
      }

      await updateDoc(roomRef, {
        partnerId: profile.uid,
        memberUids: [data.creatorId, profile.uid],
        status: 'active',
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'rooms', code, 'members', profile.uid), {
        uid: profile.uid,
        displayName: profile.displayName.slice(0, 60),
        avatar: profile.avatar.slice(0, 500),
        online: true,
        typing: false,
        totalPoints: 0,
        wins: 0,
        level: 1,
        role: 'partner',
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'users', profile.uid), {
        currentRoomId: code,
        updatedAt: serverTimestamp(),
      });

      onEnterRoom(code);
    } catch (err) {
      setError(
        isAr
          ? 'تعذر الانضمام إلى الغرفة. تأكد من صحة الكود وأن الغرفة متاحة لشخصين.'
          : 'Could not join room. Verify the code and that the room has an open spot.'
      );
      console.error(err);
    } finally {
      setJoining(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0E0818] text-[#F7F1FC]">
      <header className="border-b border-[#2C1B45] bg-[#0E0818]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-5 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="font-display-serif text-xl text-white whitespace-nowrap shrink-0">LOVE DUEL</div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-[#C7B3DC] hover:text-white rounded-lg cursor-pointer"
            >
              <Globe className="w-4 h-4 text-[#C084FC]" />
              <span>{isAr ? 'EN' : 'AR'}</span>
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-[#C7B3DC] hover:text-[#F472B6] rounded-lg cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{isAr ? 'خروج' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 lg:px-8 py-10 space-y-10 animate-fade-in">
        {/* Welcome Row */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#221638] border border-[#3C285F] flex items-center justify-center text-2xl overflow-hidden">
              {profile.avatar.startsWith('http') ? (
                <img src={profile.avatar} alt={profile.displayName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                profile.avatar || <User className="w-6 h-6 text-[#F472B6]" />
              )}
            </div>
            <div>
              <h1 className="text-2xl font-bold">
                {isAr ? `أهلًا ${profile.displayName}` : `Welcome, ${profile.displayName}`}
              </h1>
              <p className="text-sm text-[#B8A5CC]">
                {isAr ? 'أنشئ غرفة خاصة جديدة أو أدخل كود الدعوة للانضمام.' : 'Create a new private room or enter a 6-character code to join.'}
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div role="alert" className="p-4 rounded-xl bg-[#3D1227] border border-[#E11D74]/50 text-sm text-[#FBCFE8]">
            {error}
          </div>
        )}

        {/* Create & Join Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleCreateRoom} className="bg-[#180F28] border border-[#352352] rounded-2xl p-7 space-y-5">
            <div className="flex items-center gap-3">
              <Plus className="w-5 h-5 text-[#F472B6]" />
              <h2 className="text-xl font-bold">{isAr ? 'إنشاء غرفة خاصة' : 'Create Private Room'}</h2>
            </div>
            <p className="text-sm text-[#B8A5CC]">
              {isAr
                ? 'سيتم إنشاء كود دعوة فريد من 6 أحرف وأرقام لمشاركته مع شريكك فقط.'
                : 'Generates a unique 6-character invite code strictly for you and your partner.'}
            </p>
            <label className="block space-y-1.5">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'اسم الغرفة (اختياري)' : 'Room name (optional)'}</span>
              <input
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                maxLength={80}
                placeholder={isAr ? 'مثال: ليلة سعيدة' : 'e.g. Our Cozy Night'}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#0E0818] border border-[#352352] focus:border-[#E11D74] focus:outline-none text-sm text-white"
              />
            </label>
            <button
              type="submit"
              disabled={creating}
              className="w-full min-h-[48px] rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold transition-colors glow-rose cursor-pointer disabled:opacity-60"
            >
              {creating ? (isAr ? 'جارٍ الإنشاء...' : 'Creating...') : isAr ? 'أنشئ الغرفة وابدأ' : 'Create & Open Room'}
            </button>
          </form>

          <form onSubmit={handleJoinRoom} className="bg-[#180F28] border border-[#352352] rounded-2xl p-7 space-y-5">
            <div className="flex items-center gap-3">
              <KeyRound className="w-5 h-5 text-[#C084FC]" />
              <h2 className="text-xl font-bold">{isAr ? 'الانضمام إلى غرفة' : 'Join a Room'}</h2>
            </div>
            <p className="text-sm text-[#B8A5CC]">
              {isAr
                ? 'أدخل كود الدعوة المكون من 6 أحرف الذي أرسله لك شريكك.'
                : 'Enter the 6-character code shared by your partner.'}
            </p>
            <label className="block space-y-1.5">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'كود الدعوة' : 'Invite code'}</span>
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                placeholder="AB12CD"
                dir="ltr"
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#0E0818] border border-[#352352] focus:border-[#C084FC] focus:outline-none text-center font-mono-code text-xl tracking-[0.25em] text-white uppercase"
              />
            </label>
            <button
              type="submit"
              disabled={joining}
              className="w-full min-h-[48px] rounded-xl bg-[#2B1B47] hover:bg-[#3A255E] border border-[#5B3D8F] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {joining ? (isAr ? 'جارٍ الدخول...' : 'Joining...') : isAr ? 'انضم إلى الغرفة' : 'Join Room'}
            </button>
          </form>
        </div>

        {/* Active Rooms List */}
        <section className="space-y-4">
          <h2 className="text-lg font-bold">{isAr ? 'غرفك النشطة' : 'Your Active Rooms'}</h2>
          {loadingRooms ? (
            <div className="p-8 rounded-2xl bg-[#180F28] border border-[#2F1F4A] text-sm text-[#B8A5CC]">
              {isAr ? 'جارٍ تحميل الغرف...' : 'Loading rooms...'}
            </div>
          ) : rooms.length === 0 ? (
            <div className="p-10 rounded-2xl bg-[#180F28] border border-[#2F1F4A] text-center space-y-2">
              <Heart className="w-7 h-7 text-[#E11D74]/70 mx-auto" />
              <p className="text-sm text-[#B8A5CC]">
                {isAr ? 'لا توجد غرف نشطة بعد. أنشئ غرفتكما الأولى بالأعلى!' : 'No active rooms yet. Create your first room above!'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {rooms.map((room) => (
                <button
                  key={room.roomId}
                  type="button"
                  onClick={() => onEnterRoom(room.roomId)}
                  className="text-start bg-[#180F28] hover:bg-[#221638] border border-[#352352] hover:border-[#E11D74]/60 rounded-2xl p-5 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#B8A5CC]">
                      <span className="font-mono-code tracking-wider text-[#F472B6]">{room.code}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {room.status === 'active'
                          ? isAr ? 'مكتملة (2/2)' : 'Active (2/2)'
                          : isAr ? 'بانتظار الشريك (1/2)' : 'Waiting (1/2)'}
                      </span>
                    </div>
                    <div className="text-base font-bold text-white truncate">{room.name}</div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[#E9DDF7]">
                    <span>{isAr ? 'دخول الغرفة' : 'Enter room'}</span>
                    <ArrowIcon className="w-3.5 h-3.5" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
