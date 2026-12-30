import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Award, Trophy } from 'lucide-react';
import type { Achievement, Language, RoomMember, ScoreEntry } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { ACHIEVEMENT_DEFS, GAME_MODES } from '../data/content';

interface StatsPanelProps {
  lang: Language;
  roomId: string;
  members: RoomMember[];
}

export function StatsPanel({ lang, roomId, members }: StatsPanelProps) {
  const isAr = lang === 'ar';
  const [scores, setScores] = useState<ScoreEntry[]>([]);
  const [achievements, setAchievements] = useState<Achievement[]>([]);

  useEffect(() => {
    const sPath = `rooms/${roomId}/scores`;
    const sq = query(collection(db, sPath), orderBy('createdAt', 'desc'), limit(25));
    const u1 = onSnapshot(
      sq,
      (snap) => setScores(snap.docs.map((d) => d.data() as ScoreEntry)),
      (err) => handleFirestoreError(err, OperationType.LIST, sPath)
    );

    const aPath = `rooms/${roomId}/achievements`;
    const aq = query(collection(db, aPath), limit(25));
    const u2 = onSnapshot(
      aq,
      (snap) => setAchievements(snap.docs.map((d) => d.data() as Achievement)),
      (err) => handleFirestoreError(err, OperationType.LIST, aPath)
    );

    return () => {
      u1();
      u2();
    };
  }, [roomId]);

  const unlockedKeys = new Set(achievements.map((a) => a.key));
  const avgMatch =
    scores.length > 0
      ? Math.round(scores.reduce((acc, s) => acc + s.matchPercent, 0) / scores.length)
      : 0;

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="space-y-1">
        <h2 className="text-2xl font-bold text-white">{isAr ? 'النتائج والإحصائيات' : 'Results & Leaderboard'}</h2>
        <p className="text-sm text-[#B8A5CC]">
          {isAr
            ? 'منافسة دافئة بدون ضغط — كل جولة تزيد من نقاطكما ومستوى عالمكما المشترك.'
            : 'Warm, zero-pressure play — every round grows your shared world together.'}
        </p>
      </div>

      {/* Player Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {members.map((m) => (
          <div key={m.uid} className="bg-[#180F28] border border-[#352352] rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-[#221638] flex items-center justify-center text-xl overflow-hidden">
                {m.avatar.startsWith('http') ? (
                  <img src={m.avatar} alt={m.displayName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  m.avatar
                )}
              </div>
              <div>
                <div className="font-bold text-white">{m.displayName}</div>
                <div className="text-xs text-[#B8A5CC]">
                  {isAr ? `المستوى ${m.level}` : `Level ${m.level}`}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#2A1B42]">
              <div>
                <div className="text-2xl font-bold text-[#F472B6] tabular-nums">{m.totalPoints}</div>
                <div className="text-xs text-[#B8A5CC]">{isAr ? 'النقاط' : 'Points'}</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-white tabular-nums">{m.wins}</div>
                <div className="text-xs text-[#B8A5CC]">{isAr ? 'مرات الفوز' : 'Wins'}</div>
              </div>
            </div>
          </div>
        ))}

        <div className="bg-[#180F28] border border-[#352352] rounded-2xl p-6 flex flex-col justify-between">
          <div className="flex items-center gap-2 text-sm text-[#C084FC]">
            <Trophy className="w-4 h-4" />
            <span>{isAr ? 'متوسط التطابق' : 'Average Match'}</span>
          </div>
          <div className="text-4xl font-bold text-white tabular-nums mt-3">{avgMatch}%</div>
          <div className="text-xs text-[#B8A5CC] mt-1 tabular-nums">
            {isAr ? `${scores.length} جولة مكتملة` : `${scores.length} completed rounds`}
          </div>
        </div>
      </div>

      {/* Achievements */}
      <section className="space-y-4">
        <h3 className="text-lg font-bold text-white flex items-center gap-2">
          <Award className="w-5 h-5 text-[#FDE68A]" />
          <span>{isAr ? 'الشارات والإنجازات' : 'Badges & Achievements'}</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {ACHIEVEMENT_DEFS.map((ach) => {
            const unlocked = unlockedKeys.has(ach.key);
            return (
              <div
                key={ach.key}
                className={`p-4 rounded-xl border ${
                  unlocked
                    ? 'bg-[#221638] border-[#E11D74]/60 text-white'
                    : 'bg-[#140C21] border-[#291B40] text-[#8D77A6]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs mb-1">
                  <span>{unlocked ? (isAr ? 'مكتمل' : 'Unlocked') : (isAr ? 'مقفل' : 'Locked')}</span>
                  <span className="tabular-nums">+{ach.reward} pts</span>
                </div>
                <div className="text-sm font-semibold">{isAr ? ach.ar : ach.en}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Match History */}
      <section className="space-y-3">
        <h3 className="text-lg font-bold text-white">{isAr ? 'سجل الجولات السابقة' : 'Recent Rounds'}</h3>
        {scores.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#180F28] border border-[#2F1F4A] text-sm text-[#B8A5CC] text-center">
            {isAr ? 'لم تُلعب أي جولة مكتملة بعد. ابدآ أول لعبة الآن!' : 'No completed rounds yet. Start your first game!'}
          </div>
        ) : (
          <div className="divide-y divide-[#2A1B42] bg-[#180F28] border border-[#2F1F4A] rounded-2xl overflow-hidden">
            {scores.map((s) => {
              const mode = GAME_MODES.find((g) => g.id === s.gameType);
              return (
                <div key={s.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-semibold text-white">{isAr ? mode?.titleAr || s.gameType : mode?.titleEn || s.gameType}</div>
                    <div className="text-xs text-[#B8A5CC] truncate max-w-md">{s.summary}</div>
                  </div>
                  <div className="text-xs text-[#E9DDF7] tabular-nums shrink-0">
                    {s.matchPercent}% · +{s.p1Score} / +{s.p2Score} pts
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
