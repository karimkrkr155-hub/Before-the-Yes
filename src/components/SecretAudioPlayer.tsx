import { useEffect, useRef, useState } from 'react';
import { Music, Pause, Play } from 'lucide-react';
import { formatAudioTime, sanitizeImageUrl } from '../utils/gameLogic';
import type { Language } from '../types';

interface SecretAudioPlayerProps {
  lang: Language;
  audioUrl: string;
  title: string;
  artist: string;
  coverUrl?: string;
  durationHintSec?: number;
}

export function SecretAudioPlayer({
  lang,
  audioUrl,
  title,
  artist,
  coverUrl,
  durationHintSec = 0,
}: SecretAudioPlayerProps) {
  const isAr = lang === 'ar';
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(durationHintSec);
  const [audioError, setAudioError] = useState('');

  useEffect(() => {
    setPlaying(false);
    setCurrentSec(0);
    setAudioError('');
    setDurationSec(durationHintSec);
  }, [audioUrl, durationHintSec]);

  async function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    setAudioError('');
    if (playing) {
      el.pause();
      setPlaying(false);
      return;
    }
    try {
      await el.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
      setAudioError(
        isAr
          ? 'تعذر تشغيل الملف الصوتي. تأكد من صلاحية الرابط أو الصيغة.'
          : 'Could not play audio file. Please check format or access.'
      );
    }
  }

  function handleSeek(nextSec: number) {
    const el = audioRef.current;
    if (!el || !Number.isFinite(nextSec)) return;
    el.currentTime = nextSec;
    setCurrentSec(nextSec);
  }

  const safeCover = coverUrl ? sanitizeImageUrl(coverUrl) : '';
  const maxDur = durationSec > 0 ? durationSec : Math.max(1, currentSec);
  const pct = Math.min(100, Math.max(0, (currentSec / maxDur) * 100));

  return (
    <div className="rounded-2xl bg-[#140A24] border border-[#4D3475] p-4 sm:p-5 space-y-4">
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDurationSec(d);
        }}
        onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setCurrentSec(0);
        }}
        onError={() => {
          setPlaying(false);
          setAudioError(isAr ? 'تعذر تحميل المقطع الصوتي.' : 'Could not load audio track.');
        }}
      />

      <div className="flex items-center gap-4">
        <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#221638] border border-[#3E2861] flex items-center justify-center shrink-0">
          {safeCover ? (
            <img src={safeCover} alt={title} className="w-full h-full object-cover" />
          ) : (
            <Music className="w-6 h-6 text-[#F472B6]" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-xs text-[#C084FC]">
            {isAr ? 'أغنيتنا الخاصة' : 'Our Special Song'}
          </div>
          <div className="text-base font-bold text-white truncate">{title}</div>
          {artist && <div className="text-xs text-[#B8A5CC] truncate">{artist}</div>}
        </div>

        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? (isAr ? 'إيقاف مؤقت' : 'Pause') : isAr ? 'تشغيل' : 'Play'}
          className="w-12 h-12 rounded-full bg-[#E11D74] hover:bg-[#BE185D] text-white flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95 glow-rose"
        >
          {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ms-0.5" />}
        </button>
      </div>

      <div className="space-y-1.5" dir="ltr">
        <input
          type="range"
          min={0}
          max={maxDur}
          step={0.1}
          value={Math.min(currentSec, maxDur)}
          onChange={(e) => handleSeek(Number(e.target.value))}
          aria-label={isAr ? 'شريط التقدم الصوتي' : 'Audio progress'}
          className="w-full h-1.5 rounded-full accent-[#E11D74] bg-[#2D1B49] cursor-pointer"
        />
        <div className="flex items-center justify-between text-[11px] font-mono-code text-[#B8A5CC] tabular-nums">
          <span>{formatAudioTime(currentSec)}</span>
          <span>{durationSec > 0 ? formatAudioTime(durationSec) : '--:--'}</span>
        </div>
        <div className="sr-only">{Math.round(pct)}%</div>
      </div>

      {audioError && <p className="text-xs text-[#FB7185]">{audioError}</p>}
    </div>
  );
}
