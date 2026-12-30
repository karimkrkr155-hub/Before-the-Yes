import { useEffect, useRef, useState } from 'react';
import { Music, Pause, Play } from 'lucide-react';
import { formatAudioTime, sanitizeImageUrl } from '../utils/gameLogic';
import { isProtectedProxyUrl, hasExposedStorageToken } from '../utils/mediaUrl';
import { apiFetch } from '../lib/apiClient';
import { ProtectedImage } from './ProtectedMedia';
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
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [resolvedAudioUrl, setResolvedAudioUrl] = useState('');
  const [currentSec, setCurrentSec] = useState(0);
  const [durationSec, setDurationSec] = useState(durationHintSec);
  const [audioError, setAudioError] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setPlaying(false);
    setCurrentSec(0);
    setAudioError('');
    setDurationSec(durationHintSec);

    if (!audioUrl) {
      setResolvedAudioUrl('');
      return;
    }

    // Never pass exposed legacy Firebase Storage download tokens directly to <audio>
    if (hasExposedStorageToken(audioUrl)) {
      setResolvedAudioUrl('');
      setAudioError(
        isAr
          ? 'هذا الرابط القديم محجوب لأسباب أمنية. يرجى إعادة رفع المقطع أو استخدام البروكسي المحمي.'
          : 'This legacy token URL is blocked for security. Please play via the protected proxy.'
      );
      return;
    }

    if (!isProtectedProxyUrl(audioUrl)) {
      setResolvedAudioUrl(audioUrl);
      return;
    }

    setLoadingAudio(true);
    setResolvedAudioUrl('');
    apiFetch(audioUrl, { method: 'GET' })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedAudioUrl(objectUrl);
      })
      .catch(() => {
        if (active) {
          setAudioError(
            isAr
              ? 'تعذر تحميل المقطع الصوتي المحمي (قد يكون الصندوق مقفلًا أو انتهت الجلسة).'
              : 'Could not load protected audio (box may be locked or session expired).'
          );
        }
      })
      .finally(() => {
        if (active) setLoadingAudio(false);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [audioUrl, durationHintSec, isAr]);

  async function togglePlay() {
    const el = audioRef.current;
    if (!el || !resolvedAudioUrl) return;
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

  const safeCover = coverUrl
    ? isProtectedProxyUrl(coverUrl)
      ? coverUrl
      : sanitizeImageUrl(coverUrl)
    : '';
  const maxDur = durationSec > 0 ? durationSec : Math.max(1, currentSec);
  const pct = Math.min(100, Math.max(0, (currentSec / maxDur) * 100));

  return (
    <div className="rounded-2xl bg-[#140A24] border border-[#4D3475] p-4 sm:p-5 space-y-4">
      <audio
        ref={audioRef}
        src={resolvedAudioUrl || undefined}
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
          if (!resolvedAudioUrl) return;
          setPlaying(false);
          setAudioError(isAr ? 'تعذر تحميل المقطع الصوتي.' : 'Could not load audio track.');
        }}
      />

      <div className="flex items-center gap-4">
        <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#221638] border border-[#3E2861] flex items-center justify-center shrink-0">
          {safeCover ? (
            <ProtectedImage src={safeCover} alt={title} className="w-full h-full object-cover" />
          ) : (
            <Music className="w-6 h-6 text-[#F472B6]" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-xs text-[#C084FC]">
            {loadingAudio
              ? isAr ? 'جارٍ تحميل الصوت بأمان...' : 'Loading protected audio...'
              : isAr ? 'أغنيتنا الخاصة' : 'Our Special Song'}
          </div>
          <div className="text-base font-bold text-white truncate">{title}</div>
          {artist && <div className="text-xs text-[#B8A5CC] truncate">{artist}</div>}
        </div>

        <button
          type="button"
          onClick={togglePlay}
          disabled={!resolvedAudioUrl || loadingAudio}
          aria-label={playing ? (isAr ? 'إيقاف مؤقت' : 'Pause') : isAr ? 'تشغيل' : 'Play'}
          className="w-12 h-12 rounded-full bg-[#E11D74] hover:bg-[#BE185D] disabled:opacity-50 text-white flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95 glow-rose"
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
