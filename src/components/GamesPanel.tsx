import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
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
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Eraser,
  Heart,
  Lock,
  Mic,
  Plus,
  Send,
  Square,
  Trophy,
} from 'lucide-react';
import type {
  CustomQuestion,
  GameSession,
  GameType,
  Language,
  PrivateAnswer,
  RoomMember,
} from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiFetch } from '../lib/apiClient';
import { GAME_MODES, PROMPT_BANK, QUESTION_CATEGORIES } from '../data/content';
import { computeLevel, makeId } from '../utils/gameLogic';
import { fireHeartConfetti, playSoftChime } from '../utils/celebrate';

interface GamesPanelProps {
  lang: Language;
  roomId: string;
  currentUid: string;
  members: RoomMember[];
  onPointsAwarded: (delta: number) => void;
}

export function GamesPanel({ lang, roomId, currentUid, members, onPointsAwarded }: GamesPanelProps) {
  const isAr = lang === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [sessions, setSessions] = useState<GameSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [myAnswerDoc, setMyAnswerDoc] = useState<PrivateAnswer | null>(null);
  const [customQuestions, setCustomQuestions] = useState<CustomQuestion[]>([]);

  // Active input states
  const [answerText, setAnswerText] = useState('');
  const [guessText, setGuessText] = useState('');
  const [clueInput, setClueInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');

  // Custom question modal
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [newQText, setNewQText] = useState('');
  const [newQCategory, setNewQCategory] = useState('romantic');

  // Timer for Rapid Fire
  const [secondsLeft, setSecondsLeft] = useState(25);

  // Drawing Canvas state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [brushColor, setBrushColor] = useState('#F472B6');

  // Voice Recorder state (explicit consent required)
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [audioDataUrl, setAudioDataUrl] = useState('');
  const [micError, setMicError] = useState('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Ensure microphone stream and recorder are always released on unmount
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      mediaRecorderRef.current = null;
      activeStreamRef.current?.getTracks().forEach((t) => t.stop());
      activeStreamRef.current = null;
    };
  }, []);

  const me = members.find((m) => m.uid === currentUid);
  const partner = members.find((m) => m.uid !== currentUid);

  // Subscribe to recent game sessions in room
  useEffect(() => {
    const path = `rooms/${roomId}/game_sessions`;
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(15));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as GameSession);
        setSessions(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [roomId]);

  // Subscribe to custom questions
  useEffect(() => {
    const path = `rooms/${roomId}/custom_questions`;
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => setCustomQuestions(snap.docs.map((d) => d.data() as CustomQuestion)),
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [roomId]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.sessionId === activeSessionId) || null,
    [sessions, activeSessionId]
  );

  // Listen to own private answer doc for active session
  useEffect(() => {
    if (!activeSessionId) {
      setMyAnswerDoc(null);
      return;
    }
    const ref = doc(db, 'rooms', roomId, 'game_sessions', activeSessionId, 'private_answers', currentUid);
    const unsub = onSnapshot(
      ref,
      (snap) => setMyAnswerDoc(snap.exists() ? (snap.data() as PrivateAnswer) : null),
      () => setMyAnswerDoc(null)
    );
    return unsub;
  }, [roomId, activeSessionId, currentUid]);

  // Timer effect for Rapid Fire
  useEffect(() => {
    if (!activeSession || activeSession.gameType !== 'quick_challenge' || activeSession.status !== 'active' || myAnswerDoc) {
      return;
    }
    setSecondsLeft(25);
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeSession?.sessionId, activeSession?.status, myAnswerDoc]);

  // Draw received image onto canvas when viewing partner's drawing
  useEffect(() => {
    if (!activeSession || activeSession.gameType !== 'draw_guess' || !activeSession.drawingData) return;
    if (activeSession.hostId === currentUid) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = activeSession.drawingData;
  }, [activeSession?.drawingData, activeSession?.hostId, currentUid]);

  const activeMeta = useMemo(
    () => GAME_MODES.find((g) => g.id === activeSession?.gameType) || null,
    [activeSession?.gameType]
  );

  const filteredModes = useMemo(() => {
    if (selectedCategory === 'all') return GAME_MODES;
    return GAME_MODES.filter((g) => g.category === selectedCategory);
  }, [selectedCategory]);

  async function startGame(gameType: GameType) {
    setFeedback('');
    const customPool = customQuestions.filter(
      (q) => selectedCategory === 'all' || q.category === selectedCategory
    );
    const bankPool = PROMPT_BANK.filter((p) => p.gameType === gameType);

    let promptText = '';
    let promptOptions: string[] = [];
    let category = selectedCategory === 'all' ? 'romantic' : selectedCategory;

    if (customPool.length > 0 && Math.random() < 0.3 && !['draw_guess', 'guess_emoji', 'voice_guess'].includes(gameType)) {
      const cq = customPool[Math.floor(Math.random() * customPool.length)];
      promptText = cq.text;
      promptOptions = cq.options || [];
      category = cq.category;
    } else if (bankPool.length > 0) {
      const pick = bankPool[Math.floor(Math.random() * bankPool.length)];
      promptText = isAr ? pick.ar : pick.en;
      promptOptions = (isAr ? pick.optionsAr : pick.optionsEn) || [];
      category = pick.category;
    }

    const sessionId = makeId('gs');
    const sessionRef = doc(db, 'rooms', roomId, 'game_sessions', sessionId);
    try {
      await setDoc(sessionRef, {
        sessionId,
        gameType,
        category,
        status: 'active',
        hostId: currentUid,
        roundIndex: 1,
        totalRounds: 1,
        promptText: promptText.slice(0, 500),
        promptOptions: promptOptions.slice(0, 8),
        clueText: '',
        drawingData: '',
        audioClue: '',
        submittedUids: [],
        revealedP1Uid: '',
        revealedP1Answer: '',
        revealedP2Uid: '',
        revealedP2Answer: '',
        matchPercent: 0,
        p1RoundPoints: 0,
        p2RoundPoints: 0,
        winnerUid: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveSessionId(sessionId);
      setAnswerText('');
      setGuessText('');
      setClueInput('');
      setAudioDataUrl('');
      setVoiceConsent(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `rooms/${roomId}/game_sessions/${sessionId}`);
    }
  }

  async function saveClueForHost(e: FormEvent) {
    e.preventDefault();
    if (!activeSession) return;
    setSubmitting(true);
    setFeedback('');
    try {
      let drawingData = activeSession.drawingData;
      if (activeSession.gameType === 'draw_guess' && canvasRef.current) {
        drawingData = canvasRef.current.toDataURL('image/png').slice(0, 115000);
      }

      const secretPhrase = answerText.trim().slice(0, 400);
      if (!secretPhrase) {
        setFeedback(isAr ? 'اكتب الكلمة السرية أولًا.' : 'Enter the secret word first.');
        return;
      }

      // Server-side cryptographic commitment bound to room + session + uid
      const commitmentRes = await apiFetch('/api/commitment', {
        method: 'POST',
        body: JSON.stringify({
          roomId,
          sessionId: activeSession.sessionId,
          userId: currentUid,
          answer: secretPhrase,
        }),
      });
      if (!commitmentRes.ok) {
        const errData = await commitmentRes.json().catch(() => ({}));
        setFeedback(
          errData?.error ||
            (isAr ? 'تعذر تأمين الإجابة عبر الخادم. أعد المحاولة.' : 'Could not secure your clue on the server. Please retry.')
        );
        return;
      }
      const { commitment = '' } = await commitmentRes.json();

      const sessionRef = doc(db, 'rooms', roomId, 'game_sessions', activeSession.sessionId);
      const ansRef = doc(db, 'rooms', roomId, 'game_sessions', activeSession.sessionId, 'private_answers', currentUid);

      await runTransaction(db, async (tx) => {
        const sSnap = await tx.get(sessionRef);
        if (!sSnap.exists()) throw new Error(isAr ? 'الجولة غير موجودة.' : 'Session not found.');
        const sData = sSnap.data() as GameSession;
        if (sData.status !== 'active') throw new Error(isAr ? 'انتهت هذه الجولة بالفعل.' : 'Round already revealed.');
        if (sData.hostId !== currentUid) throw new Error(isAr ? 'فقط منشئ الجولة يرسل التلميح.' : 'Only the host can set the clue.');
        if (sData.submittedUids.includes(currentUid)) {
          throw new Error(isAr ? 'تم إرسال التلميح بالفعل ولا يمكن تعديله.' : 'Clue already locked.');
        }
        const aSnap = await tx.get(ansRef);
        if (aSnap.exists()) {
          throw new Error(isAr ? 'تم قفل إجابتك مسبقًا.' : 'Answer already locked.');
        }

        tx.set(ansRef, {
          userId: currentUid,
          answer: secretPhrase,
          commitment: String(commitment).slice(0, 128),
          targetGuess: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.update(sessionRef, {
          clueText: clueInput.trim().slice(0, 300),
          drawingData: drawingData.slice(0, 120000),
          audioClue: audioDataUrl.slice(0, 240000),
          submittedUids: Array.from(new Set([...sData.submittedUids, currentUid])).slice(0, 2),
          updatedAt: serverTimestamp(),
        });
      });

      playSoftChime('send');
      setFeedback(isAr ? 'تم إرسال التلميح! بانتظار تخمين شريكك.' : 'Clue sent! Waiting for your partner to guess.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : isAr ? 'حدث خطأ أثناء الإرسال.' : 'Error sending clue.');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitSecretAnswer(overrideAnswer?: string) {
    if (!activeSession) return;
    const finalAnswer = (overrideAnswer ?? answerText).trim().slice(0, 400);
    if (!finalAnswer) {
      setFeedback(isAr ? 'يرجى كتابة أو اختيار إجابتك أولًا.' : 'Please enter or select your answer first.');
      return;
    }

    setSubmitting(true);
    setFeedback('');
    try {
      // Server-side cryptographic commitment hash bound to room + session + uid
      const commitRes = await apiFetch('/api/commitment', {
        method: 'POST',
        body: JSON.stringify({
          roomId,
          sessionId: activeSession.sessionId,
          userId: currentUid,
          answer: finalAnswer,
        }),
      });
      if (!commitRes.ok) {
        const errData = await commitRes.json().catch(() => ({}));
        setFeedback(
          errData?.error ||
            (isAr ? 'تعذر قفل إجابتك عبر الخادم. أعد المحاولة.' : 'Could not secure your answer on the server. Please retry.')
        );
        return;
      }
      const { commitment = '' } = await commitRes.json();

      const sessionRef = doc(db, 'rooms', roomId, 'game_sessions', activeSession.sessionId);
      const ansRef = doc(db, 'rooms', roomId, 'game_sessions', activeSession.sessionId, 'private_answers', currentUid);

      // Transaction #1: Atomically lock immutable private answer and update submittedUids
      const txResult = await runTransaction(db, async (tx) => {
        const sSnap = await tx.get(sessionRef);
        if (!sSnap.exists()) throw new Error(isAr ? 'الجولة غير موجودة.' : 'Session not found.');
        const sData = sSnap.data() as GameSession;
        if (sData.status !== 'active') {
          return { nextSubmitted: sData.submittedUids, alreadyRevealed: true };
        }
        const existingAns = await tx.get(ansRef);
        if (existingAns.exists() || sData.submittedUids.includes(currentUid)) {
          return { nextSubmitted: sData.submittedUids, alreadyRevealed: false };
        }

        const nextSubmitted = Array.from(new Set([...sData.submittedUids, currentUid])).slice(0, 2);

        tx.set(ansRef, {
          userId: currentUid,
          answer: finalAnswer,
          commitment: String(commitment).slice(0, 128),
          targetGuess: guessText.trim().slice(0, 400),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.update(sessionRef, {
          submittedUids: nextSubmitted,
          updatedAt: serverTimestamp(),
        });

        return { nextSubmitted, alreadyRevealed: false };
      });

      if (txResult.alreadyRevealed) {
        return;
      }

      // If BOTH players submitted, ask the backend to read real Firestore docs and evaluate authoritatively
      if (txResult.nextSubmitted.length === 2) {
        const evalRes = await apiFetch('/api/games/evaluate', {
          method: 'POST',
          body: JSON.stringify({
            roomId,
            sessionId: activeSession.sessionId,
          }),
        });

        if (!evalRes.ok) {
          const errData = await evalRes.json().catch(() => ({}));
          setFeedback(
            errData?.error ||
              (isAr
                ? 'تم قفل إجابتك بنجاح، لكن تعذر احتساب النتيجة من الخادم الآن. أعد فتح الجولة للمحاولة.'
                : 'Your answer is locked securely, but server evaluation failed. Reopen the round to retry.')
          );
          return;
        }

        const evalResult = (await evalRes.json()) as {
          alreadyRevealed?: boolean;
          serverPersisted?: boolean;
          matchPercent: number;
          p1Points: number;
          p2Points: number;
          winnerUid: string;
          p1Uid: string;
          p2Uid: string;
          revealedP1Answer: string;
          revealedP2Answer: string;
        };

        if (evalResult.serverPersisted) {
          if (!evalResult.alreadyRevealed) {
            onPointsAwarded(evalResult.p1Points + evalResult.p2Points);
            fireHeartConfetti();
            playSoftChime('win');
          }
          return;
        }

        const scoreId = activeSession.sessionId;
        const scoreRef = doc(db, 'rooms', roomId, 'scores', scoreId);
        const p1MemberRef = doc(db, 'rooms', roomId, 'members', evalResult.p1Uid);
        const p2MemberRef = doc(db, 'rooms', roomId, 'members', evalResult.p2Uid);

        // Transaction #2: Reveal session, write deterministic score doc, and award member points once
        const revealedNow = await runTransaction(db, async (tx) => {
          const sSnap = await tx.get(sessionRef);
          const scSnap = await tx.get(scoreRef);
          if (!sSnap.exists()) return false;
          const sData = sSnap.data() as GameSession;
          if (sData.status !== 'active' || scSnap.exists()) return false;

          const p1Snap = await tx.get(p1MemberRef);
          const p2Snap = evalResult.p2Uid !== evalResult.p1Uid ? await tx.get(p2MemberRef) : null;

          tx.update(sessionRef, {
            status: 'revealed',
            submittedUids: txResult.nextSubmitted,
            revealedP1Uid: evalResult.p1Uid,
            revealedP1Answer: String(evalResult.revealedP1Answer || '').slice(0, 400),
            revealedP2Uid: evalResult.p2Uid,
            revealedP2Answer: String(evalResult.revealedP2Answer || '').slice(0, 400),
            matchPercent: evalResult.matchPercent,
            p1RoundPoints: evalResult.p1Points,
            p2RoundPoints: evalResult.p2Points,
            winnerUid: evalResult.winnerUid,
            updatedAt: serverTimestamp(),
          });

          tx.set(scoreRef, {
            id: scoreId,
            gameType: sData.gameType,
            p1Uid: evalResult.p1Uid,
            p1Score: evalResult.p1Points,
            p2Uid: evalResult.p2Uid,
            p2Score: evalResult.p2Points,
            winnerUid: evalResult.winnerUid,
            matchPercent: evalResult.matchPercent,
            summary: sData.promptText.slice(0, 280),
            createdAt: serverTimestamp(),
          });

          if (p1Snap.exists()) {
            const p1Data = p1Snap.data() as RoomMember;
            const pts = p1Data.totalPoints + evalResult.p1Points;
            tx.update(p1MemberRef, {
              totalPoints: pts,
              wins: p1Data.wins + (evalResult.winnerUid === evalResult.p1Uid ? 1 : 0),
              level: computeLevel(pts),
              updatedAt: serverTimestamp(),
            });
          }

          if (p2Snap && p2Snap.exists()) {
            const p2Data = p2Snap.data() as RoomMember;
            const pts = p2Data.totalPoints + evalResult.p2Points;
            tx.update(p2MemberRef, {
              totalPoints: pts,
              wins: p2Data.wins + (evalResult.winnerUid === evalResult.p2Uid ? 1 : 0),
              level: computeLevel(pts),
              updatedAt: serverTimestamp(),
            });
          }

          return true;
        });

        if (revealedNow) {
          // First game achievement (best effort, idempotent)
          const achRef = doc(db, 'rooms', roomId, 'achievements', 'first_game');
          const achSnap = await getDoc(achRef).catch(() => null);
          if (achSnap && !achSnap.exists()) {
            await setDoc(achRef, {
              id: 'first_game',
              key: 'first_game',
              titleAr: 'أول لعبة معًا',
              titleEn: 'First Game Together',
              unlockedByUid: currentUid,
              rewardPoints: 25,
              createdAt: serverTimestamp(),
            }).catch(() => {});
          }

          onPointsAwarded(evalResult.p1Points + evalResult.p2Points);
          fireHeartConfetti();
          playSoftChime('win');
        }
      } else {
        playSoftChime('send');
        setFeedback(
          isAr
            ? 'تم قفل إجابتك سرًا! لا يستطيع شريكك رؤيتها قبل أن يرسل إجابته.'
            : 'Answer locked securely! Your partner cannot view it until they submit.'
        );
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : isAr ? 'حدث خطأ.' : 'Error');
    } finally {
      setSubmitting(false);
    }
  }

  async function addCustomQuestion(e: FormEvent) {
    e.preventDefault();
    if (!newQText.trim()) return;
    const id = makeId('cq');
    try {
      await setDoc(doc(db, 'rooms', roomId, 'custom_questions', id), {
        id,
        creatorId: currentUid,
        category: newQCategory,
        text: newQText.trim().slice(0, 300),
        options: [],
        createdAt: serverTimestamp(),
      });
      setNewQText('');
      setShowCustomForm(false);
      playSoftChime('send');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `rooms/${roomId}/custom_questions/${id}`);
    }
  }

  // Canvas drawing handlers
  function getCanvasPos(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function startDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!activeSession || activeSession.hostId !== currentUid) return;
    drawingRef.current = true;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasPos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = brushColor;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
  }

  function moveDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function endDraw() {
    drawingRef.current = false;
  }

  function clearCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
  }

  // Consented voice recording
  async function startVoiceRecord() {
    setMicError('');
    if (!voiceConsent) {
      setMicError(isAr ? 'يجب الموافقة على تسجيل الصوت أولًا.' : 'Please confirm recording consent first.');
      return;
    }
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      activeStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          setAudioDataUrl(result.slice(0, 240000));
        };
        reader.readAsDataURL(blob);
        stream?.getTracks().forEach((t) => t.stop());
        if (activeStreamRef.current === stream) activeStreamRef.current = null;
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      window.setTimeout(() => {
        if (recorder.state === 'recording') {
          recorder.stop();
          setRecording(false);
        }
      }, 6000);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (activeStreamRef.current === stream) activeStreamRef.current = null;
      setMicError(
        isAr
          ? 'تم رفض صلاحية الميكروفون أو لا يوجد ميكروفون متاح.'
          : 'Microphone permission was denied or no mic is available.'
      );
    }
  }

  function stopVoiceRecord() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  }

  // Active Game View
  if (activeSession && activeMeta) {
    const isHost = activeSession.hostId === currentUid;
    const isClueGame = ['guess_emoji', 'draw_guess', 'voice_guess'].includes(activeSession.gameType);
    const hasSubmitted = activeSession.submittedUids.includes(currentUid) || Boolean(myAnswerDoc);
    const p1Name = members.find((m) => m.uid === activeSession.revealedP1Uid)?.displayName || (isAr ? 'اللاعب الأول' : 'Player 1');
    const p2Name = members.find((m) => m.uid === activeSession.revealedP2Uid)?.displayName || (isAr ? 'اللاعب الثاني' : 'Player 2');

    return (
      <div className="space-y-6 animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setActiveSessionId(null)}
            className="inline-flex items-center gap-2 text-sm text-[#C7B3DC] hover:text-white min-h-[44px] cursor-pointer"
          >
            <BackIcon className="w-4 h-4" />
            <span>{isAr ? 'العودة لقائمة الألعاب' : 'Back to games'}</span>
          </button>
          <div className="flex items-center gap-2 text-xs text-[#B8A5CC]">
            <Lock className="w-3.5 h-3.5 text-[#F472B6]" />
            <span>
              {activeSession.status === 'revealed'
                ? isAr ? 'تم الكشف المتزامن' : 'Revealed together'
                : isAr
                  ? `${activeSession.submittedUids.length}/2 أرسلوا إجاباتهم`
                  : `${activeSession.submittedUids.length}/2 submitted`}
            </span>
          </div>
        </div>

        <div className="bg-[#180F28] border border-[#352352] rounded-2xl p-6 lg:p-8 space-y-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-white">{isAr ? activeMeta.titleAr : activeMeta.titleEn}</h2>
            <p className="text-xs text-[#B8A5CC]">{isAr ? activeMeta.rulesAr : activeMeta.rulesEn}</p>
          </div>

          {/* Prompt */}
          <div className="p-5 rounded-2xl bg-[#10091C] border border-[#2F1F4A] space-y-2">
            <div className="flex items-center justify-between gap-3">
              <p className="text-lg font-semibold text-white leading-relaxed">{activeSession.promptText}</p>
              {activeSession.gameType === 'quick_challenge' && activeSession.status === 'active' && !hasSubmitted && (
                <div className="inline-flex items-center gap-1.5 text-sm font-mono-code text-[#F472B6] shrink-0">
                  <Clock className="w-4 h-4" />
                  <span>{secondsLeft}s</span>
                </div>
              )}
            </div>
          </div>

          {/* Revealed Results */}
          {activeSession.status === 'revealed' ? (
            <div className="space-y-6">
              <div className="text-center py-4 space-y-2">
                <Trophy className="w-9 h-9 text-[#FDE68A] mx-auto" />
                <div className="text-3xl font-bold text-white tabular-nums">{activeSession.matchPercent}%</div>
                <p className="text-sm text-[#F472B6]">
                  {activeSession.winnerUid === 'tie'
                    ? isAr ? 'تعادل رائع! قلوب متقاربة' : 'Wonderful tie! Hearts aligned'
                    : isAr
                      ? `فائز الجولة: ${members.find((m) => m.uid === activeSession.winnerUid)?.displayName || ''}`
                      : `Round winner: ${members.find((m) => m.uid === activeSession.winnerUid)?.displayName || ''}`}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl bg-[#10091C] border border-[#E11D74]/40 space-y-1.5">
                  <div className="text-xs text-[#F472B6]">{p1Name} · +{activeSession.p1RoundPoints} pts</div>
                  <div className="text-base font-semibold text-white">{activeSession.revealedP1Answer || '—'}</div>
                </div>
                <div className="p-5 rounded-2xl bg-[#10091C] border border-[#C084FC]/40 space-y-1.5">
                  <div className="text-xs text-[#C084FC]">{p2Name} · +{activeSession.p2RoundPoints} pts</div>
                  <div className="text-base font-semibold text-white">{activeSession.revealedP2Answer || '—'}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => startGame(activeSession.gameType)}
                  className="px-6 py-3 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold cursor-pointer"
                >
                  {isAr ? 'جولة جديدة' : 'Play another round'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSessionId(null)}
                  className="px-6 py-3 rounded-xl bg-[#221638] hover:bg-[#2F1F4A] text-white text-sm font-medium cursor-pointer"
                >
                  {isAr ? 'اختيار لعبة أخرى' : 'Choose another game'}
                </button>
              </div>
            </div>
          ) : isClueGame && isHost && !hasSubmitted ? (
            /* Host sets Emoji / Drawing / Voice clue */
            <form onSubmit={saveClueForHost} className="space-y-4">
              <label className="block space-y-1.5">
                <span className="text-xs text-[#D5C3E8]">{isAr ? 'الكلمة أو العبارة السرية (تُخفى عن شريكك)' : 'Secret word or phrase (hidden from partner)'}</span>
                <input
                  type="text"
                  value={answerText}
                  onChange={(e) => setAnswerText(e.target.value)}
                  maxLength={120}
                  placeholder={isAr ? 'مثال: تايتانيك أو أول خروجة' : 'e.g. Titanic or first date'}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#0E0818] border border-[#352352] focus:border-[#E11D74] focus:outline-none text-sm text-white"
                />
              </label>

              {activeSession.gameType === 'guess_emoji' && (
                <label className="block space-y-1.5">
                  <span className="text-xs text-[#D5C3E8]">{isAr ? 'تلميح الإيموجي' : 'Emoji clue'}</span>
                  <input
                    type="text"
                    value={clueInput}
                    onChange={(e) => setClueInput(e.target.value)}
                    maxLength={80}
                    placeholder="🚢❄️💔"
                    className="w-full min-h-[48px] px-4 rounded-xl bg-[#0E0818] border border-[#352352] text-2xl text-center"
                  />
                </label>
              )}

              {activeSession.gameType === 'draw_guess' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {['#F472B6', '#C084FC', '#FFFFFF', '#FDE68A'].map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setBrushColor(col)}
                          aria-label={`Brush ${col}`}
                          className={`w-8 h-8 rounded-full cursor-pointer border-2 ${brushColor === col ? 'border-white scale-110' : 'border-transparent'}`}
                          style={{ backgroundColor: col }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={clearCanvas}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#221638] text-xs text-[#D5C3E8] hover:text-white cursor-pointer"
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      <span>{isAr ? 'مسح' : 'Clear'}</span>
                    </button>
                  </div>
                  <canvas
                    ref={canvasRef}
                    width={600}
                    height={300}
                    onPointerDown={startDraw}
                    onPointerMove={moveDraw}
                    onPointerUp={endDraw}
                    onPointerLeave={endDraw}
                    className="w-full h-[240px] bg-[#0E0818] border border-[#352352] rounded-xl touch-none cursor-crosshair"
                  />
                </div>
              )}

              {activeSession.gameType === 'voice_guess' && (
                <div className="p-4 rounded-xl bg-[#0E0818] border border-[#352352] space-y-3">
                  <label className="flex items-center gap-2.5 text-xs text-[#E9DDF7] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={voiceConsent}
                      onChange={(e) => setVoiceConsent(e.target.checked)}
                      className="w-4 h-4 accent-[#E11D74]"
                    />
                    <span>
                      {isAr
                        ? 'أوافق على تسجيل مقطع صوتي قصير (حتى 6 ثوانٍ) لإرساله لشريكي في هذه الجولة فقط.'
                        : 'I consent to recording a short voice clue (up to 6s) for my partner in this round.'}
                    </span>
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    {!recording ? (
                      <button
                        type="button"
                        onClick={startVoiceRecord}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#E11D74] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Mic className="w-4 h-4" />
                        <span>{isAr ? 'بدء التسجيل' : 'Start Recording'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopVoiceRecord}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#EF4444] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Square className="w-4 h-4" />
                        <span>{isAr ? 'إيقاف' : 'Stop'}</span>
                      </button>
                    )}
                    {audioDataUrl && <audio controls src={audioDataUrl} className="h-9" />}
                  </div>
                  {micError && <p className="text-xs text-[#FDA4AF]">{micError}</p>}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {submitting ? (isAr ? 'جارٍ الإرسال...' : 'Sending...') : isAr ? 'إرسال التلميح لشريكي' : 'Send clue to partner'}
              </button>
            </form>
          ) : hasSubmitted ? (
            /* Waiting for partner */
            <div className="p-8 rounded-2xl bg-[#10091C] border border-[#2F1F4A] text-center space-y-3">
              <Check className="w-8 h-8 text-[#10B981] mx-auto" />
              <h3 className="text-lg font-bold text-white">
                {isAr ? 'تم حفظ إجابتك سرًا!' : 'Your answer is locked securely!'}
              </h3>
              <p className="text-sm text-[#B8A5CC]">
                {isAr
                  ? 'بمجرد أن يرسل شريكك إجابته، ستظهر النتيجة وإجاباتكما في نفس اللحظة.'
                  : 'As soon as your partner submits, both answers and the match score reveal together.'}
              </p>
              {myAnswerDoc?.answer && (
                <p className="text-xs text-[#9C86B8]">
                  {isAr ? `إجابتك المقفولة: ${myAnswerDoc.answer}` : `Your locked answer: ${myAnswerDoc.answer}`}
                </p>
              )}
            </div>
          ) : (
            /* Active answer form */
            <div className="space-y-4">
              {isClueGame && !isHost && (
                <div className="p-4 rounded-xl bg-[#10091C] border border-[#352352] space-y-3">
                  {activeSession.gameType === 'guess_emoji' && (
                    <div className="text-4xl text-center py-3">{activeSession.clueText || '⏳'}</div>
                  )}
                  {activeSession.gameType === 'draw_guess' && activeSession.drawingData && (
                    <img
                      src={activeSession.drawingData}
                      alt={isAr ? 'رسمة شريكك' : 'Partner drawing'}
                      className="w-full max-h-[260px] object-contain rounded-lg bg-[#0E0818]"
                    />
                  )}
                  {activeSession.gameType === 'voice_guess' && activeSession.audioClue && (
                    <audio controls src={activeSession.audioClue} className="w-full" />
                  )}
                  {!activeSession.clueText && !activeSession.drawingData && !activeSession.audioClue && (
                    <p className="text-sm text-[#B8A5CC] text-center">
                      {isAr ? 'بانتظار إرسال شريكك للتلميح...' : 'Waiting for your partner to send the clue...'}
                    </p>
                  )}
                </div>
              )}

              {activeSession.gameType === 'who_is_more' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {members.map((m) => (
                    <button
                      key={m.uid}
                      type="button"
                      disabled={submitting}
                      onClick={() => submitSecretAnswer(m.displayName)}
                      className="min-h-[64px] rounded-xl bg-[#221638] hover:bg-[#E11D74] border border-[#3C285F] hover:border-[#E11D74] text-white font-semibold transition-colors flex items-center justify-center gap-3 cursor-pointer"
                    >
                      <span className="text-xl">{m.avatar.startsWith('http') ? '💜' : m.avatar}</span>
                      <span>{m.displayName}</span>
                    </button>
                  ))}
                </div>
              ) : activeSession.promptOptions.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {activeSession.promptOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={submitting}
                      onClick={() => submitSecretAnswer(opt)}
                      className="min-h-[56px] px-4 rounded-xl bg-[#221638] hover:bg-[#E11D74] border border-[#3C285F] hover:border-[#E11D74] text-sm font-medium text-white transition-colors cursor-pointer text-start"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs text-[#D5C3E8]">
                      {activeSession.gameType === 'know_each_other'
                        ? isAr ? 'إجابتك عن نفسك (سرية)' : 'Your secret answer about yourself'
                        : isAr ? 'إجابتك السرية' : 'Your secret answer'}
                    </span>
                    <input
                      type="text"
                      value={answerText}
                      onChange={(e) => setAnswerText(e.target.value)}
                      maxLength={350}
                      placeholder={isAr ? 'اكتب إجابتك هنا...' : 'Type your answer here...'}
                      className="w-full min-h-[48px] px-4 rounded-xl bg-[#0E0818] border border-[#352352] focus:border-[#E11D74] focus:outline-none text-sm text-white"
                    />
                  </label>
                  {activeSession.gameType === 'know_each_other' && (
                    <label className="block space-y-1.5">
                      <span className="text-xs text-[#D5C3E8]">
                        {isAr ? `توقعك لإجابة ${partner?.displayName || 'شريكك'}` : `Your guess for ${partner?.displayName || 'your partner'}`}
                      </span>
                      <input
                        type="text"
                        value={guessText}
                        onChange={(e) => setGuessText(e.target.value)}
                        maxLength={350}
                        placeholder={isAr ? 'توقع ماذا سيكتب...' : 'Guess what they will answer...'}
                        className="w-full min-h-[48px] px-4 rounded-xl bg-[#0E0818] border border-[#352352] focus:border-[#C084FC] focus:outline-none text-sm text-white"
                      />
                    </label>
                  )}
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitSecretAnswer()}
                    className="w-full min-h-[48px] rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <Send className="w-4 h-4" />
                    <span>{submitting ? (isAr ? 'جارٍ القفل...' : 'Locking...') : isAr ? 'أرسل واقفل إجابتي سرًا' : 'Lock secret answer'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {feedback && (
            <p className="text-xs text-[#F472B6] text-center">{feedback}</p>
          )}
        </div>
      </div>
    );
  }

  // Games Lobby
  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-bold text-white">{isAr ? 'غرفة الألعاب والتحديات' : 'Games & Challenges'}</h2>
          <p className="text-sm text-[#B8A5CC]">
            {me ? `${me.displayName}: ${me.totalPoints} pts` : ''}
            {partner ? ` · ${partner.displayName}: ${partner.totalPoints} pts` : ` · ${isAr ? 'يمكنك فتح جولة وانتظار شريكك' : 'Start a round while waiting for your partner'}`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCustomForm((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#221638] hover:bg-[#2F1F4A] border border-[#3C285F] text-xs font-semibold text-white cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#F472B6]" />
          <span>{isAr ? 'إضافة سؤال مخصص' : 'Add custom question'}</span>
        </button>
      </div>

      {showCustomForm && (
        <form onSubmit={addCustomQuestion} className="bg-[#180F28] border border-[#352352] rounded-2xl p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <label className="md:col-span-6 space-y-1">
            <span className="text-xs text-[#D5C3E8]">{isAr ? 'نص السؤال المخصص' : 'Custom question'}</span>
            <input
              type="text"
              value={newQText}
              onChange={(e) => setNewQText(e.target.value)}
              maxLength={300}
              placeholder={isAr ? 'مثال: إيه أكثر أكلة تحب نطبخها سوا؟' : 'e.g. What meal should we cook together next?'}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
            />
          </label>
          <label className="md:col-span-3 space-y-1">
            <span className="text-xs text-[#D5C3E8]">{isAr ? 'التصنيف' : 'Category'}</span>
            <select
              value={newQCategory}
              onChange={(e) => setNewQCategory(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
            >
              {QUESTION_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{isAr ? c.ar : c.en}</option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="md:col-span-3 min-h-[44px] rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold cursor-pointer"
          >
            {isAr ? 'حفظ السؤال' : 'Save question'}
          </button>
        </form>
      )}

      {/* Interactive Category Filters */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSelectedCategory('all')}
          className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            selectedCategory === 'all' ? 'bg-[#E11D74] text-white' : 'bg-[#180F28] text-[#C7B3DC] hover:text-white border border-[#2F1F4A]'
          }`}
        >
          {isAr ? 'الكل' : 'All'}
        </button>
        {QUESTION_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(cat.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              selectedCategory === cat.id ? 'bg-[#E11D74] text-white' : 'bg-[#180F28] text-[#C7B3DC] hover:text-white border border-[#2F1F4A]'
            }`}
          >
            {isAr ? cat.ar : cat.en}
          </button>
        ))}
      </div>

      {/* Live Open Sessions */}
      {sessions.filter((s) => s.status === 'active').length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-[#F472B6]">{isAr ? 'جولات مفتوحة الآن' : 'Active Rounds Now'}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sessions
              .filter((s) => s.status === 'active')
              .slice(0, 4)
              .map((s) => {
                const meta = GAME_MODES.find((g) => g.id === s.gameType);
                return (
                  <button
                    key={s.sessionId}
                    type="button"
                    onClick={() => setActiveSessionId(s.sessionId)}
                    className="text-start p-4 rounded-xl bg-[#221638] border border-[#E11D74]/50 hover:bg-[#2E1E4A] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">{isAr ? meta?.titleAr : meta?.titleEn}</div>
                      <div className="text-xs text-[#C7B3DC] truncate mt-0.5">{s.promptText}</div>
                    </div>
                    <span className="text-xs text-[#F472B6] whitespace-nowrap shrink-0 tabular-nums">
                      {s.submittedUids.length}/2
                    </span>
                  </button>
                );
              })}
          </div>
        </div>
      )}

      {/* 10 Game Mode Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredModes.map((mode) => (
          <div
            key={mode.id}
            className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-[#E11D74]/60 transition-colors"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs text-[#B8A5CC]">
                <span>{isAr ? QUESTION_CATEGORIES.find((c) => c.id === mode.category)?.ar : QUESTION_CATEGORIES.find((c) => c.id === mode.category)?.en}</span>
                <Heart className="w-3.5 h-3.5" style={{ color: mode.accent }} />
              </div>
              <h3 className="text-base font-bold text-white">{isAr ? mode.titleAr : mode.titleEn}</h3>
              <p className="text-xs text-[#B8A5CC] leading-relaxed">{isAr ? mode.descAr : mode.descEn}</p>
            </div>
            <button
              type="button"
              onClick={() => startGame(mode.id)}
              className="w-full min-h-[42px] rounded-xl bg-[#221638] hover:bg-[#E11D74] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              {isAr ? 'ابدأ الجولة' : 'Start round'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
