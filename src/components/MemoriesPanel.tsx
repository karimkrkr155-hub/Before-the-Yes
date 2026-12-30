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
} from 'firebase/firestore';
import { Lock, Plus, Trash2 } from 'lucide-react';
import type { Language, MemoryItem } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { makeId, sanitizeImageUrl } from '../utils/gameLogic';
import { MEDIA } from '../assets/media';
import { MediaImage } from './MediaImage';
import { playSoftChime } from '../utils/celebrate';

interface MemoriesPanelProps {
  lang: Language;
  roomId: string;
  currentUid: string;
  onOpenOurSecret?: () => void;
}

export function MemoriesPanel({ lang, roomId, currentUid, onOpenOurSecret }: MemoriesPanelProps) {
  const isAr = lang === 'ar';
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');

  useEffect(() => {
    const path = `rooms/${roomId}/memories`;
    const q = query(collection(db, path), orderBy('date', 'desc'), limit(40));
    const unsub = onSnapshot(
      q,
      (snap) => setMemories(snap.docs.map((d) => d.data() as MemoryItem)),
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [roomId]);

  async function addMemory(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const id = makeId('mem');
    const safeUrl = sanitizeImageUrl(imageUrl);
    await setDoc(doc(db, 'rooms', roomId, 'memories', id), {
      id,
      authorId: currentUid,
      title: title.trim().slice(0, 120),
      date: date.slice(0, 20),
      description: description.trim().slice(0, 1000),
      imageUrl: safeUrl.slice(0, 600),
      category: 'memory',
      createdAt: serverTimestamp(),
    });

    if (memories.length + 1 >= 10) {
      const achRef = doc(db, 'rooms', roomId, 'achievements', 'ten_memories');
      if (!(await getDoc(achRef)).exists()) {
        await setDoc(achRef, {
          id: 'ten_memories',
          key: 'ten_memories',
          titleAr: 'أول 10 ذكريات في المتحف',
          titleEn: '10 Museum Memories',
          unlockedByUid: currentUid,
          rewardPoints: 100,
          createdAt: serverTimestamp(),
        });
      }
    }

    setTitle('');
    setDescription('');
    setImageUrl('');
    setShowForm(false);
    playSoftChime('send');
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="rounded-2xl overflow-hidden border border-[#352352] aspect-[21/8] relative">
        <MediaImage src={MEDIA.memoryMuseum} alt="Memory Museum" className="w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0E0818]/90 via-[#0E0818]/30 to-transparent" />
        <div className="absolute bottom-5 start-5 end-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-white">{isAr ? 'متحف الذكريات' : 'Memory Museum'}</h2>
            <p className="text-xs text-[#DECBE8]">{memories.length} {isAr ? 'ذكريات محفوظة في غرفتكما فقط' : 'private memories saved in your room'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenOurSecret && (
              <button
                type="button"
                onClick={onOpenOurSecret}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#221638]/90 hover:bg-[#352158] border border-[#E11D74]/50 text-[#F472B6] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Lock className="w-4 h-4" />
                <span>{isAr ? 'سرّنا' : 'Our Secret'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'إضافة ذكرى' : 'Add memory'}</span>
            </button>
          </div>
        </div>
      </div>

      {showForm && (
        <form onSubmit={addMemory} className="bg-[#180F28] border border-[#352352] rounded-2xl p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'عنوان الذكرى' : 'Memory title'}</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'التاريخ' : 'Date'}</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-[#D5C3E8]">{isAr ? 'رابط صورة (اختياري HTTPS)' : 'Image URL (optional HTTPS)'}</span>
            <input
              type="url"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              maxLength={600}
              placeholder="https://..."
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-[#D5C3E8]">{isAr ? 'الوصف والقصة' : 'Story / description'}</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              maxLength={1000}
              className="w-full p-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white resize-none"
            />
          </label>
          <button type="submit" className="px-6 py-3 rounded-xl bg-[#E11D74] text-white text-sm font-semibold cursor-pointer">
            {isAr ? 'حفظ الذكرى' : 'Save memory'}
          </button>
        </form>
      )}

      {memories.length === 0 ? (
        <div className="p-10 rounded-2xl bg-[#180F28] border border-[#2F1F4A] text-center text-sm text-[#B8A5CC]">
          {isAr ? 'متحف الذكريات جاهز! أضيفا أول لحظة مميزة تجمعكما.' : 'Your museum is ready. Add your first special memory together!'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {memories.map((mem) => (
            <article key={mem.id} className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl overflow-hidden flex flex-col">
              {mem.imageUrl && (
                <div className="aspect-[16/10] overflow-hidden">
                  <MediaImage src={mem.imageUrl} alt={mem.title} className="w-full h-full object-cover" />
                </div>
              )}
              <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="text-xs font-mono-code text-[#F472B6]">{mem.date}</div>
                  <h3 className="text-base font-bold text-white">{mem.title}</h3>
                  {mem.description && <p className="text-xs text-[#C7B3DC] leading-relaxed">{mem.description}</p>}
                </div>
                {mem.authorId === currentUid && (
                  <button
                    type="button"
                    onClick={() => deleteDoc(doc(db, 'rooms', roomId, 'memories', mem.id))}
                    className="self-end p-2 text-[#8D77A6] hover:text-[#F43F5E] cursor-pointer"
                    aria-label={isAr ? 'حذف الذكرى' : 'Delete memory'}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
