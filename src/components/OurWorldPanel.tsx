import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Calendar, Check, Home, Lock, Mail, Palmtree, Plus, Trash2 } from 'lucide-react';
import type { CalendarEvent, FutureMessageMeta, Language, PrivateWorld, RoomMember } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useServerClock } from '../hooks/useServerClock';
import { HOME_FURNITURE, HOME_ROOMS, ISLAND_ZONES } from '../data/content';
import { computeDaysTogether, formatCountdown, makeId } from '../utils/gameLogic';
import { MEDIA } from '../assets/media';
import { MediaImage } from './MediaImage';
import { fireHeartConfetti, playSoftChime } from '../utils/celebrate';

interface OurWorldPanelProps {
  lang: Language;
  roomId: string;
  currentUid: string;
  members: RoomMember[];
  world: PrivateWorld | null;
  onCreateSecretFromEvent?: (ev: CalendarEvent) => void;
}

export function OurWorldPanel({ lang, roomId, currentUid, members, world, onCreateSecretFromEvent }: OurWorldPanelProps) {
  const isAr = lang === 'ar';
  const [subTab, setSubTab] = useState<'home' | 'island' | 'letters' | 'calendar'>('home');
  const [letters, setLetters] = useState<FutureMessageMeta[]>([]);
  const [openedBodies, setOpenedBodies] = useState<Record<string, string>>({});
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const { serverNowMs: nowMs, syncNow } = useServerClock(1000);

  // New future letter form
  const [letterTitle, setLetterTitle] = useState('');
  const [letterBody, setLetterBody] = useState('');
  const [unlockDate, setUnlockDate] = useState('');
  const [letterMsg, setLetterMsg] = useState('');

  // New calendar event form
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState('');
  const [evKind, setEvKind] = useState<'anniversary' | 'birthday' | 'date' | 'milestone'>('date');
  const [relStart, setRelStart] = useState(world?.relationshipStartDate || '');

  const partner = members.find((m) => m.uid !== currentUid);
  const sharedPts = (world?.sharedPoints || 0) + members.reduce((a, b) => a + b.totalPoints, 0);

  useEffect(() => {
    if (world?.relationshipStartDate) setRelStart(world.relationshipStartDate);
  }, [world?.relationshipStartDate]);

  useEffect(() => {
    const lPath = `rooms/${roomId}/future_messages`;
    const lq = query(collection(db, lPath), orderBy('createdAt', 'desc'), limit(20));
    const u1 = onSnapshot(
      lq,
      (snap) => setLetters(snap.docs.map((d) => d.data() as FutureMessageMeta)),
      (err) => handleFirestoreError(err, OperationType.LIST, lPath)
    );

    const ePath = `rooms/${roomId}/calendar_events`;
    const eq = query(collection(db, ePath), orderBy('date', 'asc'), limit(30));
    const u2 = onSnapshot(
      eq,
      (snap) => setEvents(snap.docs.map((d) => d.data() as CalendarEvent)),
      (err) => handleFirestoreError(err, OperationType.LIST, ePath)
    );

    return () => {
      u1();
      u2();
    };
  }, [roomId]);

  async function unlockWorldItem(kind: 'room' | 'furniture' | 'island', itemId: string, cost: number) {
    if (!world || sharedPts < cost) return;
    const ref = doc(db, 'rooms', roomId, 'private_world', 'main');
    try {
      if (kind === 'room' && !world.homeUnlockedRooms.includes(itemId)) {
        await updateDoc(ref, {
          homeUnlockedRooms: [...world.homeUnlockedRooms, itemId].slice(0, 12),
          updatedAt: serverTimestamp(),
        });
        const achRef = doc(db, 'rooms', roomId, 'achievements', 'first_room_unlock');
        if (!(await getDoc(achRef)).exists()) {
          await setDoc(achRef, {
            id: 'first_room_unlock',
            key: 'first_room_unlock',
            titleAr: 'فتح أول غرفة في بيتنا',
            titleEn: 'First Unlocked Room',
            unlockedByUid: currentUid,
            rewardPoints: 50,
            createdAt: serverTimestamp(),
          });
        }
      } else if (kind === 'furniture' && !world.homeFurnitureIds.includes(itemId)) {
        await updateDoc(ref, {
          homeFurnitureIds: [...world.homeFurnitureIds, itemId].slice(0, 30),
          updatedAt: serverTimestamp(),
        });
      } else if (kind === 'island' && !world.islandUnlockedZones.includes(itemId)) {
        await updateDoc(ref, {
          islandUnlockedZones: [...world.islandUnlockedZones, itemId].slice(0, 12),
          updatedAt: serverTimestamp(),
        });
      }
      fireHeartConfetti();
      playSoftChime('win');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}/private_world/main`);
    }
  }

  async function sendFutureLetter(e: FormEvent) {
    e.preventDefault();
    setLetterMsg('');
    if (!letterTitle.trim() || !letterBody.trim() || !unlockDate) {
      setLetterMsg(isAr ? 'يرجى إكمال العنوان والرسالة وموعد الفتح.' : 'Please complete title, message, and unlock date.');
      return;
    }
    const unlockAtMs = new Date(unlockDate).getTime();
    if (Number.isNaN(unlockAtMs)) return;
    const id = makeId('fm');
    try {
      await setDoc(doc(db, 'rooms', roomId, 'future_messages', id), {
        id,
        authorId: currentUid,
        recipientUid: partner?.uid || '',
        title: letterTitle.trim().slice(0, 120),
        unlockAtMs,
        opened: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'rooms', roomId, 'future_messages', id, 'content', 'secret'), {
        authorId: currentUid,
        recipientUid: partner?.uid || '',
        body: letterBody.trim().slice(0, 2000),
        unlockAtMs,
        createdAt: serverTimestamp(),
      });
      setLetterTitle('');
      setLetterBody('');
      setUnlockDate('');
      playSoftChime('send');
      setLetterMsg(isAr ? 'تم إغلاق الرسالة الزمنية بأمان حتى موعدها!' : 'Time-locked letter sealed securely until unlock time!');
    } catch (err) {
      setLetterMsg(err instanceof Error ? err.message : 'Error');
    }
  }

  async function openFutureLetter(letter: FutureMessageMeta) {
    try {
      const snap = await getDoc(doc(db, 'rooms', roomId, 'future_messages', letter.id, 'content', 'secret'));
      if (snap.exists()) {
        setOpenedBodies((prev) => ({ ...prev, [letter.id]: String(snap.data().body || '') }));
        const authoritativeNow = await syncNow();
        if (!letter.opened && authoritativeNow >= letter.unlockAtMs) {
          await updateDoc(doc(db, 'rooms', roomId, 'future_messages', letter.id), {
            opened: true,
            updatedAt: serverTimestamp(),
          });
        }
        fireHeartConfetti();
      }
    } catch {
      setLetterMsg(isAr ? 'لا يمكن فتح هذه الرسالة قبل موعدها المحدد.' : 'This letter cannot be opened before its unlock time.');
    }
  }

  async function addCalendarEvent(e: FormEvent) {
    e.preventDefault();
    if (!evTitle.trim() || !evDate) return;
    const id = makeId('ev');
    await setDoc(doc(db, 'rooms', roomId, 'calendar_events', id), {
      id,
      authorId: currentUid,
      title: evTitle.trim().slice(0, 120),
      date: evDate,
      kind: evKind,
      note: '',
      createdAt: serverTimestamp(),
    });
    setEvTitle('');
    setEvDate('');
    playSoftChime('send');
  }

  async function saveRelationshipStart() {
    if (!relStart) return;
    await updateDoc(doc(db, 'rooms', roomId, 'private_world', 'main'), {
      relationshipStartDate: relStart,
      updatedAt: serverTimestamp(),
    });
    playSoftChime('send');
  }

  const daysTogether = computeDaysTogether(world?.relationshipStartDate || '');

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-bold text-white">{isAr ? 'عالمنا الخاص' : 'Our World'}</h2>
          <p className="text-sm text-[#B8A5CC] tabular-nums">
            {isAr ? `الرصيد المشترك: ${sharedPts} نقطة` : `Shared points: ${sharedPts} pts`}
            {daysTogether > 0 ? ` · ${daysTogether} ${isAr ? 'يوم معًا' : 'days together'}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-[#180F28] border border-[#2F1F4A] rounded-xl">
          {(
            [
              { id: 'home', ar: 'بيتنا الخاص', en: 'Home', Icon: Home },
              { id: 'island', ar: 'جزيرتنا', en: 'Island', Icon: Palmtree },
              { id: 'letters', ar: 'رسائل المستقبل', en: 'Future Letters', Icon: Mail },
              { id: 'calendar', ar: 'تقويم حكايتنا', en: 'Calendar', Icon: Calendar },
            ] as const
          ).map(({ id, ar, en, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                subTab === id ? 'bg-[#E11D74] text-white' : 'text-[#C7B3DC] hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{isAr ? ar : en}</span>
            </button>
          ))}
        </div>
      </div>

      {subTab === 'home' && (
        <div className="space-y-6">
          <div className="rounded-2xl overflow-hidden border border-[#352352] aspect-[21/9] relative">
            <MediaImage src={MEDIA.ourHome} alt="Our Home" className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0E0818]/90 via-transparent to-transparent" />
            <div className="absolute bottom-5 start-5">
              <h3 className="text-xl font-bold text-white">{isAr ? 'بيتنا الخاص' : 'Our Virtual Home'}</h3>
              <p className="text-xs text-[#DECBE8]">{world?.homeUnlockedRooms.length || 1}/{HOME_ROOMS.length} {isAr ? 'غرف مفتوحة' : 'rooms unlocked'}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-[#F472B6]">{isAr ? 'الغرف' : 'Rooms'}</h4>
              {HOME_ROOMS.map((room) => {
                const unlocked = Boolean(world?.homeUnlockedRooms.includes(room.id));
                return (
                  <div key={room.id} className="p-4 rounded-xl bg-[#180F28] border border-[#2F1F4A] flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-white">{isAr ? room.ar : room.en}</div>
                      <div className="text-xs text-[#B8A5CC] tabular-nums">{room.cost === 0 ? (isAr ? 'مجانية' : 'Starter') : `${room.cost} pts`}</div>
                    </div>
                    {unlocked ? (
                      <span className="inline-flex items-center gap-1 text-xs text-[#10B981]">
                        <Check className="w-4 h-4" />
                        <span>{isAr ? 'مفتوحة' : 'Unlocked'}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={sharedPts < room.cost}
                        onClick={() => unlockWorldItem('room', room.id, room.cost)}
                        className="px-3.5 py-2 rounded-lg bg-[#E11D74] hover:bg-[#BE185D] text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                      >
                        {isAr ? 'فتح' : 'Unlock'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-[#C084FC]">{isAr ? 'الأثاث والديكورات' : 'Furniture & Decor'}</h4>
              {HOME_FURNITURE.map((item) => {
                const unlocked = Boolean(world?.homeFurnitureIds.includes(item.id));
                return (
                  <div key={item.id} className="p-4 rounded-xl bg-[#180F28] border border-[#2F1F4A] flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-white">{isAr ? item.ar : item.en}</div>
                      <div className="text-xs text-[#B8A5CC] tabular-nums">{item.cost === 0 ? (isAr ? 'مضمنة' : 'Included') : `${item.cost} pts`}</div>
                    </div>
                    {unlocked ? (
                      <span className="inline-flex items-center gap-1 text-xs text-[#10B981]">
                        <Check className="w-4 h-4" />
                        <span>{isAr ? 'مقتناة' : 'Owned'}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={sharedPts < item.cost}
                        onClick={() => unlockWorldItem('furniture', item.id, item.cost)}
                        className="px-3.5 py-2 rounded-lg bg-[#221638] hover:bg-[#C084FC] hover:text-[#0E0818] text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                      >
                        {isAr ? 'إضافة' : 'Add'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {subTab === 'island' && (
        <div className="space-y-6">
          <div className="rounded-2xl overflow-hidden border border-[#352352] aspect-[21/9] relative">
            <MediaImage src={MEDIA.ourIsland} alt="Our Island" className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0E0818]/90 via-transparent to-transparent" />
            <div className="absolute bottom-5 start-5">
              <h3 className="text-xl font-bold text-white">{isAr ? 'جزيرتنا الخاصة' : 'Our Twilight Island'}</h3>
              <p className="text-xs text-[#DECBE8]">{world?.islandUnlockedZones.length || 1}/{ISLAND_ZONES.length} {isAr ? 'مناطق مفتوحة' : 'zones unlocked'}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {ISLAND_ZONES.map((z) => {
              const unlocked = Boolean(world?.islandUnlockedZones.includes(z.id));
              return (
                <div key={z.id} className="p-5 rounded-2xl bg-[#180F28] border border-[#2F1F4A] flex items-center justify-between gap-3">
                  <div>
                    <div className="text-base font-bold text-white">{isAr ? z.ar : z.en}</div>
                    <div className="text-xs text-[#B8A5CC] tabular-nums">{z.cost === 0 ? (isAr ? 'متاحة الآن' : 'Open now') : `${z.cost} pts`}</div>
                  </div>
                  {unlocked ? (
                    <span className="text-xs text-[#10B981] inline-flex items-center gap-1">
                      <Check className="w-4 h-4" />
                      <span>{isAr ? 'مفتوحة' : 'Open'}</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={sharedPts < z.cost}
                      onClick={() => unlockWorldItem('island', z.id, z.cost)}
                      className="px-4 py-2 rounded-lg bg-[#E11D74] text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                    >
                      {isAr ? 'فتح المنطقة' : 'Unlock'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'letters' && (
        <div className="space-y-6">
          <form onSubmit={sendFutureLetter} className="bg-[#180F28] border border-[#352352] rounded-2xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-white">{isAr ? 'اكتب رسالة للمستقبل' : 'Seal a Future Letter'}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="block space-y-1">
                <span className="text-xs text-[#D5C3E8]">{isAr ? 'عنوان الرسالة' : 'Title'}</span>
                <input
                  type="text"
                  value={letterTitle}
                  onChange={(e) => setLetterTitle(e.target.value)}
                  maxLength={120}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-[#D5C3E8]">{isAr ? 'تاريخ ووقت الفتح' : 'Unlock date & time'}</span>
                <input
                  type="datetime-local"
                  value={unlockDate}
                  onChange={(e) => setUnlockDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'محتوى الرسالة (مقفل حتى الموعد)' : 'Message body (locked until unlock time)'}</span>
              <textarea
                value={letterBody}
                onChange={(e) => setLetterBody(e.target.value)}
                rows={3}
                maxLength={2000}
                className="w-full p-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white resize-none"
              />
            </label>
            <button type="submit" className="px-6 py-3 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold cursor-pointer">
              {isAr ? 'أغلق الرسالة بالوقت' : 'Seal time-locked letter'}
            </button>
            {letterMsg && <p className="text-xs text-[#F472B6]">{letterMsg}</p>}
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {letters.map((l) => {
              const ready = nowMs >= l.unlockAtMs;
              return (
                <div key={l.id} className="p-5 rounded-2xl bg-[#180F28] border border-[#2F1F4A] space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#B8A5CC]">
                    <span className="inline-flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5 text-[#C084FC]" />
                      {ready ? (isAr ? 'متاحة للفتح' : 'Ready to open') : formatCountdown(l.unlockAtMs, nowMs)}
                    </span>
                    <span className="font-mono-code">{new Date(l.unlockAtMs).toLocaleDateString()}</span>
                  </div>
                  <div className="text-base font-bold text-white">{l.title}</div>
                  {openedBodies[l.id] ? (
                    <p className="text-sm text-[#E9DDF7] p-3 rounded-xl bg-[#0E0818] leading-relaxed whitespace-pre-wrap">
                      {openedBodies[l.id]}
                    </p>
                  ) : (
                    <button
                      type="button"
                      disabled={!ready && l.authorId !== currentUid}
                      onClick={() => openFutureLetter(l)}
                      className="px-4 py-2 rounded-lg bg-[#221638] hover:bg-[#E11D74] text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
                    >
                      {ready ? (isAr ? 'افتح الرسالة' : 'Open letter') : l.authorId === currentUid ? (isAr ? 'معاينة رسالتي' : 'Preview my letter') : (isAr ? 'مقفلة حتى الموعد' : 'Locked')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'calendar' && (
        <div className="space-y-6">
          <div className="bg-[#180F28] border border-[#352352] rounded-2xl p-6 flex flex-wrap items-center justify-between gap-6">
            <div>
              <div className="text-xs text-[#F472B6]">{isAr ? 'أيامنا معًا' : 'Days Together'}</div>
              <div className="text-5xl font-bold text-white tabular-nums mt-1">{daysTogether}</div>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-[#D5C3E8]">{isAr ? 'تاريخ بداية حكايتنا' : 'Relationship start date'}</span>
                <input
                  type="date"
                  value={relStart}
                  onChange={(e) => setRelStart(e.target.value)}
                  className="min-h-[44px] px-3 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
                />
              </label>
              <button
                type="button"
                onClick={saveRelationshipStart}
                className="min-h-[44px] px-4 rounded-xl bg-[#E11D74] text-white text-xs font-semibold cursor-pointer"
              >
                {isAr ? 'حفظ' : 'Save'}
              </button>
            </div>
          </div>

          <form onSubmit={addCalendarEvent} className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <label className="md:col-span-5 space-y-1">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'المناسبة' : 'Event'}</span>
              <input
                type="text"
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                maxLength={120}
                placeholder={isAr ? 'مثال: ذكرى الخطوبة' : 'e.g. Engagement anniversary'}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
              />
            </label>
            <label className="md:col-span-3 space-y-1">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'التاريخ' : 'Date'}</span>
              <input
                type="date"
                value={evDate}
                onChange={(e) => setEvDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
              />
            </label>
            <label className="md:col-span-2 space-y-1">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'النوع' : 'Type'}</span>
              <select
                value={evKind}
                onChange={(e) => setEvKind(e.target.value as 'anniversary' | 'birthday' | 'date' | 'milestone')}
                className="w-full min-h-[44px] px-2 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
              >
                <option value="anniversary">{isAr ? 'ذكرى' : 'Anniversary'}</option>
                <option value="birthday">{isAr ? 'عيد ميلاد' : 'Birthday'}</option>
                <option value="date">{isAr ? 'موعد' : 'Date'}</option>
                <option value="milestone">{isAr ? 'محطة' : 'Milestone'}</option>
              </select>
            </label>
            <button type="submit" className="md:col-span-2 min-h-[44px] rounded-xl bg-[#E11D74] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer">
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'إضافة' : 'Add'}</span>
            </button>
          </form>

          <div className="divide-y divide-[#2A1B42] bg-[#180F28] border border-[#2F1F4A] rounded-2xl overflow-hidden">
            {events.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#B8A5CC]">{isAr ? 'لا توجد مناسبات مضافة بعد.' : 'No milestones added yet.'}</div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">{ev.title}</div>
                    <div className="text-xs text-[#B8A5CC] font-mono-code">{ev.date} · {ev.kind}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {onCreateSecretFromEvent && (
                      <button
                        type="button"
                        onClick={() => onCreateSecretFromEvent(ev)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#221638] hover:bg-[#E11D74] text-[#F472B6] hover:text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>{isAr ? 'صندوق سري' : 'Secret Box'}</span>
                      </button>
                    )}
                    {ev.authorId === currentUid && (
                      <button
                        type="button"
                        onClick={() => deleteDoc(doc(db, 'rooms', roomId, 'calendar_events', ev.id))}
                        aria-label={isAr ? 'حذف المناسبة' : 'Delete event'}
                        className="p-2 text-[#B8A5CC] hover:text-[#F43F5E] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
