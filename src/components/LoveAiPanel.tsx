import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { Lock, Send, Sparkles } from 'lucide-react';
import type { Language, LoveAiMessage, LoveAiStyle } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiFetch } from '../lib/apiClient';
import { makeId } from '../utils/gameLogic';

interface LoveAiPanelProps {
  lang: Language;
  roomId: string;
  currentUid: string;
  privacyShareAiContext: boolean;
}

const STYLES: { id: LoveAiStyle; ar: string; en: string }[] = [
  { id: 'romantic', ar: 'رومانسي', en: 'Romantic' },
  { id: 'funny', ar: 'مضحك', en: 'Funny' },
  { id: 'spontaneous', ar: 'عفوي', en: 'Spontaneous' },
  { id: 'smart', ar: 'ذكي', en: 'Smart' },
];

const QUICK_TASKS = [
  { id: 'suggest_questions', ar: 'اقترح أسئلة جديدة', en: 'Suggest questions' },
  { id: 'date_ideas', ar: 'أفكار خروجات ومواعيد', en: 'Date ideas' },
  { id: 'love_letter', ar: 'اكتب رسالة رومانسية', en: 'Write a love note' },
  { id: 'custom_quiz', ar: 'أنشئ اختبارًا لنا', en: 'Build a mini quiz' },
  { id: 'compatibility_report', ar: 'تقرير توافق ترفيهي', en: 'Fun compatibility note' },
];

export function LoveAiPanel({ lang, roomId, currentUid, privacyShareAiContext }: LoveAiPanelProps) {
  const isAr = lang === 'ar';
  const [messages, setMessages] = useState<LoveAiMessage[]>([]);
  const [style, setStyle] = useState<LoveAiStyle>('romantic');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const path = `rooms/${roomId}/love_ai_conversations`;
    const q = query(
      collection(db, path),
      where('ownerId', '==', currentUid),
      orderBy('createdAt', 'asc'),
      limit(40)
    );
    const unsub = onSnapshot(
      q,
      (snap) => setMessages(snap.docs.map((d) => d.data() as LoveAiMessage)),
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [roomId, currentUid]);

  async function sendToLoveAi(text: string, taskType: string = 'chat') {
    if (!text.trim() && taskType === 'chat') return;
    setError('');
    setLoading(true);
    const userMsg = text.trim() || (QUICK_TASKS.find((t) => t.id === taskType)?.[isAr ? 'ar' : 'en'] || '');

    try {
      const userDocId = makeId('aiu');
      await setDoc(doc(db, 'rooms', roomId, 'love_ai_conversations', userDocId), {
        id: userDocId,
        ownerId: currentUid,
        role: 'user',
        style,
        content: userMsg.slice(0, 4000),
        createdAt: serverTimestamp(),
      });

      const res = await apiFetch('/api/love-ai', {
        method: 'POST',
        body: JSON.stringify({
          roomId,
          message: userMsg,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
          style,
          taskType,
          language: lang,
          consentedContext: privacyShareAiContext
            ? 'User opted in to couple-game context.'
            : '',
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          setError(isAr ? 'انتهت جلسة الدخول. يرجى تسجيل الدخول مجددًا.' : 'Your session expired. Please sign in again.');
        } else if (res.status === 429) {
          setError(isAr ? 'وصلت للحد المؤقت للرسائل. انتظر قليلًا ثم أعد المحاولة.' : 'Rate limit reached. Please wait a moment and try again.');
        } else {
          setError(data?.error || (isAr ? 'تعذر الاتصال بـ Love AI.' : 'Could not reach Love AI.'));
        }
        setLoading(false);
        return;
      }

      const botDocId = makeId('aib');
      await setDoc(doc(db, 'rooms', roomId, 'love_ai_conversations', botDocId), {
        id: botDocId,
        ownerId: currentUid,
        role: 'assistant',
        style,
        content: String(data.reply || '').slice(0, 4000),
        createdAt: serverTimestamp(),
      });
      setInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? 'حدث خطأ في الاتصال.' : 'Connection error.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    sendToLoveAi(input, 'chat');
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-bold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#C084FC]" />
            <span>Love AI</span>
          </h2>
          <p className="text-xs text-[#B8A5CC] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#F472B6]" />
            <span>
              {isAr
                ? 'محادثتك مع Love AI خاصة بك وحدك ولا يراها شريكك. التقارير للترفيه فقط.'
                : 'Your Love AI chat is strictly private to you. Compatibility notes are for fun only.'}
            </span>
          </p>
        </div>

        {/* Tone Selector */}
        <div className="flex items-center gap-1 p-1 bg-[#180F28] border border-[#2F1F4A] rounded-xl">
          {STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStyle(s.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                style === s.id ? 'bg-[#E11D74] text-white' : 'text-[#B8A5CC] hover:text-white'
              }`}
            >
              {isAr ? s.ar : s.en}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-2">
        {QUICK_TASKS.map((task) => (
          <button
            key={task.id}
            type="button"
            disabled={loading}
            onClick={() => sendToLoveAi('', task.id)}
            className="px-3.5 py-2 rounded-xl bg-[#221638] hover:bg-[#31204F] border border-[#3C285F] text-xs text-[#E9DDF7] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {isAr ? task.ar : task.en}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="bg-[#180F28] border border-[#352352] rounded-2xl p-5 min-h-[340px] max-h-[500px] overflow-y-auto space-y-4">
        {messages.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <Sparkles className="w-8 h-8 text-[#C084FC]/70 mx-auto" />
            <p className="text-sm text-[#B8A5CC]">
              {isAr
                ? 'اسأل Love AI عن أفكار مواعيد، أسئلة جديدة، أو رسالة لطيفة لشريكك.'
                : 'Ask Love AI for date ideas, fresh questions, or a sweet message for your partner.'}
            </p>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-[#E11D74] text-white'
                    : 'bg-[#221638] border border-[#352352] text-[#F7F1FC]'
                }`}
              >
                {m.content}
              </div>
            </div>
          ))
        )}
        {loading && (
          <div className="text-xs text-[#C084FC]">
            {isAr ? 'Love AI يكتب الآن...' : 'Love AI is writing...'}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-[#3D1227] border border-[#E11D74]/50 text-xs text-[#FBCFE8]">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex gap-3">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={1000}
          placeholder={isAr ? 'اكتب رسالتك إلى Love AI...' : 'Message Love AI...'}
          className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#180F28] border border-[#352352] focus:border-[#C084FC] focus:outline-none text-sm text-white"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          aria-label={isAr ? 'إرسال' : 'Send'}
          className="min-h-[48px] px-5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
