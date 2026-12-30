import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  deleteObject,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  Bold,
  ChevronLeft,
  ChevronRight,
  Clock,
  Gift,
  Heart,
  Image as ImageIcon,
  Italic,
  LayoutGrid,
  Lock,
  Mail,
  Music,
  Plus,
  Quote,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type {
  Language,
  OpenWhenContent,
  OpenWhenEnvelope,
  OpenWhenTemplateKey,
  PrivateWorld,
  RoomMember,
  SecretBox,
  SecretBoxLetter,
  SecretBoxMode,
  SecretBoxPhoto,
  SecretBoxSong,
  SecretBoxThemeUnlock,
} from '../types';
import { db, storage, handleFirestoreError, OperationType } from '../lib/firebase';
import { useServerClock } from '../hooks/useServerClock';
import { OPEN_WHEN_TEMPLATES, SECRET_BOX_THEMES } from '../data/content';
import {
  getCountdownParts,
  isUnlockedByServerTime,
  makeId,
  sanitizeImageUrl,
  sanitizeStorageFileName,
  validateUploadFile,
} from '../utils/gameLogic';
import {
  buildBoxCoverProxyUrl,
  buildBoxPhotoProxyUrl,
  buildBoxSongProxyUrl,
  buildOpenWhenPhotoProxyUrl,
  hasExposedStorageToken,
  isProtectedProxyUrl,
  resolveSafeCoverUrl,
} from '../utils/mediaUrl';
import { MEDIA } from '../assets/media';
import { MediaImage } from './MediaImage';
import { ProtectedImage } from './ProtectedMedia';
import { SecretAudioPlayer } from './SecretAudioPlayer';
import { fireHeartConfetti, playSoftChime } from '../utils/celebrate';

export interface SecretBoxPrefill {
  title?: string;
  date?: string;
  description?: string;
}

interface OurSecretPanelProps {
  lang: Language;
  roomId: string;
  currentUid: string;
  currentDisplayName: string;
  members: RoomMember[];
  world: PrivateWorld | null;
  prefill?: SecretBoxPrefill | null;
  onConsumePrefill?: () => void;
}

const HEART_EMOJIS = ['❤️', '💜', '🌹', '✨', '🥰', '💍', '🌙', '💫'];

function renderInlineFormatting(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-bold text-white">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return (
        <em key={i} className="italic text-[#F9D5E5]">
          {tok.slice(1, -1)}
        </em>
      );
    }
    return <span key={i}>{tok}</span>;
  });
}

function renderFormattedLetter(body: string): ReactNode {
  const lines = body.split('\n');
  return (
    <div className="space-y-2 leading-relaxed text-sm text-[#F2E6FA]">
      {lines.map((line, idx) => {
        if (line.trim().startsWith('> ')) {
          return (
            <blockquote
              key={idx}
              className="border-s-2 border-[#E11D74] ps-3 italic text-[#F4B6D3] my-2"
            >
              {renderInlineFormatting(line.trim().slice(2))}
            </blockquote>
          );
        }
        if (!line.trim()) return <div key={idx} className="h-2" />;
        return <p key={idx}>{renderInlineFormatting(line)}</p>;
      })}
    </div>
  );
}

function getStorageErrorMessage(err: unknown, isAr: boolean): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('storage/unauthorized') || msg.includes('storage/unauthenticated')) {
    return isAr
      ? 'تم رفض الرفع في Firebase Storage. يرجى نشر ملف storage.rules من لوحة تحكم Firebase.'
      : 'Upload denied by Firebase Storage. Please deploy storage.rules in Firebase Console.';
  }
  if (msg.includes('storage/retry-limit-exceeded') || msg.includes('storage/canceled')) {
    return isAr ? 'توقف الرفع. تحقق من الاتصال وحاول مجددًا.' : 'Upload interrupted. Please retry.';
  }
  return isAr
    ? `تعذر رفع الملف (${msg.slice(0, 80)}). تأكد من تفعيل Firebase Storage ونشر storage.rules.`
    : `File upload failed (${msg.slice(0, 80)}). Ensure Firebase Storage is enabled and rules deployed.`;
}

function toDatetimeLocal(dateStr?: string): string {
  const target = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? `${dateStr}T20:00`
    : new Date(Date.now() + 86400_000).toISOString().slice(0, 16);
  return target;
}

export function OurSecretPanel({
  lang,
  roomId,
  currentUid,
  currentDisplayName,
  members,
  world,
  prefill,
  onConsumePrefill,
}: OurSecretPanelProps) {
  const isAr = lang === 'ar';
  const partner = members.find((m) => m.uid !== currentUid);
  const sharedPts = (world?.sharedPoints || 0) + members.reduce((a, b) => a + b.totalPoints, 0);

  // Authoritative server clock synchronization (prevents local clock spoofing in UI;
  // Firestore Security Rules independently enforce request.time on reads/writes)
  const { serverNowMs, serverSynced, syncNow: syncServerTime } = useServerClock(1000);

  // Sub-section navigation
  const [section, setSection] = useState<'boxes' | 'open_when'>('boxes');
  const [boxes, setBoxes] = useState<SecretBox[]>([]);
  const [unlockedThemes, setUnlockedThemes] = useState<SecretBoxThemeUnlock[]>([]);
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [bannerMsg, setBannerMsg] = useState('');

  // Create Secret Box form
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newUnlockAt, setNewUnlockAt] = useState(toDatetimeLocal());
  const [newCoverUrl, setNewCoverUrl] = useState('');
  const [newCoverUploading, setNewCoverUploading] = useState(false);
  const [newThemeId, setNewThemeId] = useState('plum_velvet');
  const [newMode, setNewMode] = useState<SecretBoxMode>('mutual');
  const [newAllowBoth, setNewAllowBoth] = useState(true);
  const [creating, setCreating] = useState(false);

  // Selected Box contents
  const [letters, setLetters] = useState<SecretBoxLetter[]>([]);
  const [photos, setPhotos] = useState<SecretBoxPhoto[]>([]);
  const [song, setSong] = useState<SecretBoxSong | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [boxTab, setBoxTab] = useState<'letter' | 'photos' | 'song'>('letter');

  // Letter Editor state (auto-saved draft)
  const [letterTitle, setLetterTitle] = useState('');
  const [letterBody, setLetterBody] = useState('');
  const [letterIsDraft, setLetterIsDraft] = useState(true);
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [loadedLetterKey, setLoadedLetterKey] = useState('');
  const letterAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  // Photo Upload state
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoDate, setPhotoDate] = useState(new Date().toISOString().slice(0, 10));
  const [photoUploadingPct, setPhotoUploadingPct] = useState<number | null>(null);
  const [photoError, setPhotoError] = useState('');
  const [photoViewMode, setPhotoViewMode] = useState<'polaroid' | 'slide'>('polaroid');
  const [slideIdx, setSlideIdx] = useState(0);

  // Song Upload state
  const [songTitleInput, setSongTitleInput] = useState('');
  const [songArtistInput, setSongArtistInput] = useState('');
  const [songCoverInput, setSongCoverInput] = useState('');
  const [songUploadingPct, setSongUploadingPct] = useState<number | null>(null);
  const [songError, setSongError] = useState('');

  // Open When Envelopes state
  const [envelopes, setEnvelopes] = useState<OpenWhenEnvelope[]>([]);
  const [activeTemplate, setActiveTemplate] = useState<OpenWhenTemplateKey | null>(null);
  const [owDraftId, setOwDraftId] = useState('');
  const [owTitle, setOwTitle] = useState('');
  const [owBody, setOwBody] = useState('');
  const [owUnlockAt, setOwUnlockAt] = useState('');
  const [owImageUrl, setOwImageUrl] = useState('');
  const [owStoragePath, setOwStoragePath] = useState('');
  const [owUploading, setOwUploading] = useState(false);
  const [owError, setOwError] = useState('');
  const [openedEnvelopes, setOpenedEnvelopes] = useState<Record<string, OpenWhenContent>>({});

  // Apply calendar prefill when jumping from Couple Calendar
  useEffect(() => {
    if (!prefill) return;
    setSection('boxes');
    setSelectedBoxId(null);
    setShowCreateForm(true);
    if (prefill.title) setNewTitle(prefill.title);
    if (prefill.description) setNewDesc(prefill.description);
    if (prefill.date) setNewUnlockAt(toDatetimeLocal(prefill.date));
    onConsumePrefill?.();
  }, [prefill, onConsumePrefill]);

  // Listen to boxes, unlocked themes, and Open When envelopes
  useEffect(() => {
    const bPath = `rooms/${roomId}/secret_boxes`;
    const u1 = onSnapshot(
      query(collection(db, bPath), orderBy('createdAt', 'desc'), limit(30)),
      (snap) => setBoxes(snap.docs.map((d) => d.data() as SecretBox)),
      (err) => handleFirestoreError(err, OperationType.LIST, bPath)
    );
    const u2 = onSnapshot(
      collection(db, 'rooms', roomId, 'secret_box_themes'),
      (snap) => setUnlockedThemes(snap.docs.map((d) => d.data() as SecretBoxThemeUnlock)),
      () => {}
    );
    const u3 = onSnapshot(
      query(collection(db, 'rooms', roomId, 'open_when'), orderBy('createdAt', 'desc'), limit(30)),
      (snap) => setEnvelopes(snap.docs.map((d) => d.data() as OpenWhenEnvelope)),
      () => {}
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, [roomId]);

  const unlockedThemeSet = useMemo(() => {
    const set = new Set<string>(['plum_velvet', 'rose_gold']);
    unlockedThemes.forEach((t) => set.add(t.themeId));
    return set;
  }, [unlockedThemes]);

  const selectedBox = useMemo(
    () => boxes.find((b) => b.id === selectedBoxId) || null,
    [boxes, selectedBoxId]
  );

  const isSelectedUnlocked = selectedBox
    ? isUnlockedByServerTime(selectedBox.unlockAtMs, serverNowMs)
    : false;

  const canContributeSelected = Boolean(
    selectedBox &&
      !selectedBox.opened &&
      (selectedBox.creatorId === currentUid || selectedBox.allowBothContribute)
  );

  // Notify helper
  async function sendNotification(
    targetUid: string,
    kind: string,
    titleAr: string,
    titleEn: string,
    bodyAr: string,
    bodyEn: string
  ) {
    if (!targetUid) return;
    const nid = makeId('ntf');
    await setDoc(doc(db, 'rooms', roomId, 'notifications', nid), {
      id: nid,
      targetUid,
      kind,
      titleAr: titleAr.slice(0, 120),
      titleEn: titleEn.slice(0, 120),
      bodyAr: bodyAr.slice(0, 300),
      bodyEn: bodyEn.slice(0, 300),
      read: false,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }

  // Load selected box contents cleanly (query author-only BEFORE unlock so Firestore rules accept the query)
  const loadBoxContents = useCallback(
    async (box: SecretBox, unlockedNow: boolean) => {
      const lettersCol = collection(db, 'rooms', roomId, 'secret_boxes', box.id, 'letters');
      const photosCol = collection(db, 'rooms', roomId, 'secret_boxes', box.id, 'photos');
      const songCol = collection(db, 'rooms', roomId, 'secret_boxes', box.id, 'song');

      try {
        const lq = unlockedNow
          ? query(lettersCol, limit(10))
          : query(lettersCol, where('authorId', '==', currentUid), limit(5));
        const lSnap = await getDocs(lq);
        const lRows = lSnap.docs.map((d) => d.data() as SecretBoxLetter);
        setLetters(lRows);

        const myLetter = lRows.find((l) => l.authorId === currentUid);
        const key = `${box.id}:${myLetter ? 'existing' : 'new'}`;
        if (loadedLetterKey !== key) {
          setLetterTitle(myLetter?.title || '');
          setLetterBody(myLetter?.body || '');
          setLetterIsDraft(myLetter ? myLetter.isDraft : true);
          setLoadedLetterKey(key);
        }
      } catch {
        setLetters([]);
      }

      try {
        const pq = unlockedNow
          ? query(photosCol, limit(40))
          : query(photosCol, where('authorId', '==', currentUid), limit(40));
        const pSnap = await getDocs(pq);
        setPhotos(pSnap.docs.map((d) => d.data() as SecretBoxPhoto));
      } catch {
        setPhotos([]);
      }

      try {
        if (unlockedNow) {
          const sSnap = await getDocs(query(songCol, limit(1)));
          setSong(sSnap.docs[0] ? (sSnap.docs[0].data() as SecretBoxSong) : null);
        } else {
          const sSnap = await getDocs(query(songCol, where('authorId', '==', currentUid), limit(1)));
          setSong(sSnap.docs[0] ? (sSnap.docs[0].data() as SecretBoxSong) : null);
        }
      } catch {
        setSong(null);
      }
    },
    [roomId, currentUid, loadedLetterKey]
  );

  useEffect(() => {
    if (!selectedBox) {
      setLetters([]);
      setPhotos([]);
      setSong(null);
      setLoadedLetterKey('');
      return;
    }
    loadBoxContents(selectedBox, isSelectedUnlocked);
  }, [selectedBox?.id, isSelectedUnlocked, loadBoxContents]);

  // Reset editor key when switching boxes
  useEffect(() => {
    setLoadedLetterKey('');
    setSlideIdx(0);
    setPhotoError('');
    setSongError('');
    setBannerMsg('');
    setDraftStatus('idle');
  }, [selectedBoxId]);

  // Auto-save letter draft to Firestore with debounce
  useEffect(() => {
    if (!selectedBox || !canContributeSelected) return;
    if (selectedBox.isSealed && !letterIsDraft) return;
    if (!letterTitle.trim() && !letterBody.trim()) return;
    if (!loadedLetterKey.startsWith(`${selectedBox.id}:`)) return;

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setDraftStatus('saving');
    saveTimerRef.current = window.setTimeout(async () => {
      try {
        const lid = `letter_${currentUid}`;
        const lRef = doc(db, 'rooms', roomId, 'secret_boxes', selectedBox.id, 'letters', lid);
        const existingSnap = await getDoc(lRef);
        if (existingSnap.exists()) {
          await updateDoc(lRef, {
            authorName: currentDisplayName.slice(0, 60),
            title: letterTitle.trim().slice(0, 120),
            body: letterBody.slice(0, 8000),
            isDraft: letterIsDraft,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(lRef, {
            id: lid,
            authorId: currentUid,
            authorName: currentDisplayName.slice(0, 60),
            title: letterTitle.trim().slice(0, 120),
            body: letterBody.slice(0, 8000),
            isDraft: letterIsDraft,
            unlockAtMs: selectedBox.unlockAtMs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setDraftStatus('saved');
      } catch {
        setDraftStatus('error');
      }
    }, 900);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [
    letterTitle,
    letterBody,
    letterIsDraft,
    selectedBox?.id,
    selectedBox?.isSealed,
    canContributeSelected,
    loadedLetterKey,
    roomId,
    currentUid,
    currentDisplayName,
  ]);

  async function saveOrSubmitLetter(submitFinal: boolean) {
    if (!selectedBox || !letterBody.trim()) {
      setBannerMsg(isAr ? 'اكتب رسالتك أولًا قبل الحفظ.' : 'Write your letter before saving.');
      return;
    }
    const lid = `letter_${currentUid}`;
    const lRef = doc(db, 'rooms', roomId, 'secret_boxes', selectedBox.id, 'letters', lid);
    setDraftStatus('saving');
    try {
      const existingSnap = await getDoc(lRef);
      if (existingSnap.exists()) {
        await updateDoc(lRef, {
          authorName: currentDisplayName.slice(0, 60),
          title: (letterTitle.trim() || (isAr ? 'رسالة من القلب' : 'From the heart')).slice(0, 120),
          body: letterBody.slice(0, 8000),
          isDraft: !submitFinal,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(lRef, {
          id: lid,
          authorId: currentUid,
          authorName: currentDisplayName.slice(0, 60),
          title: (letterTitle.trim() || (isAr ? 'رسالة من القلب' : 'From the heart')).slice(0, 120),
          body: letterBody.slice(0, 8000),
          isDraft: !submitFinal,
          unlockAtMs: selectedBox.unlockAtMs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (!selectedBox.contributorUids.includes(currentUid)) {
        await updateDoc(doc(db, 'rooms', roomId, 'secret_boxes', selectedBox.id), {
          contributorUids: [...selectedBox.contributorUids, currentUid].slice(0, 2),
          updatedAt: serverTimestamp(),
        });
      }
      setLetterIsDraft(!submitFinal);
      setDraftStatus('saved');
      playSoftChime('send');
      setBannerMsg(
        submitFinal
          ? isAr
            ? 'تم قفل رسالتك السرية بنجاح! لن يراها شريكك إلا لحظة فتح الصندوق.'
            : 'Your secret letter is locked until the box unlocks!'
          : isAr
            ? 'تم حفظ المسودة.'
            : 'Draft saved.'
      );
      await loadBoxContents(selectedBox, isSelectedUnlocked);
    } catch (err) {
      setDraftStatus('error');
      setBannerMsg(err instanceof Error ? err.message : 'Error');
    }
  }

  function insertFormatting(prefix: string, suffix = '') {
    const el = letterAreaRef.current;
    if (!el) {
      setLetterBody((prev) => prev + prefix + suffix);
      return;
    }
    const start = el.selectionStart ?? letterBody.length;
    const end = el.selectionEnd ?? letterBody.length;
    const selected = letterBody.slice(start, end);
    const next = letterBody.slice(0, start) + prefix + selected + suffix + letterBody.slice(end);
    setLetterBody(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + prefix.length + selected.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function unlockTheme(themeId: string, cost: number) {
    if (sharedPts < cost || unlockedThemeSet.has(themeId)) return;
    try {
      await setDoc(doc(db, 'rooms', roomId, 'secret_box_themes', themeId), {
        themeId,
        unlockedByUid: currentUid,
        cost,
        createdAt: serverTimestamp(),
      });
      if (world && world.sharedPoints >= cost) {
        await updateDoc(doc(db, 'rooms', roomId, 'private_world', 'main'), {
          sharedPoints: Math.max(0, world.sharedPoints - cost),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      setNewThemeId(themeId);
      fireHeartConfetti();
      playSoftChime('win');
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Could not unlock theme.');
    }
  }

  async function uploadFileToStorage(
    file: File,
    storagePath: string,
    onProgress?: (pct: number) => void
  ): Promise<string> {
    const fileRef = storageRef(storage, storagePath);
    const task = uploadBytesResumable(fileRef, file, {
      contentType: file.type || undefined,
      customMetadata: {
        authorId: currentUid,
      },
    });
    return new Promise<string>((resolve, reject) => {
      task.on(
        'state_changed',
        (snap) => {
          if (onProgress && snap.totalBytes > 0) {
            onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
          }
        },
        reject,
        () => {
          // Intentionally never call getDownloadURL() — download tokens bypass Storage time-locks!
          resolve(storagePath);
        }
      );
    });
  }

  async function handleCoverUpload(file: File | undefined) {
    if (!file) return;
    const valid = validateUploadFile(file, 'image');
    if (!valid.ok) {
      setBannerMsg(
        valid.reason === 'size'
          ? isAr ? 'الحد الأقصى لحجم الصورة 10 ميجابايت.' : 'Max image size is 10 MB.'
          : isAr ? 'صيغة الصورة غير مدعومة.' : 'Unsupported image format.'
      );
      return;
    }
    setNewCoverUploading(true);
    try {
      const fileName = `${makeId('cov')}_${sanitizeStorageFileName(file.name)}`;
      const path = `rooms/${roomId}/secret_boxes/covers/photos/${fileName}`;
      await uploadFileToStorage(file, path);
      setNewCoverUrl(buildBoxCoverProxyUrl(roomId, fileName));
      playSoftChime('send');
    } catch (err) {
      setBannerMsg(getStorageErrorMessage(err, isAr));
    } finally {
      setNewCoverUploading(false);
    }
  }

  async function handleCreateBox(e: FormEvent) {
    e.preventDefault();
    setBannerMsg('');
    if (!newTitle.trim() || !newUnlockAt) {
      setBannerMsg(isAr ? 'أدخل عنوان الصندوق وموعد الفتح.' : 'Enter box title and unlock date/time.');
      return;
    }
    const unlockAtMs = new Date(newUnlockAt).getTime();
    if (Number.isNaN(unlockAtMs) || unlockAtMs <= 0) {
      setBannerMsg(isAr ? 'تاريخ ووقت الفتح غير صالح.' : 'Invalid unlock date/time.');
      return;
    }
    setCreating(true);
    try {
      const id = makeId('sbox');
      const safeCover = isProtectedProxyUrl(newCoverUrl)
        ? newCoverUrl.trim()
        : resolveSafeCoverUrl(roomId, newCoverUrl);
      await setDoc(doc(db, 'rooms', roomId, 'secret_boxes', id), {
        id,
        title: newTitle.trim().slice(0, 120),
        description: newDesc.trim().slice(0, 400),
        creatorId: currentUid,
        unlockAtMs,
        coverUrl: safeCover.slice(0, 800),
        themeId: newThemeId,
        mode: newMode,
        allowBothContribute: newMode === 'mutual' ? true : newAllowBoth,
        contributorUids: [currentUid],
        isSealed: false,
        opened: false,
        deleteRequestedByUid: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (partner) {
        await sendNotification(
          partner.uid,
          'secret_box_created',
          'صندوق سري جديد!',
          'New Secret Box!',
          `أنشأ ${currentDisplayName} صندوق "${newTitle.trim()}" في مساحتنا السرية.`,
          `${currentDisplayName} created "${newTitle.trim()}" in Our Secret.`
        );
      }
      setNewTitle('');
      setNewDesc('');
      setNewCoverUrl('');
      setShowCreateForm(false);
      setSelectedBoxId(id);
      playSoftChime('send');
      fireHeartConfetti();
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Error creating box');
    } finally {
      setCreating(false);
    }
  }

  async function handlePhotoUpload(file: File | undefined) {
    if (!file || !selectedBox) return;
    setPhotoError('');
    const valid = validateUploadFile(file, 'image');
    if (!valid.ok) {
      setPhotoError(
        valid.reason === 'size'
          ? isAr ? 'الحد الأقصى لحجم الصورة 10 ميجابايت.' : 'Max image size is 10 MB.'
          : isAr ? 'اختر ملف صورة صالح (JPG, PNG, WebP).' : 'Choose a valid image file.'
      );
      return;
    }
    setPhotoUploadingPct(0);
    try {
      const pid = makeId('ph');
      const path = `rooms/${roomId}/secret_boxes/${selectedBox.id}/photos/${pid}_${sanitizeStorageFileName(file.name)}`;
      await uploadFileToStorage(file, path, setPhotoUploadingPct);
      const proxyUrl = buildBoxPhotoProxyUrl(roomId, selectedBox.id, pid);
      await setDoc(doc(db, 'rooms', roomId, 'secret_boxes', selectedBox.id, 'photos', pid), {
        id: pid,
        authorId: currentUid,
        imageUrl: proxyUrl.slice(0, 1000),
        storagePath: path.slice(0, 400),
        caption: photoCaption.trim().slice(0, 300),
        date: photoDate.slice(0, 20),
        unlockAtMs: selectedBox.unlockAtMs,
        createdAt: serverTimestamp(),
      });
      if (!selectedBox.contributorUids.includes(currentUid)) {
        await updateDoc(doc(db, 'rooms', roomId, 'secret_boxes', selectedBox.id), {
          contributorUids: [...selectedBox.contributorUids, currentUid].slice(0, 2),
          updatedAt: serverTimestamp(),
        });
      }
      setPhotoCaption('');
      playSoftChime('send');
      await loadBoxContents(selectedBox, isSelectedUnlocked);
    } catch (err) {
      setPhotoError(getStorageErrorMessage(err, isAr));
    } finally {
      setPhotoUploadingPct(null);
    }
  }

  async function handleDeletePhoto(photo: SecretBoxPhoto) {
    if (!selectedBox) return;
    try {
      await deleteDoc(doc(db, 'rooms', roomId, 'secret_boxes', selectedBox.id, 'photos', photo.id));
      if (photo.storagePath) {
        await deleteObject(storageRef(storage, photo.storagePath)).catch(() => {});
      }
      await loadBoxContents(selectedBox, isSelectedUnlocked);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleSetBoxCover(imageUrl: string) {
    if (!selectedBox) return;
    if (hasExposedStorageToken(imageUrl)) {
      setPhotoError(isAr ? 'لا يمكن تعيين رابط قديم مكشوف كغلاف.' : 'Cannot set a legacy exposed token URL as cover.');
      return;
    }
    try {
      const safeCover = isProtectedProxyUrl(imageUrl) ? imageUrl : sanitizeImageUrl(imageUrl);
      await updateDoc(doc(db, 'rooms', roomId, 'secret_boxes', selectedBox.id), {
        coverUrl: safeCover.slice(0, 800),
        updatedAt: serverTimestamp(),
      });
      playSoftChime('send');
      setBannerMsg(isAr ? 'تم تعيين الصورة كغلاف للصندوق!' : 'Photo set as box cover!');
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function handleSongUpload(file: File | undefined) {
    if (!file || !selectedBox) return;
    setSongError('');
    const valid = validateUploadFile(file, 'audio');
    if (!valid.ok) {
      setSongError(
        valid.reason === 'size'
          ? isAr ? 'الحد الأقصى لحجم الملف الصوتي 20 ميجابايت.' : 'Max audio file size is 20 MB.'
          : isAr ? 'يدعم صيغ MP3 وM4A وAAC وWAV وOGG.' : 'Supports MP3, M4A, AAC, WAV, OGG.'
      );
      return;
    }
    setSongUploadingPct(0);
    try {
      const path = `rooms/${roomId}/secret_boxes/${selectedBox.id}/audio/${makeId('aud')}_${sanitizeStorageFileName(file.name)}`;
      await uploadFileToStorage(file, path, setSongUploadingPct);
      const trackTitle = songTitleInput.trim() || file.name.replace(/\.[^.]+$/, '');
      const safeCover = sanitizeImageUrl(songCoverInput);
      const proxyAudioUrl = buildBoxSongProxyUrl(roomId, selectedBox.id);
      await setDoc(doc(db, 'rooms', roomId, 'secret_boxes', selectedBox.id, 'song', 'main'), {
        id: 'main',
        authorId: currentUid,
        audioUrl: proxyAudioUrl.slice(0, 1000),
        storagePath: path.slice(0, 400),
        title: trackTitle.slice(0, 120),
        artist: songArtistInput.trim().slice(0, 120),
        coverUrl: safeCover.slice(0, 1000),
        durationSec: 0,
        unlockAtMs: selectedBox.unlockAtMs,
        updatedAt: serverTimestamp(),
      });
      playSoftChime('send');
      await loadBoxContents(selectedBox, isSelectedUnlocked);
    } catch (err) {
      setSongError(getStorageErrorMessage(err, isAr));
    } finally {
      setSongUploadingPct(null);
    }
  }

  async function handleSealBox() {
    if (!selectedBox) return;
    try {
      if (letterBody.trim() && letterIsDraft) {
        await saveOrSubmitLetter(true);
      }
      await updateDoc(doc(db, 'rooms', roomId, 'secret_boxes', selectedBox.id), {
        isSealed: true,
        updatedAt: serverTimestamp(),
      });
      playSoftChime('send');
      setBannerMsg(
        isAr
          ? 'تم ختم الصندوق! أصبحت المحتويات المرسلة محمية من التعديل حتى موعد الفتح.'
          : 'Box sealed! Submitted contents are locked from edits until reveal.'
      );
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Error sealing box');
    }
  }

  async function handleOpenBoxMoment() {
    if (!selectedBox) return;
    setRevealing(true);
    setBannerMsg('');
    try {
      // Refresh authoritative server time first
      await syncServerTime();
      if (!selectedBox.opened) {
        await updateDoc(doc(db, 'rooms', roomId, 'secret_boxes', selectedBox.id), {
          opened: true,
          updatedAt: serverTimestamp(),
        });
        await sendNotification(
          currentUid,
          'secret_box_opened',
          'تم فتح الصندوق السري!',
          'Secret Box Unlocked!',
          `حان موعد فتح "${selectedBox.title}".`,
          `It's time to enjoy "${selectedBox.title}".`
        );
        if (partner) {
          await sendNotification(
            partner.uid,
            'secret_box_opened',
            'تم فتح الصندوق السري!',
            'Secret Box Unlocked!',
            `حان موعد فتح "${selectedBox.title}" معًا الآن!`,
            `"${selectedBox.title}" is now unlocked for both of you!`
          );
        }
      }
      await loadBoxContents(selectedBox, true);
      fireHeartConfetti();
      window.setTimeout(fireHeartConfetti, 450);
      playSoftChime('win');
    } catch {
      setBannerMsg(
        isAr
          ? 'خادم Firebase رفض الفتح لأن الموعد المحدد لم يحن بعد بتوقيت السيرفر.'
          : 'Firebase server rejected opening because the unlock time has not arrived yet.'
      );
    } finally {
      window.setTimeout(() => setRevealing(false), 700);
    }
  }

  async function handleDeleteOrRequestDelete(box: SecretBox) {
    try {
      if ((!box.isSealed || box.opened) && box.creatorId === currentUid) {
        await deleteDoc(doc(db, 'rooms', roomId, 'secret_boxes', box.id));
        if (selectedBoxId === box.id) setSelectedBoxId(null);
        return;
      }
      if (box.deleteRequestedByUid && box.deleteRequestedByUid !== currentUid) {
        await deleteDoc(doc(db, 'rooms', roomId, 'secret_boxes', box.id));
        if (selectedBoxId === box.id) setSelectedBoxId(null);
        return;
      }
      const nextReq = box.deleteRequestedByUid === currentUid ? '' : currentUid;
      await updateDoc(doc(db, 'rooms', roomId, 'secret_boxes', box.id), {
        deleteRequestedByUid: nextReq,
        updatedAt: serverTimestamp(),
      });
      if (nextReq && partner) {
        await sendNotification(
          partner.uid,
          'secret_box_delete_req',
          'طلب حذف صندوق سري',
          'Secret Box Delete Request',
          `طلب ${currentDisplayName} الموافقة على حذف "${box.title}".`,
          `${currentDisplayName} requested deletion of "${box.title}".`
        );
      }
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Action denied');
    }
  }

  // Open When handlers
  async function handleOwPhotoUpload(file: File | undefined) {
    if (!file || !activeTemplate) return;
    setOwError('');
    const valid = validateUploadFile(file, 'image');
    if (!valid.ok) {
      setOwError(isAr ? 'اختر صورة صالحة أقل من 10 ميجابايت.' : 'Choose a valid image under 10 MB.');
      return;
    }
    setOwUploading(true);
    try {
      const draftId = owDraftId || makeId('ow');
      if (!owDraftId) setOwDraftId(draftId);
      const path = `rooms/${roomId}/open_when/${draftId}/photos/${makeId('img')}_${sanitizeStorageFileName(file.name)}`;
      await uploadFileToStorage(file, path);
      setOwImageUrl(buildOpenWhenPhotoProxyUrl(roomId, draftId));
      setOwStoragePath(path);
    } catch (err) {
      setOwError(getStorageErrorMessage(err, isAr));
    } finally {
      setOwUploading(false);
    }
  }

  async function saveOpenWhen(e: FormEvent) {
    e.preventDefault();
    if (!activeTemplate || !owBody.trim()) return;
    setOwError('');
    const tpl = OPEN_WHEN_TEMPLATES.find((t) => t.key === activeTemplate);
    if (!tpl) return;
    const unlockAtMs = owUnlockAt ? new Date(owUnlockAt).getTime() : 0;
    const id = owDraftId || makeId('ow');
    try {
      await setDoc(doc(db, 'rooms', roomId, 'open_when', id), {
        id,
        templateKey: activeTemplate,
        title: (owTitle.trim() || (isAr ? tpl.titleAr : tpl.titleEn)).slice(0, 120),
        authorId: currentUid,
        unlockAtMs: Number.isFinite(unlockAtMs) ? unlockAtMs : 0,
        opened: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const safeOwImg = owStoragePath
        ? buildOpenWhenPhotoProxyUrl(roomId, id)
        : sanitizeImageUrl(owImageUrl);
      await setDoc(doc(db, 'rooms', roomId, 'open_when', id, 'content', 'secret'), {
        authorId: currentUid,
        body: owBody.trim().slice(0, 6000),
        imageUrl: safeOwImg.slice(0, 1000),
        storagePath: owStoragePath.slice(0, 400),
        unlockAtMs: Number.isFinite(unlockAtMs) ? unlockAtMs : 0,
        updatedAt: serverTimestamp(),
      });
      if (partner) {
        await sendNotification(
          partner.uid,
          'open_when_created',
          'رسالة "افتح لما…" جديدة!',
          'New "Open When…" Letter!',
          `كتب لك ${currentDisplayName} رسالة: ${tpl.titleAr}`,
          `${currentDisplayName} sealed: ${tpl.titleEn}`
        );
      }
      setActiveTemplate(null);
      setOwDraftId('');
      setOwTitle('');
      setOwBody('');
      setOwUnlockAt('');
      setOwImageUrl('');
      setOwStoragePath('');
      playSoftChime('send');
      fireHeartConfetti();
    } catch (err) {
      setOwError(err instanceof Error ? err.message : 'Error');
    }
  }

  async function openEnvelope(env: OpenWhenEnvelope) {
    setOwError('');
    try {
      const snap = await getDoc(doc(db, 'rooms', roomId, 'open_when', env.id, 'content', 'secret'));
      if (!snap.exists()) return;
      const content = snap.data() as OpenWhenContent;
      setOpenedEnvelopes((prev) => ({ ...prev, [env.id]: content }));
      if (!env.opened && isUnlockedByServerTime(env.unlockAtMs, serverNowMs)) {
        await updateDoc(doc(db, 'rooms', roomId, 'open_when', env.id), {
          opened: true,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      fireHeartConfetti();
      playSoftChime('win');
    } catch {
      setOwError(
        isAr
          ? 'لا يمكن فتح هذه الرسالة قبل موعدها المحدد بتوقيت الخادم.'
          : 'This envelope cannot be opened before its server-verified unlock time.'
      );
    }
  }

  const activeTheme = SECRET_BOX_THEMES.find((t) => t.id === selectedBox?.themeId) || SECRET_BOX_THEMES[0];
  const pad2 = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Hero Banner */}
      <div className="rounded-2xl overflow-hidden border border-[#4D3475] relative aspect-[21/9] sm:aspect-[21/7]">
        <MediaImage src={MEDIA.ourSecret} alt="Our Secret Keepsake Box" className="w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0E0818] via-[#0E0818]/55 to-transparent" />
        <div className="absolute bottom-4 sm:bottom-6 start-4 sm:start-6 end-4 sm:end-6 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2">
              <Lock className="w-6 h-6 text-[#F472B6]" />
              <span dir="ltr">Our Secret</span>
              <span className="text-[#F472B6]">·</span>
              <span>{isAr ? 'سرّنا' : 'Secret Vault'}</span>
            </h1>
            <p className="text-xs sm:text-sm text-[#DECBE8] max-w-xl">
              {isAr
                ? 'صناديق زمنية، رسائل حب، ألبوم صور، وأغنيتنا الخاصة — مقفلة بتوقيت السيرفر حتى اللحظة المنتظرة.'
                : 'Time-locked keepsake boxes, letters, photos, and your special song — sealed by server time.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSection('boxes');
              setSelectedBoxId(null);
              setShowCreateForm(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-xs font-semibold glow-rose whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isAr ? 'صندوق سري جديد' : 'New Secret Box'}</span>
          </button>
        </div>
      </div>

      {/* Section Switcher + Security Status Line */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 p-1 bg-[#180F28] border border-[#2F1F4A] rounded-xl">
          <button
            type="button"
            onClick={() => setSection('boxes')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
              section === 'boxes' ? 'bg-[#E11D74] text-white' : 'text-[#C7B3DC] hover:text-white'
            }`}
          >
            {isAr ? `الصناديق السرية (${boxes.length})` : `Secret Boxes (${boxes.length})`}
          </button>
          <button
            type="button"
            onClick={() => {
              setSection('open_when');
              setSelectedBoxId(null);
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
              section === 'open_when' ? 'bg-[#E11D74] text-white' : 'text-[#C7B3DC] hover:text-white'
            }`}
          >
            {isAr ? `رسائل افتح لما… (${envelopes.length})` : `Open When… (${envelopes.length})`}
          </button>
        </div>

        <div className="text-[11px] text-[#B8A5CC] flex items-center gap-1.5">
          <ShieldCheck className={`w-3.5 h-3.5 ${serverSynced ? 'text-[#10B981]' : 'text-[#C084FC]'}`} />
          <span>
            {serverSynced
              ? isAr ? 'العد التنازلي متزامن مع توقيت الخادم' : 'Synced to server clock'
              : isAr ? 'محمي بقواعد توقيت Firebase' : 'Protected by Firebase server time'}
          </span>
        </div>
      </div>

      {bannerMsg && (
        <div className="p-3.5 rounded-xl bg-[#221638] border border-[#E11D74]/50 flex items-center justify-between gap-3 text-xs text-[#F9E5F0]">
          <span>{bannerMsg}</span>
          <button type="button" onClick={() => setBannerMsg('')} className="text-[#F472B6] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* CREATE NEW SECRET BOX FORM */}
      {section === 'boxes' && showCreateForm && (
        <form onSubmit={handleCreateBox} className="bg-[#180F28] border border-[#4D3475] rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">{isAr ? 'إنشاء صندوق سري جديد' : 'Create a New Secret Box'}</h2>
            <button type="button" onClick={() => setShowCreateForm(false)} className="text-[#B8A5CC] hover:text-white cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'اسم الصندوق / المفاجأة' : 'Box / Surprise Name'}</span>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                maxLength={120}
                placeholder={isAr ? 'مثال: ذكرى خطوبتنا الأولى' : 'e.g. Our First Anniversary'}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'تاريخ ووقت الفتح' : 'Unlock Date & Time'}</span>
              <input
                type="datetime-local"
                required
                value={newUnlockAt}
                onChange={(e) => setNewUnlockAt(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs text-[#D5C3E8]">{isAr ? 'وصف أو رسالة قصيرة على الغلاف' : 'Short description or teaser'}</span>
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              maxLength={400}
              placeholder={isAr ? 'مفاجأة مستنية وقتها...' : 'A surprise waiting for its moment...'}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
            />
          </label>

          {/* Cover Image URL or Upload */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <label className="md:col-span-8 space-y-1">
              <span className="text-xs text-[#D5C3E8]">{isAr ? 'صورة غلاف (رابط HTTPS اختياري)' : 'Cover Image URL (optional HTTPS)'}</span>
              <input
                type="url"
                value={newCoverUrl}
                onChange={(e) => setNewCoverUrl(e.target.value)}
                placeholder="https://..."
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
              />
            </label>
            <label className="md:col-span-4 min-h-[44px] px-3.5 rounded-xl bg-[#221638] hover:bg-[#311F52] border border-[#4D3475] text-xs font-semibold text-[#F472B6] flex items-center justify-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{newCoverUploading ? (isAr ? 'جارٍ الرفع...' : 'Uploading...') : isAr ? 'رفع صورة غلاف' : 'Upload Cover'}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={newCoverUploading}
                onChange={(e) => handleCoverUpload(e.target.files?.[0])}
              />
            </label>
          </div>

          {/* Box Mode & Partner Contributions */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className="text-xs text-[#D5C3E8] block">{isAr ? 'نوع الرسائل داخل الصندوق' : 'Message Mode'}</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewMode('single')}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                    newMode === 'single'
                      ? 'bg-[#E11D74]/20 border-[#E11D74] text-white'
                      : 'bg-[#0E0818] border-[#352352] text-[#C7B3DC]'
                  }`}
                >
                  {isAr ? 'رسالة واحدة' : 'Single Message'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewMode('mutual');
                    setNewAllowBoth(true);
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                    newMode === 'mutual'
                      ? 'bg-[#E11D74]/20 border-[#E11D74] text-white'
                      : 'bg-[#0E0818] border-[#352352] text-[#C7B3DC]'
                  }`}
                >
                  {isAr ? 'رسائل متبادلة' : 'Mutual Letters'}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-3 p-3.5 rounded-xl bg-[#0E0818] border border-[#352352] cursor-pointer self-end">
              <input
                type="checkbox"
                checked={newMode === 'mutual' ? true : newAllowBoth}
                disabled={newMode === 'mutual'}
                onChange={(e) => setNewAllowBoth(e.target.checked)}
                className="w-4 h-4 accent-[#E11D74]"
              />
              <span className="text-xs text-[#E9DDF7]">
                {isAr ? 'السماح للطرفين بالمساهمة في محتويات الصندوق' : 'Allow both partners to contribute'}
              </span>
            </label>
          </div>

          {/* Box Theme Picker (Point-unlockable) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#D5C3E8]">{isAr ? 'لون وتصميم الصندوق' : 'Box Theme & Design'}</span>
              <span className="text-[#F472B6] tabular-nums">{isAr ? `الرصيد: ${sharedPts} نقطة` : `Shared: ${sharedPts} pts`}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {SECRET_BOX_THEMES.map((th) => {
                const owned = unlockedThemeSet.has(th.id);
                const active = newThemeId === th.id;
                return (
                  <div
                    key={th.id}
                    className={`rounded-xl bg-gradient-to-br ${th.bgClass} border ${
                      active ? 'border-white ring-2 ring-[#E11D74]/60' : th.borderClass
                    } p-3 space-y-2`}
                  >
                    <button
                      type="button"
                      disabled={!owned}
                      onClick={() => setNewThemeId(th.id)}
                      className="w-full text-start cursor-pointer disabled:cursor-default"
                    >
                      <div className="text-xs font-bold text-white">{isAr ? th.nameAr : th.nameEn}</div>
                      <div className="text-[11px] text-[#DECBE8] tabular-nums">
                        {owned ? (isAr ? 'متاح' : 'Unlocked') : `${th.cost} pts`}
                      </div>
                    </button>
                    {!owned && (
                      <button
                        type="button"
                        disabled={sharedPts < th.cost}
                        onClick={() => unlockTheme(th.id, th.cost)}
                        className="w-full py-1.5 rounded-lg bg-[#E11D74] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                      >
                        {isAr ? 'فتح بالنقاط' : 'Unlock'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2.5 rounded-xl bg-[#221638] text-[#D5C3E8] text-xs font-semibold cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-6 py-2.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold glow-rose cursor-pointer disabled:opacity-50"
            >
              {creating ? (isAr ? 'جارٍ الإنشاء...' : 'Creating...') : isAr ? 'إنشاء الصندوق السري' : 'Create Secret Box'}
            </button>
          </div>
        </form>
      )}

      {/* SECRET BOXES LIST */}
      {section === 'boxes' && !selectedBox && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {boxes.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3 rounded-2xl bg-[#180F28] border border-[#2F1F4A] p-10 text-center space-y-3">
              <Gift className="w-10 h-10 text-[#F472B6] mx-auto" />
              <div className="text-base font-bold text-white">
                {isAr ? 'لا توجد صناديق سرية بعد' : 'No secret boxes yet'}
              </div>
              <p className="text-xs text-[#B8A5CC] max-w-md mx-auto">
                {isAr
                  ? 'أنشئ أول صندوق سري لمناسبة قريبة، واكتبوا رسائلكم وأضيفوا صوركم وأغنيتكم لتُفتح معًا في الموعد المحدد.'
                  : 'Create your first secret box for an upcoming date, add letters, photos, and a song to open together.'}
              </p>
            </div>
          ) : (
            boxes.map((box) => {
              const th = SECRET_BOX_THEMES.find((t) => t.id === box.themeId) || SECRET_BOX_THEMES[0];
              const cd = getCountdownParts(box.unlockAtMs, serverNowMs);
              return (
                <button
                  key={box.id}
                  type="button"
                  onClick={() => setSelectedBoxId(box.id)}
                  style={{ boxShadow: th.glowStyle }}
                  className={`text-start rounded-2xl overflow-hidden bg-gradient-to-br ${th.bgClass} border ${th.borderClass} flex flex-col cursor-pointer transition-transform hover:-translate-y-0.5`}
                >
                  <div className="aspect-[16/9] relative overflow-hidden bg-[#120920]">
                    <ProtectedImage
                      src={resolveSafeCoverUrl(roomId, box.coverUrl) || MEDIA.ourSecret}
                      alt={box.title}
                      className={`w-full h-full object-cover ${cd.unlocked ? '' : 'opacity-80'}`}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0E0818] via-transparent to-transparent" />
                    <div className="absolute top-3 end-3 w-9 h-9 rounded-full bg-[#0E0818]/80 backdrop-blur flex items-center justify-center border border-[#4D3475]">
                      {cd.unlocked ? (
                        <Unlock className="w-4 h-4 text-[#10B981]" />
                      ) : (
                        <Lock className="w-4 h-4 text-[#F472B6]" />
                      )}
                    </div>
                  </div>
                  <div className="p-4 space-y-2.5 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="text-base font-bold text-white truncate">{box.title}</h3>
                      {box.description && <p className="text-xs text-[#DECBE8] line-clamp-2 mt-0.5">{box.description}</p>}
                    </div>
                    <div className="space-y-1.5 pt-1 border-t border-white/10">
                      {cd.unlocked ? (
                        <div className="text-xs font-semibold text-[#34D399] flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{box.opened ? (isAr ? 'مفتوح · شاهد الذكرى' : 'Opened · Revisit') : isAr ? 'حان الموعد · اضغط للفتح!' : 'Ready · Tap to unlock!'}</span>
                        </div>
                      ) : (
                        <div className="font-mono-code text-xs text-[#F9B7D4] tabular-nums" dir="ltr">
                          {cd.days}d : {pad2(cd.hours)}h : {pad2(cd.minutes)}m : {pad2(cd.seconds)}s
                        </div>
                      )}
                      <div className="text-[11px] text-[#C7B3DC] flex items-center justify-between gap-2">
                        <span>{box.mode === 'mutual' ? (isAr ? 'رسائل متبادلة' : 'Mutual') : (isAr ? 'رسالة واحدة' : 'Single')}</span>
                        <span className="font-mono-code">{new Date(box.unlockAtMs).toLocaleDateString()}</span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}

      {/* SELECTED SECRET BOX DETAIL */}
      {section === 'boxes' && selectedBox && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setSelectedBoxId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D5C3E8] hover:text-white cursor-pointer"
            >
              {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              <span>{isAr ? 'العودة لكل الصناديق' : 'Back to all boxes'}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {canContributeSelected && !selectedBox.isSealed && (
                <button
                  type="button"
                  onClick={handleSealBox}
                  className="px-3.5 py-2 rounded-xl bg-[#221638] hover:bg-[#3A2261] border border-[#C084FC]/50 text-xs font-semibold text-[#E9DDF7] cursor-pointer whitespace-nowrap"
                >
                  {isAr ? 'ختم الصندوق ومنع التعديل' : 'Seal & Lock Edits'}
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDeleteOrRequestDelete(selectedBox)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#221638] hover:bg-[#4C1D35] border border-[#352352] text-xs text-[#F9B7D4] cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {!selectedBox.isSealed || selectedBox.opened
                    ? selectedBox.creatorId === currentUid
                      ? isAr ? 'حذف الصندوق' : 'Delete Box'
                      : isAr ? 'طلب الحذف' : 'Request Delete'
                    : selectedBox.deleteRequestedByUid === currentUid
                      ? isAr ? 'إلغاء طلب الحذف' : 'Cancel Request'
                      : selectedBox.deleteRequestedByUid
                        ? isAr ? 'الموافقة على الحذف' : 'Confirm Delete'
                        : isAr ? 'طلب حذف' : 'Request Delete'}
                </span>
              </button>
            </div>
          </div>

          {/* Box Visual Header + Countdown */}
          <div
            style={{ boxShadow: activeTheme.glowStyle }}
            className={`rounded-2xl overflow-hidden bg-gradient-to-br ${activeTheme.bgClass} border ${activeTheme.borderClass} p-6 sm:p-8 space-y-6`}
          >
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              <div className="md:col-span-5 relative rounded-2xl overflow-hidden border border-white/15 aspect-[4/3]">
                <ProtectedImage
                  src={resolveSafeCoverUrl(roomId, selectedBox.coverUrl) || MEDIA.ourSecret}
                  alt={selectedBox.title}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-[#0E0818]/35 flex items-center justify-center">
                  <div
                    className={`w-16 h-16 rounded-full bg-[#0E0818]/80 border-2 border-[#F472B6] flex items-center justify-center transition-transform duration-700 ${
                      revealing ? 'scale-125 rotate-12' : ''
                    }`}
                  >
                    {isSelectedUnlocked ? (
                      <Gift className="w-8 h-8 text-[#F472B6]" />
                    ) : (
                      <Lock className="w-7 h-7 text-[#F472B6]" />
                    )}
                  </div>
                </div>
              </div>

              <div className="md:col-span-7 space-y-4">
                <div className="space-y-1">
                  <h2 className="text-2xl sm:text-3xl font-bold text-white">{selectedBox.title}</h2>
                  {selectedBox.description && <p className="text-sm text-[#DECBE8]">{selectedBox.description}</p>}
                  <div className="text-xs text-[#C7B3DC] pt-1">
                    {isAr ? 'تاريخ الفتح:' : 'Unlocks:'}{' '}
                    <span className="font-mono-code text-white">
                      {new Date(selectedBox.unlockAtMs).toLocaleString()}
                    </span>
                    {' · '}
                    {selectedBox.mode === 'mutual' ? (isAr ? 'رسائل متبادلة' : 'Mutual letters') : (isAr ? 'رسالة واحدة' : 'Single letter')}
                    {selectedBox.isSealed ? ` · ${isAr ? 'مختوم' : 'Sealed'}` : ''}
                  </div>
                </div>

                {/* Live Countdown or Reveal Trigger */}
                {(() => {
                  const cd = getCountdownParts(selectedBox.unlockAtMs, serverNowMs);
                  if (cd.unlocked) {
                    return (
                      <div className="space-y-3">
                        <div className="text-sm font-semibold text-[#34D399] flex items-center gap-2">
                          <Sparkles className="w-4 h-4" />
                          <span>
                            {selectedBox.opened
                              ? isAr ? 'انفتح الصندوق — استمتعا بهذه الذكرى معًا!' : 'Unlocked — enjoy this memory together!'
                              : isAr ? 'وصل العداد للصفر! الصندوق جاهز للفتح الآن.' : 'Countdown reached zero! Ready to reveal.'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleOpenBoxMoment}
                          disabled={revealing}
                          className="px-6 py-3.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-bold glow-rose inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Gift className="w-5 h-5" />
                          <span>{selectedBox.opened ? (isAr ? 'إعادة عرض المفاجأة' : 'Replay Reveal') : (isAr ? 'افتح الصندوق السري الآن!' : 'Open Secret Box Now!')}</span>
                        </button>
                      </div>
                    );
                  }
                  return (
                    <div className="grid grid-cols-4 gap-2.5 max-w-md" dir="ltr">
                      {[
                        { v: cd.days, l: isAr ? 'يوم' : 'Days' },
                        { v: pad2(cd.hours), l: isAr ? 'ساعة' : 'Hours' },
                        { v: pad2(cd.minutes), l: isAr ? 'دقيقة' : 'Mins' },
                        { v: pad2(cd.seconds), l: isAr ? 'ثانية' : 'Secs' },
                      ].map(({ v, l }) => (
                        <div key={l} className="rounded-xl bg-[#0E0818]/75 border border-white/15 p-3 text-center">
                          <div className="text-2xl sm:text-3xl font-bold font-mono-code text-white tabular-nums">{v}</div>
                          <div className="text-[11px] text-[#F472B6] mt-0.5">{l}</div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>

          {/* OPENED / REVEAL TIMELINE */}
          {isSelectedUnlocked && selectedBox.opened && (
            <div className="space-y-6">
              <div className="text-xs text-[#B8A5CC] flex items-center gap-2">
                <Clock className="w-3.5 h-3.5 text-[#C084FC]" />
                <span>
                  {isAr ? 'فُتح في:' : 'Unlocked at:'} {new Date(selectedBox.unlockAtMs).toLocaleString()}
                  {' · '}
                  {isAr ? `عدد الرسائل: ${letters.filter((l) => !l.isDraft).length}` : `Letters: ${letters.filter((l) => !l.isDraft).length}`}
                </span>
              </div>

              {song && (
                <SecretAudioPlayer
                  lang={lang}
                  audioUrl={buildBoxSongProxyUrl(roomId, selectedBox.id)}
                  title={song.title}
                  artist={song.artist}
                  coverUrl={resolveSafeCoverUrl(roomId, song.coverUrl || selectedBox.coverUrl)}
                  durationHintSec={song.durationSec}
                />
              )}

              {/* Simultaneous Mutual Letters */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {letters.filter((l) => !l.isDraft).length === 0 ? (
                  <div className="md:col-span-2 p-6 rounded-2xl bg-[#180F28] border border-[#2F1F4A] text-sm text-[#B8A5CC] text-center">
                    {isAr ? 'لا توجد رسائل مختومة داخل هذا الصندوق.' : 'No sealed letters inside this box.'}
                  </div>
                ) : (
                  letters
                    .filter((l) => !l.isDraft)
                    .map((l) => (
                      <article key={l.id} className="rounded-2xl bg-[#180F28] border border-[#4D3475] p-6 space-y-3">
                        <div className="flex items-center justify-between gap-2 text-xs text-[#F472B6]">
                          <span className="font-semibold flex items-center gap-1.5">
                            <Heart className="w-3.5 h-3.5 fill-current" />
                            <span>{l.authorName || (isAr ? 'رسالة حب' : 'Love Letter')}</span>
                          </span>
                        </div>
                        <h3 className="text-lg font-bold text-white">{l.title || (isAr ? 'من قلبي ليك' : 'From my heart')}</h3>
                        {renderFormattedLetter(l.body)}
                      </article>
                    ))
                )}
              </div>

              {/* Photo Gallery: Polaroid or Slideshow */}
              {photos.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold text-white">{isAr ? 'ألبوم صورنا' : 'Our Photo Album'}</h3>
                    <button
                      type="button"
                      onClick={() => setPhotoViewMode((m) => (m === 'polaroid' ? 'slide' : 'polaroid'))}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#180F28] border border-[#352352] text-xs text-[#E9DDF7] cursor-pointer"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>{photoViewMode === 'polaroid' ? (isAr ? 'عرض كشرائح' : 'Slideshow') : (isAr ? 'بطاقات Polaroid' : 'Polaroid Grid')}</span>
                    </button>
                  </div>

                  {photoViewMode === 'polaroid' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                      {photos.map((ph, idx) => (
                        <figure
                          key={ph.id}
                          className={`bg-[#FDF6F9] text-[#24132F] p-3 pb-5 rounded-md shadow-xl transition-transform hover:rotate-0 ${
                            idx % 2 === 0 ? '-rotate-1' : 'rotate-1'
                          }`}
                        >
                          <div className="aspect-[4/3] overflow-hidden bg-[#E9DCEB]">
                            <ProtectedImage
                              src={buildBoxPhotoProxyUrl(roomId, selectedBox.id, ph.id)}
                              alt={ph.caption || 'Memory'}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <figcaption className="pt-3 px-1 space-y-0.5 text-center">
                            {ph.caption && <div className="text-sm font-semibold">{ph.caption}</div>}
                            {ph.date && <div className="text-[11px] font-mono-code text-[#6B507A]">{ph.date}</div>}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-[#180F28] border border-[#352352] p-4 space-y-3">
                      <div className="aspect-[16/9] max-h-[420px] rounded-xl overflow-hidden bg-[#0E0818] mx-auto">
                        <ProtectedImage
                          src={buildBoxPhotoProxyUrl(roomId, selectedBox.id, photos[slideIdx % photos.length].id)}
                          alt={photos[slideIdx % photos.length].caption || 'Slide'}
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => setSlideIdx((i) => (i - 1 + photos.length) % photos.length)}
                          className="px-3 py-2 rounded-lg bg-[#221638] text-white text-xs cursor-pointer"
                        >
                          {isAr ? 'السابق' : 'Prev'}
                        </button>
                        <div className="text-center text-xs text-[#DECBE8]">
                          <div>{photos[slideIdx % photos.length].caption}</div>
                          <div className="font-mono-code text-[#B8A5CC]">{(slideIdx % photos.length) + 1} / {photos.length}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSlideIdx((i) => (i + 1) % photos.length)}
                          className="px-3 py-2 rounded-lg bg-[#221638] text-white text-xs cursor-pointer"
                        >
                          {isAr ? 'التالي' : 'Next'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* CONTRIBUTOR STUDIO (Locked box drafting & media upload) */}
          {!selectedBox.opened && canContributeSelected && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1 p-1 bg-[#180F28] border border-[#2F1F4A] rounded-xl w-fit">
                {(
                  [
                    { id: 'letter', ar: 'رسالة الحب', en: 'Love Letter', Icon: Mail },
                    { id: 'photos', ar: 'ألبوم صورنا', en: 'Photo Album', Icon: ImageIcon },
                    { id: 'song', ar: 'أغنيتنا الخاصة', en: 'Our Song', Icon: Music },
                  ] as const
                ).map(({ id, ar, en, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setBoxTab(id)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                      boxTab === id ? 'bg-[#E11D74] text-white' : 'text-[#C7B3DC] hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{isAr ? ar : en}</span>
                  </button>
                ))}
              </div>

              {boxTab === 'letter' && (
                <div className="bg-[#180F28] border border-[#352352] rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-[#F472B6] font-semibold">
                      {isAr ? 'رسالتك السرية (لا تظهر لشريكك قبل موعد الفتح)' : 'Your Secret Letter (hidden until unlock)'}
                    </span>
                    <span className="text-[#B8A5CC]">
                      {draftStatus === 'saving'
                        ? isAr ? 'جارٍ الحفظ التلقائي...' : 'Auto-saving...'
                        : draftStatus === 'saved'
                          ? isAr ? 'تم الحفظ تلقائيًا' : 'Draft saved'
                          : draftStatus === 'error'
                            ? isAr ? 'تعذر الحفظ' : 'Save failed'
                            : ''}
                    </span>
                  </div>

                  <input
                    type="text"
                    value={letterTitle}
                    disabled={selectedBox.isSealed && !letterIsDraft}
                    onChange={(e) => setLetterTitle(e.target.value)}
                    maxLength={120}
                    placeholder={isAr ? 'عنوان الرسالة...' : 'Letter title...'}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white disabled:opacity-60"
                  />

                  {/* Formatting & Emoji Toolbar */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={selectedBox.isSealed && !letterIsDraft}
                      onClick={() => insertFormatting('**', '**')}
                      title={isAr ? 'عريض' : 'Bold'}
                      className="p-2 rounded-lg bg-[#221638] hover:bg-[#362259] text-white cursor-pointer disabled:opacity-40"
                    >
                      <Bold className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={selectedBox.isSealed && !letterIsDraft}
                      onClick={() => insertFormatting('*', '*')}
                      title={isAr ? 'مائل' : 'Italic'}
                      className="p-2 rounded-lg bg-[#221638] hover:bg-[#362259] text-white cursor-pointer disabled:opacity-40"
                    >
                      <Italic className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={selectedBox.isSealed && !letterIsDraft}
                      onClick={() => insertFormatting('\n> ', '')}
                      title={isAr ? 'اقتباس' : 'Quote'}
                      className="p-2 rounded-lg bg-[#221638] hover:bg-[#362259] text-white cursor-pointer disabled:opacity-40"
                    >
                      <Quote className="w-3.5 h-3.5" />
                    </button>
                    <span className="mx-1 text-[#4D3475]">|</span>
                    {HEART_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        disabled={selectedBox.isSealed && !letterIsDraft}
                        onClick={() => insertFormatting(em)}
                        className="w-8 h-8 rounded-lg bg-[#221638] hover:bg-[#362259] text-sm cursor-pointer disabled:opacity-40"
                      >
                        {em}
                      </button>
                    ))}
                  </div>

                  <textarea
                    ref={letterAreaRef}
                    value={letterBody}
                    disabled={selectedBox.isSealed && !letterIsDraft}
                    onChange={(e) => setLetterBody(e.target.value)}
                    rows={7}
                    maxLength={8000}
                    placeholder={
                      isAr
                        ? 'اكتب مشاعرك، وعودك، أحلامكم، أو كل ما في قلبك هنا...'
                        : 'Write your feelings, promises, dreams, and heartfelt words here...'
                    }
                    className="w-full p-4 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white leading-relaxed resize-y disabled:opacity-60"
                  />

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={selectedBox.isSealed && !letterIsDraft}
                      onClick={() => saveOrSubmitLetter(false)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#221638] hover:bg-[#362259] text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isAr ? 'حفظ مسودة' : 'Save Draft'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedBox.isSealed && !letterIsDraft}
                      onClick={() => saveOrSubmitLetter(true)}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>{isAr ? 'قفل الرسالة داخل الصندوق' : 'Lock Letter in Box'}</span>
                    </button>
                    {!letterIsDraft && (
                      <span className="text-xs text-[#34D399]">
                        {isAr ? 'تم إرسال رسالتك وقفلها بنجاح' : 'Letter locked and ready'}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {boxTab === 'photos' && (
                <div className="bg-[#180F28] border border-[#352352] rounded-2xl p-5 sm:p-6 space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <label className="md:col-span-5 space-y-1">
                      <span className="text-xs text-[#D5C3E8]">{isAr ? 'تعليق على الصورة' : 'Photo caption'}</span>
                      <input
                        type="text"
                        value={photoCaption}
                        onChange={(e) => setPhotoCaption(e.target.value)}
                        maxLength={300}
                        placeholder={isAr ? 'أول مرة نتصور هنا...' : 'Our favorite afternoon...'}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
                      />
                    </label>
                    <label className="md:col-span-3 space-y-1">
                      <span className="text-xs text-[#D5C3E8]">{isAr ? 'تاريخ الصورة' : 'Photo date'}</span>
                      <input
                        type="date"
                        value={photoDate}
                        onChange={(e) => setPhotoDate(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
                      />
                    </label>
                    <label className="md:col-span-4 min-h-[44px] px-4 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer">
                      <Upload className="w-4 h-4" />
                      <span>
                        {photoUploadingPct !== null
                          ? `${photoUploadingPct}%`
                          : isAr ? 'رفع صورة من الهاتف' : 'Upload Photo'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={selectedBox.isSealed || selectedBox.opened || photoUploadingPct !== null}
                        onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  {photoError && <p className="text-xs text-[#FB7185]">{photoError}</p>}

                  {photos.length === 0 ? (
                    <p className="text-xs text-[#B8A5CC]">
                      {isAr ? 'ارفع صورًا من جهازك لتظهر في ألبوم Polaroid عند فتح الصندوق (تُحفظ في Firebase Storage).' : 'Upload photos from your phone to appear in the Polaroid gallery on unlock.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {photos.map((ph) => (
                        <div key={ph.id} className="bg-[#FDF6F9] text-[#24132F] p-2.5 pb-3 rounded-md space-y-2">
                          <div className="aspect-[4/3] overflow-hidden bg-[#E9DCEB]">
                            <ProtectedImage
                              src={buildBoxPhotoProxyUrl(roomId, selectedBox.id, ph.id)}
                              alt={ph.caption || 'Memory'}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="px-1 space-y-1">
                            {ph.caption && <div className="text-xs font-semibold truncate">{ph.caption}</div>}
                            <div className="flex items-center justify-between text-[11px] text-[#6B507A]">
                              <span className="font-mono-code">{ph.date}</span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleSetBoxCover(buildBoxPhotoProxyUrl(roomId, selectedBox.id, ph.id))}
                                  className="text-[#BE185D] font-semibold cursor-pointer"
                                >
                                  {isAr ? 'تعيين غلاف' : 'Set cover'}
                                </button>
                                {!selectedBox.isSealed && !selectedBox.opened && ph.authorId === currentUid && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePhoto(ph)}
                                    className="text-[#6B507A] hover:text-[#DC2626] cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {boxTab === 'song' && (
                <div className="bg-[#180F28] border border-[#352352] rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="text-xs text-[#DECBE8] space-y-1">
                    <p className="font-semibold text-[#F472B6]">
                      {isAr ? 'أغنيتنا الخاصة (ملف صوتي تملكون حق استخدامه)' : 'Our Special Song (user-owned audio file)'}
                    </p>
                    <p className="text-[#B8A5CC]">
                      {isAr
                        ? 'يدعم MP3 وM4A بحد أقصى 20 ميجابايت. يُخزَّن في Firebase Storage وليس داخل Firestore، ولن يعمل تلقائيًا.'
                        : 'Supports MP3 & M4A up to 20 MB. Stored in Firebase Storage (never Firestore). No autoplay.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <input
                      type="text"
                      value={songTitleInput}
                      onChange={(e) => setSongTitleInput(e.target.value)}
                      maxLength={120}
                      placeholder={isAr ? 'اسم الأغنية' : 'Song title'}
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
                    />
                    <input
                      type="text"
                      value={songArtistInput}
                      onChange={(e) => setSongArtistInput(e.target.value)}
                      maxLength={120}
                      placeholder={isAr ? 'اسم المغني / صاحب المقطع' : 'Artist name'}
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
                    />
                    <input
                      type="url"
                      value={songCoverInput}
                      onChange={(e) => setSongCoverInput(e.target.value)}
                      placeholder={isAr ? 'رابط غلاف الأغنية (اختياري)' : 'Cover URL (optional)'}
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
                    />
                  </div>

                  <label className="min-h-[44px] px-5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>
                      {songUploadingPct !== null
                        ? `${songUploadingPct}%`
                        : isAr ? 'اختيار ورفع ملف MP3 / M4A' : 'Choose & Upload MP3 / M4A'}
                    </span>
                    <input
                      type="file"
                      accept=".mp3,.m4a,.aac,.wav,.ogg,audio/mpeg,audio/mp4,audio/aac,audio/x-m4a"
                      className="sr-only"
                      disabled={selectedBox.isSealed || selectedBox.opened || songUploadingPct !== null}
                      onChange={(e) => handleSongUpload(e.target.files?.[0])}
                    />
                  </label>
                  {songError && <p className="text-xs text-[#FB7185]">{songError}</p>}

                  {song && (
                    <SecretAudioPlayer
                      lang={lang}
                      audioUrl={buildBoxSongProxyUrl(roomId, selectedBox.id)}
                      title={song.title}
                      artist={song.artist}
                      coverUrl={resolveSafeCoverUrl(roomId, song.coverUrl || selectedBox.coverUrl)}
                      durationHintSec={song.durationSec}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* OPEN WHEN… ("افتح لما…") SECTION */}
      {section === 'open_when' && (
        <div className="space-y-6">
          {owError && <p className="text-xs text-[#FB7185] p-3 rounded-xl bg-[#221638] border border-[#FB7185]/40">{owError}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {OPEN_WHEN_TEMPLATES.map((tpl) => {
              const matching = envelopes.filter((e) => e.templateKey === tpl.key);
              return (
                <div
                  key={tpl.key}
                  className="rounded-2xl bg-[#180F28] border border-[#352352] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Mail className="w-5 h-5" style={{ color: tpl.accentHex }} />
                      <span className="text-[11px] font-mono-code text-[#B8A5CC] tabular-nums">{matching.length}</span>
                    </div>
                    <h3 className="text-base font-bold text-white">{isAr ? tpl.titleAr : tpl.titleEn}</h3>
                    <p className="text-xs text-[#B8A5CC]">{isAr ? tpl.promptAr : tpl.promptEn}</p>
                  </div>

                  <div className="space-y-2">
                    {matching.map((env) => {
                      const unlocked = isUnlockedByServerTime(env.unlockAtMs, serverNowMs);
                      const revealed = openedEnvelopes[env.id];
                      return (
                        <div key={env.id} className="rounded-xl bg-[#0E0818] border border-[#2F1F4A] p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-white truncate">{env.title}</span>
                            {unlocked ? (
                              <Unlock className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                            ) : (
                              <Lock className="w-3.5 h-3.5 text-[#F472B6] shrink-0" />
                            )}
                          </div>
                          {revealed ? (
                            <div className="space-y-2">
                              {revealed.imageUrl && (
                                <ProtectedImage
                                  src={
                                    revealed.storagePath || hasExposedStorageToken(revealed.imageUrl)
                                      ? buildOpenWhenPhotoProxyUrl(roomId, env.id)
                                      : revealed.imageUrl
                                  }
                                  alt={env.title}
                                  className="w-full rounded-lg aspect-[4/3] object-cover"
                                />
                              )}
                              {renderFormattedLetter(revealed.body)}
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEnvelope(env)}
                              disabled={!unlocked && env.authorId !== currentUid}
                              className="w-full py-2 rounded-lg bg-[#221638] hover:bg-[#E11D74] text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
                            >
                              {unlocked
                                ? isAr ? 'افتح الظرف الآن' : 'Open Envelope'
                                : env.authorId === currentUid
                                  ? isAr ? 'معاينة رسالتي' : 'Preview Mine'
                                  : `${new Date(env.unlockAtMs).toLocaleDateString()}`}
                            </button>
                          )}
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTemplate(tpl.key);
                        setOwDraftId(makeId('ow'));
                        setOwTitle(isAr ? tpl.titleAr : tpl.titleEn);
                        setOwBody('');
                        setOwUnlockAt('');
                        setOwImageUrl('');
                        setOwStoragePath('');
                      }}
                      className="w-full min-h-[40px] rounded-xl bg-[#221638] hover:bg-[#352158] border border-[#4D3475] text-xs font-semibold text-[#F472B6] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isAr ? 'اكتب رسالة لهذا الموقف' : 'Write for this moment'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {activeTemplate && (
            <form onSubmit={saveOpenWhen} className="bg-[#180F28] border border-[#4D3475] rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">{owTitle}</h3>
                <button type="button" onClick={() => { setActiveTemplate(null); setOwDraftId(''); }} className="text-[#B8A5CC] hover:text-white cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="text-xs text-[#D5C3E8]">{isAr ? 'عنوان الظرف' : 'Envelope Title'}</span>
                  <input
                    type="text"
                    required
                    value={owTitle}
                    onChange={(e) => setOwTitle(e.target.value)}
                    maxLength={120}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-[#D5C3E8]">{isAr ? 'موعد الفتح (اختياري — اتركه فارغًا ليبقى متاحًا)' : 'Unlock Date/Time (optional)'}</span>
                  <input
                    type="datetime-local"
                    value={owUnlockAt}
                    onChange={(e) => setOwUnlockAt(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
                  />
                </label>
              </div>
              <textarea
                required
                value={owBody}
                onChange={(e) => setOwBody(e.target.value)}
                rows={5}
                maxLength={6000}
                placeholder={isAr ? 'اكتب رسالتك هنا...' : 'Write your message here...'}
                className="w-full p-3.5 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white resize-y"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="px-4 py-2.5 rounded-xl bg-[#221638] border border-[#4D3475] text-xs font-semibold text-[#DECBE8] inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>{owUploading ? (isAr ? 'جارٍ رفع الصورة...' : 'Uploading...') : owImageUrl ? (isAr ? 'تم إرفاق صورة' : 'Photo attached') : (isAr ? 'إرفاق صورة (اختياري)' : 'Attach photo (optional)')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={owUploading}
                    onChange={(e) => handleOwPhotoUpload(e.target.files?.[0])}
                  />
                </label>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold cursor-pointer"
                >
                  {isAr ? 'حفظ وإغلاق الظرف' : 'Seal Envelope'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
