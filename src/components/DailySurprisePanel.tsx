import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { Flame, Gift, Check, Send } from 'lucide-react';
import type { DailySurprise, Language, PrivateWorld, RoomMember, SurpriseHistory } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useServerClock } from '../hooks/useServerClock';
import { DAILY_SURPRISES_BANK } from '../data/content';
import { computeLevel, computeNextStreak, getCairoDayKey, makeId, pickDailyIndex } from '../utils/gameLogic';
import { MEDIA } from '../assets/media';
import { MediaImage } from './MediaImage';
import { fireHeartConfetti, playSoftChime } from '../utils/celebrate';

interface DailySurprisePanelProps {
  lang: Language;
  roomId: string;
  currentUid: string;
  members: RoomMember[];
  world: PrivateWorld | null;
}

export function DailySurprisePanel({ lang, roomId, currentUid, members, world }: DailySurprisePanelProps) {
  const isAr = lang === 'ar';
  const { serverNowMs, syncNow } = useServerClock(60_000);
  const todayKey = getCairoDayKey(new Date(serverNowMs));
  const [todaySurprise, setTodaySurprise] = useState<DailySurprise | null>(null);
  const [history, setHistory] = useState<SurpriseHistory[]>([]);
  const [responseText, setResponseText] = useState('');
  const [claiming, setClaiming] = useState(false);
  const [message, setMessage] = useState('');

  const partner = members.find((m) => m.uid !== currentUid);
  const me = members.find((m) => m.uid === currentUid);

  useEffect(() => {
    const dayRef = doc(db, 'rooms', roomId, 'daily_surprises', todayKey);
    const unsub1 = onSnapshot(
      dayRef,
      (snap) => {
        if (snap.exists()) {
          setTodaySurprise(snap.data() as DailySurprise);
        } else {
          // Ensure today's deterministic surprise exists
          const picked = DAILY_SURPRISES_BANK[pickDailyIndex(todayKey, DAILY_SURPRISES_BANK.length)];
          setDoc(dayRef, {
            dayKey: todayKey,
            kind: picked.kind,
            titleAr: picked.titleAr,
            titleEn: picked.titleEn,
            promptAr: picked.promptAr,
            promptEn: picked.promptEn,
            rewardPoints: picked.rewardPoints,
            claimedByUids: [],
            secretNote: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {
            // Another client may create concurrently
          });
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `rooms/${roomId}/daily_surprises/${todayKey}`)
    );

    const hPath = `rooms/${roomId}/surprise_history`;
    const hq = query(collection(db, hPath), orderBy('createdAt', 'desc'), limit(20));
    const unsub2 = onSnapshot(
      hq,
      (snap) => setHistory(snap.docs.map((d) => d.data() as SurpriseHistory)),
      (err) => handleFirestoreError(err, OperationType.LIST, hPath)
    );

    return () => {
      unsub1();
      unsub2();
    };
  }, [roomId, todayKey]);

  const alreadyClaimed = Boolean(todaySurprise?.claimedByUids.includes(currentUid));

  async function handleClaim(e: FormEvent) {
    e.preventDefault();
    if (!todaySurprise || alreadyClaimed || claiming) return;
    setClaiming(true);
    setMessage('');
    try {
      const freshNowMs = await syncNow();
      const authoritativeDayKey = getCairoDayKey(new Date(freshNowMs));
      const dayRef = doc(db, 'rooms', roomId, 'daily_surprises', authoritativeDayKey);
      const memberRef = doc(db, 'rooms', roomId, 'members', currentUid);
      const worldRef = doc(db, 'rooms', roomId, 'private_world', 'main');
      const histId = `sh_${authoritativeDayKey}_${currentUid}`;
      const histRef = doc(db, 'rooms', roomId, 'surprise_history', histId);

      const outcome = await runTransaction(db, async (tx) => {
        const daySnap = await tx.get(dayRef);
        if (!daySnap.exists()) {
          return { status: 'missing' as const };
        }
        const dayData = daySnap.data() as DailySurprise;
        if (dayData.claimedByUids.includes(currentUid)) {
          return { status: 'already' as const };
        }

        const memberSnap = await tx.get(memberRef);
        const worldSnap = await tx.get(worldRef);

        const nextClaimed = Array.from(new Set([...dayData.claimedByUids, currentUid])).slice(0, 2);
        tx.update(dayRef, {
          claimedByUids: nextClaimed,
          secretNote: (responseText.trim() || dayData.secretNote).slice(0, 300),
          updatedAt: serverTimestamp(),
        });

        tx.set(histRef, {
          id: histId,
          dayKey: authoritativeDayKey,
          userId: currentUid,
          titleAr: dayData.titleAr,
          titleEn: dayData.titleEn,
          rewardPoints: dayData.rewardPoints,
          response: responseText.trim().slice(0, 400),
          createdAt: serverTimestamp(),
        });

        if (memberSnap.exists()) {
          const curPts = Number(memberSnap.data().totalPoints || 0);
          const nextPts = curPts + dayData.rewardPoints;
          tx.update(memberRef, {
            totalPoints: nextPts,
            level: computeLevel(nextPts),
            updatedAt: serverTimestamp(),
          });
        }

        let nextStreak = 0;
        if (worldSnap.exists()) {
          const wData = worldSnap.data() as PrivateWorld;
          nextStreak = computeNextStreak(wData.streakDays, wData.lastSurpriseDay, authoritativeDayKey);
          tx.update(worldRef, {
            sharedPoints: Number(wData.sharedPoints || 0) + dayData.rewardPoints,
            streakDays: nextStreak,
            lastSurpriseDay: authoritativeDayKey,
            updatedAt: serverTimestamp(),
          });
        }

        return { status: 'claimed' as const, rewardPoints: dayData.rewardPoints, nextStreak };
      });

      if (outcome.status === 'already') {
        setMessage(isAr ? 'لقد فتحت مفاجأة اليوم بالفعل.' : 'You already opened today’s surprise.');
        return;
      }
      if (outcome.status === 'missing') {
        setMessage(isAr ? 'تم تحديث يوم القاهرة. أعد المحاولة بعد لحظة.' : 'Cairo day just refreshed. Please try again.');
        return;
      }

      if (outcome.nextStreak >= 7) {
        const achRef = doc(db, 'rooms', roomId, 'achievements', 'streak_7');
        if (!(await getDoc(achRef)).exists()) {
          await setDoc(achRef, {
            id: 'streak_7',
            key: 'streak_7',
            titleAr: '7 أيام مفاجآت متتالية',
            titleEn: '7-Day Surprise Streak',
            unlockedByUid: currentUid,
            rewardPoints: 120,
            createdAt: serverTimestamp(),
          });
        }
      }

      // Notify partner
      if (partner) {
        const nId = makeId('nt');
        await setDoc(doc(db, 'rooms', roomId, 'notifications', nId), {
          id: nId,
          targetUid: partner.uid,
          kind: 'surprise',
          titleAr: 'مفاجأة يومية جديدة',
          titleEn: 'Daily Surprise Opened',
          bodyAr: `${me?.displayName || 'شريكك'} فتح مفاجأة اليوم وترك لك ملاحظة.`,
          bodyEn: `${me?.displayName || 'Your partner'} opened today’s surprise.`,
          read: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      setResponseText('');
      fireHeartConfetti();
      playSoftChime('win');
      setMessage(
        isAr
          ? `تم فتح المفاجأة وإضافة +${outcome.rewardPoints} نقطة!`
          : `Surprise opened! +${outcome.rewardPoints} points added!`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Error');
    } finally {
      setClaiming(false);
    }
  }

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-bold text-white">{isAr ? 'المفاجآت اليومية' : 'Daily Surprises'}</h2>
          <p className="text-sm text-[#B8A5CC]">
            {isAr ? `تاريخ القاهرة: ${todayKey} · تتجدد يوميًا عند منتصف الليل` : `Cairo date: ${todayKey} · Refreshes daily at midnight`}
          </p>
        </div>
        <div className="inline-flex items-center gap-2 text-sm text-[#FDE68A] tabular-nums">
          <Flame className="w-4 h-4 text-[#F97316]" />
          <span>{world?.streakDays || 0} {isAr ? 'أيام متتالية' : 'day streak'}</span>
        </div>
      </div>

      {/* Main Daily Box */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-[#180F28] border border-[#352352] rounded-2xl overflow-hidden items-stretch">
        <div className="lg:col-span-5 aspect-square lg:aspect-auto">
          <MediaImage
            src={MEDIA.dailySurprise}
            alt={isAr ? 'صندوق المفاجآت اليومية' : 'Daily surprise velvet gift box'}
            className="w-full h-full object-cover"
            fallbackTitle={isAr ? 'مفاجأة اليوم' : 'Today’s Surprise'}
          />
        </div>
        <div className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-center space-y-5">
          <div className="flex items-center gap-2 text-xs text-[#F472B6]">
            <Gift className="w-4 h-4" />
            <span>+{todaySurprise?.rewardPoints || 30} pts</span>
            <span aria-hidden="true">·</span>
            <span>{todaySurprise?.claimedByUids.length || 0}/2 {isAr ? 'فتحوا اليوم' : 'opened today'}</span>
          </div>

          <h3 className="text-2xl font-bold text-white">
            {isAr ? todaySurprise?.titleAr || 'جارٍ التحميل...' : todaySurprise?.titleEn || 'Loading...'}
          </h3>
          <p className="text-base text-[#D7C6E8] leading-relaxed">
            {isAr ? todaySurprise?.promptAr : todaySurprise?.promptEn}
          </p>

          {alreadyClaimed ? (
            <div className="p-4 rounded-xl bg-[#10091C] border border-[#10B981]/40 flex items-center gap-3 text-sm text-[#A7F3D0]">
              <Check className="w-5 h-5 shrink-0" />
              <span>
                {isAr
                  ? 'لقد فتحت مفاجأة اليوم واستلمت المكافأة بالفعل. ننتظرك غدًا!'
                  : 'You already opened today’s surprise and claimed the reward. See you tomorrow!'}
              </span>
            </div>
          ) : (
            <form onSubmit={handleClaim} className="space-y-3">
              <textarea
                value={responseText}
                onChange={(e) => setResponseText(e.target.value)}
                rows={3}
                maxLength={400}
                placeholder={isAr ? 'اكتب ردك أو رسالتك السرية لشريكك...' : 'Write your response or secret note for your partner...'}
                className="w-full p-3.5 rounded-xl bg-[#0E0818] border border-[#352352] focus:border-[#E11D74] focus:outline-none text-sm text-white resize-none"
              />
              <button
                type="submit"
                disabled={claiming || !todaySurprise}
                className="w-full min-h-[48px] rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 glow-rose cursor-pointer disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                <span>{claiming ? (isAr ? 'جارٍ الفتح...' : 'Opening...') : isAr ? 'افتح المفاجأة واستلم المكافأة' : 'Open surprise & claim reward'}</span>
              </button>
            </form>
          )}

          {message && <p className="text-xs text-[#F472B6]">{message}</p>}
        </div>
      </div>

      {/* History */}
      <section className="space-y-3">
        <h3 className="text-lg font-bold text-white">{isAr ? 'سجل المفاجآت السابقة' : 'Surprise History'}</h3>
        {history.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#180F28] border border-[#2F1F4A] text-sm text-[#B8A5CC] text-center">
            {isAr ? 'لم تُفتح أي مفاجآت بعد.' : 'No surprises opened yet.'}
          </div>
        ) : (
          <div className="divide-y divide-[#2A1B42] bg-[#180F28] border border-[#2F1F4A] rounded-2xl overflow-hidden">
            {history.map((h) => (
              <div key={h.id} className="p-4 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs text-[#B8A5CC]">
                  <span className="font-mono-code">{h.dayKey}</span>
                  <span className="text-[#F472B6] tabular-nums">+{h.rewardPoints} pts</span>
                </div>
                <div className="text-sm font-semibold text-white">{isAr ? h.titleAr : h.titleEn}</div>
                {h.response && <p className="text-xs text-[#D5C3E8] leading-relaxed">{h.response}</p>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
