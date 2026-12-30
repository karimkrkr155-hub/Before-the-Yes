import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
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
  CheckCheck,
  Heart,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Reply,
  Send,
  Trash2,
} from 'lucide-react';
import type { ChatMessage, Language, RoomMember, VoiceCall } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { apiFetch } from '../lib/apiClient';
import { CHAT_STICKERS } from '../data/content';
import { makeId, sanitizeImageUrl } from '../utils/gameLogic';
import { playSoftChime } from '../utils/celebrate';

interface ChatVoicePanelProps {
  lang: Language;
  roomId: string;
  currentUid: string;
  members: RoomMember[];
  compact?: boolean;
}

export function ChatVoicePanel({ lang, roomId, currentUid, members, compact = false }: ChatVoicePanelProps) {
  const isAr = lang === 'ar';
  const me = members.find((m) => m.uid === currentUid);
  const partner = members.find((m) => m.uid !== currentUid);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [showImageInput, setShowImageInput] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  // WebRTC Voice Call state
  const [activeCall, setActiveCall] = useState<VoiceCall | null>(null);
  const [muted, setMuted] = useState(false);
  const [callError, setCallError] = useState('');
  const [turnActive, setTurnActive] = useState<boolean | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  // Release peer connection, microphone tracks, and timers on unmount
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      pcRef.current?.close();
      pcRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    };
  }, []);

  // Subscribe to chat messages
  useEffect(() => {
    const path = `rooms/${roomId}/chat_messages`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ChatMessage);
        setMessages(list);
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [roomId]);

  // Mark partner's latest messages read
  useEffect(() => {
    messages.forEach((m) => {
      if (m.senderId !== currentUid && !m.readByUids.includes(currentUid)) {
        updateDoc(doc(db, 'rooms', roomId, 'chat_messages', m.id), {
          readByUids: Array.from(new Set([...m.readByUids, currentUid])).slice(0, 2),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    });
  }, [messages.length, currentUid, roomId]);

  // Listen to active/ringing voice calls
  useEffect(() => {
    const path = `rooms/${roomId}/voice_calls`;
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(3));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const found = snap.docs
          .map((d) => d.data() as VoiceCall)
          .find((c) => c.status === 'ringing' || c.status === 'active');
        setActiveCall(found || null);
      },
      () => {}
    );
    return unsub;
  }, [roomId]);

  // Apply remote answer when caller receives it
  useEffect(() => {
    if (!activeCall || !pcRef.current) return;
    if (activeCall.callerId === currentUid && activeCall.answerSdp && !pcRef.current.remoteDescription) {
      try {
        const desc = JSON.parse(activeCall.answerSdp) as RTCSessionDescriptionInit;
        pcRef.current.setRemoteDescription(desc).catch(() => {
          setCallError(isAr ? 'تعذر إتمام ربط المكالمة الصوتية.' : 'Failed to establish voice connection.');
        });
      } catch {
        setCallError(isAr ? 'بيانات الاتصال الصوتي غير صالحة.' : 'Malformed voice call answer.');
      }
    }
  }, [activeCall?.answerSdp, activeCall?.callerId, currentUid, isAr]);

  // Listen to ICE candidates
  useEffect(() => {
    if (!activeCall) return;
    const path = `rooms/${roomId}/call_signals`;
    const q = query(collection(db, path), where('callId', '==', activeCall.id), limit(40));
    const unsub = onSnapshot(
      q,
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added' || !pcRef.current) return;
          const sig = change.doc.data() as { senderId: string; candidateJson: string };
          if (sig.senderId === currentUid) return;
          try {
            const candidate = JSON.parse(sig.candidateJson) as RTCIceCandidateInit;
            pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } catch {
            // ignore malformed candidate
          }
        });
      },
      () => {}
    );
    return unsub;
  }, [activeCall?.id, roomId, currentUid]);

  function setTyping(val: boolean) {
    if (!me) return;
    updateDoc(doc(db, 'rooms', roomId, 'members', currentUid), {
      typing: val,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  function handleInputChange(val: string) {
    setText(val);
    setTyping(true);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => setTyping(false), 1800);
  }

  async function sendMessage(e?: FormEvent, sticker = '') {
    e?.preventDefault();
    const cleanText = text.trim();
    const cleanImg = sanitizeImageUrl(imageUrl);
    if (!cleanText && !sticker && !cleanImg) return;

    const id = makeId('msg');
    await setDoc(doc(db, 'rooms', roomId, 'chat_messages', id), {
      id,
      senderId: currentUid,
      senderName: (me?.displayName || '').slice(0, 60),
      senderAvatar: (me?.avatar || '🌹').slice(0, 500),
      text: cleanText.slice(0, 1500),
      imageUrl: cleanImg.slice(0, 600),
      sticker: sticker.slice(0, 40),
      replyToId: replyTo?.id || '',
      replyToText: (replyTo?.text || replyTo?.sticker || '').slice(0, 200),
      reaction: '',
      readByUids: [currentUid],
      deletedForUids: [],
      deletedForAll: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    setText('');
    setImageUrl('');
    setShowImageInput(false);
    setReplyTo(null);
    setTyping(false);
    playSoftChime('send');
  }

  async function reactHeart(msg: ChatMessage) {
    await updateDoc(doc(db, 'rooms', roomId, 'chat_messages', msg.id), {
      reaction: msg.reaction === '❤️' ? '' : '❤️',
      updatedAt: serverTimestamp(),
    });
  }

  async function deleteForMe(msg: ChatMessage) {
    await updateDoc(doc(db, 'rooms', roomId, 'chat_messages', msg.id), {
      deletedForUids: Array.from(new Set([...msg.deletedForUids, currentUid])).slice(0, 2),
      updatedAt: serverTimestamp(),
    });
  }

  async function deleteForAll(msg: ChatMessage) {
    if (msg.senderId !== currentUid) return;
    await updateDoc(doc(db, 'rooms', roomId, 'chat_messages', msg.id), {
      deletedForAll: true,
      text: '',
      imageUrl: '',
      sticker: '',
      updatedAt: serverTimestamp(),
    });
  }

  async function createPeerConnection(callId: string, role: 'caller' | 'callee') {
    let iceServers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
    try {
      const res = await apiFetch('/api/turn-credentials', {
        method: 'POST',
        body: JSON.stringify({ roomId }),
      });
      if (res.ok) {
        const data = await res.json();
        iceServers = data.iceServers || iceServers;
        setTurnActive(Boolean(data.turnActive));
      } else {
        setTurnActive(false);
      }
    } catch {
      setTurnActive(false);
    }

    const pc = new RTCPeerConnection({ iceServers });
    pc.onicecandidate = (ev) => {
      if (!ev.candidate) return;
      const sigId = makeId('sig');
      setDoc(doc(db, 'rooms', roomId, 'call_signals', sigId), {
        id: sigId,
        callId,
        senderId: currentUid,
        role,
        candidateJson: JSON.stringify(ev.candidate.toJSON()).slice(0, 4000),
        createdAt: serverTimestamp(),
      }).catch(() => {});
    };
    pc.ontrack = (ev) => {
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = ev.streams[0];
        remoteAudioRef.current.play().catch(() => {});
      }
    };
    pc.oniceconnectionstatechange = () => {
      const st = pc.iceConnectionState;
      if (st === 'failed' || st === 'disconnected') {
        if (typeof pc.restartIce === 'function') {
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        }
        if (st === 'failed' && role === 'caller') {
          pc.createOffer({ iceRestart: true })
            .then((offer) =>
              pc.setLocalDescription(offer).then(() =>
                updateDoc(doc(db, 'rooms', roomId, 'voice_calls', callId), {
                  offerSdp: JSON.stringify(offer).slice(0, 40000),
                  updatedAt: serverTimestamp(),
                })
              )
            )
            .catch(() => {});
        }
        setCallError(
          isAr
            ? 'انقطع الاتصال الصوتي مؤقتًا، نحاول إعادة الربط...'
            : 'Voice connection interrupted, attempting to reconnect...'
        );
      } else if (st === 'connected' || st === 'completed') {
        setCallError('');
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setCallError('');
      } else if (pc.connectionState === 'failed') {
        setCallError(
          isAr
            ? 'تعذر استمرار المكالمة الصوتية. تأكد من الاتصال أو إعداد خادم TURN.'
            : 'Voice call lost connection. Check your network or TURN configuration.'
        );
      }
    };
    pcRef.current = pc;
    return pc;
  }

  async function startVoiceCall() {
    setCallError('');
    if (!partner) {
      setCallError(isAr ? 'يجب انضمام شريكك إلى الغرفة أولًا لبدء مكالمة.' : 'Your partner must join the room before calling.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      const callId = makeId('call');
      const pc = await createPeerConnection(callId, 'caller');
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      await setDoc(doc(db, 'rooms', roomId, 'voice_calls', callId), {
        id: callId,
        callerId: currentUid,
        callerName: (me?.displayName || '').slice(0, 60),
        callerAvatar: (me?.avatar || '🌹').slice(0, 500),
        calleeId: partner.uid,
        status: 'ringing',
        offerSdp: JSON.stringify(offer).slice(0, 40000),
        answerSdp: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      pcRef.current?.close();
      pcRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setCallError(
        isAr
          ? 'تم رفض صلاحية الميكروفون أو لا يوجد جهاز صوت متاح.'
          : 'Microphone permission denied or no audio device found.'
      );
    }
  }

  async function acceptIncomingCall() {
    if (!activeCall) return;
    setCallError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      const pc = await createPeerConnection(activeCall.id, 'callee');
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const offerDesc = JSON.parse(activeCall.offerSdp) as RTCSessionDescriptionInit;
      await pc.setRemoteDescription(offerDesc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await updateDoc(doc(db, 'rooms', roomId, 'voice_calls', activeCall.id), {
        status: 'active',
        answerSdp: JSON.stringify(answer).slice(0, 40000),
        updatedAt: serverTimestamp(),
      });
    } catch {
      pcRef.current?.close();
      pcRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setCallError(isAr ? 'تعذر تشغيل الميكروفون للرد على المكالمة.' : 'Could not access microphone to accept call.');
    }
  }

  async function endOrRejectCall(nextStatus: 'ended' | 'rejected' = 'ended') {
    if (activeCall) {
      await updateDoc(doc(db, 'rooms', roomId, 'voice_calls', activeCall.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setMuted(false);
  }

  function toggleMute() {
    const tracks = localStreamRef.current?.getAudioTracks() || [];
    tracks.forEach((t) => (t.enabled = muted));
    setMuted((v) => !v);
  }

  const visibleMessages = messages.filter((m) => !m.deletedForUids.includes(currentUid));

  return (
    <div className="space-y-4 animate-fade-in">
      <audio ref={remoteAudioRef} autoPlay className="hidden" />

      {/* Voice Call Bar */}
      <div className="bg-[#180F28] border border-[#352352] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-10 h-10 rounded-xl bg-[#221638] flex items-center justify-center ${activeCall?.status === 'active' ? 'animate-speaking ring-2 ring-[#E11D74]' : ''}`}>
            <Phone className="w-4 h-4 text-[#F472B6]" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">
              {activeCall
                ? activeCall.status === 'ringing'
                  ? activeCall.callerId === currentUid
                    ? isAr ? `جارٍ الاتصال بـ ${partner?.displayName || ''}...` : `Calling ${partner?.displayName || ''}...`
                    : isAr ? `مكالمة واردة من ${activeCall.callerName}` : `Incoming call from ${activeCall.callerName}`
                  : isAr ? 'مكالمة صوتية نشطة (بدون تسجيل)' : 'Active voice call (not recorded)'
                : isAr ? 'الشات الصوتي المباشر (WebRTC)' : 'Live Voice Call (WebRTC)'}
            </div>
            <div className="text-[11px] text-[#B8A5CC]">
              {partner?.online ? (isAr ? 'شريكك متصل الآن' : 'Partner online') : (isAr ? 'بانتظار اتصال شريكك' : 'Partner offline')}
              {turnActive === false ? (isAr ? ' · STUN فقط (قد يحتاج TURN على بيانات الموبايل)' : ' · STUN only (TURN recommended for mobile data)') : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!activeCall ? (
            <button
              type="button"
              onClick={startVoiceCall}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-xs font-semibold cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{isAr ? 'اتصال صوتي' : 'Voice Call'}</span>
            </button>
          ) : activeCall.status === 'ringing' && activeCall.calleeId === currentUid ? (
            <>
              <button
                type="button"
                onClick={acceptIncomingCall}
                className="px-4 py-2.5 rounded-xl bg-[#10B981] text-white text-xs font-semibold cursor-pointer"
              >
                {isAr ? 'قبول' : 'Accept'}
              </button>
              <button
                type="button"
                onClick={() => endOrRejectCall('rejected')}
                className="px-4 py-2.5 rounded-xl bg-[#EF4444] text-white text-xs font-semibold cursor-pointer"
              >
                {isAr ? 'رفض' : 'Decline'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                className="p-2.5 rounded-xl bg-[#221638] text-white cursor-pointer"
              >
                {muted ? <MicOff className="w-4 h-4 text-[#FDA4AF]" /> : <Mic className="w-4 h-4 text-[#10B981]" />}
              </button>
              <button
                type="button"
                onClick={() => endOrRejectCall('ended')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#EF4444] text-white text-xs font-semibold cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>{isAr ? 'إنهاء' : 'End'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {callError && (
        <div role="alert" className="p-3 rounded-xl bg-[#3D1227] border border-[#E11D74]/50 text-xs text-[#FBCFE8]">
          {callError}
        </div>
      )}

      {/* Messages Area */}
      <div
        className={`bg-[#180F28] border border-[#352352] rounded-2xl p-4 overflow-y-auto space-y-3 ${
          compact ? 'h-[300px]' : 'h-[420px]'
        }`}
      >
        {visibleMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-sm text-[#B8A5CC] gap-2">
            <Heart className="w-7 h-7 text-[#E11D74]/60" />
            <span>{isAr ? 'ابدآ محادثتكما الخاصة الآن!' : 'Start your private chat now!'}</span>
          </div>
        ) : (
          visibleMessages.map((m) => {
            const mine = m.senderId === currentUid;
            const seenByPartner = Boolean(partner && m.readByUids.includes(partner.uid));
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-2.5 space-y-1 ${
                    mine
                      ? 'bg-[#E11D74] text-white'
                      : 'bg-[#221638] border border-[#352352] text-[#F7F1FC]'
                  }`}
                >
                  {m.replyToText && (
                    <div className="text-[11px] opacity-80 pb-1 mb-1 border-b border-white/15 truncate">
                      {m.replyToText}
                    </div>
                  )}
                  {m.deletedForAll ? (
                    <p className="text-xs italic opacity-70">{isAr ? 'تم حذف الرسالة' : 'Message deleted'}</p>
                  ) : (
                    <>
                      {m.sticker && <div className="text-3xl">{m.sticker}</div>}
                      {m.imageUrl && (
                        <img
                          src={m.imageUrl}
                          alt="Shared chat attachment"
                          referrerPolicy="no-referrer"
                          className="rounded-xl max-h-48 object-cover mb-1"
                        />
                      )}
                      {m.text && <p className="text-sm leading-relaxed break-words">{m.text}</p>}
                    </>
                  )}
                  <div className="flex items-center justify-between gap-3 text-[10px] opacity-80 pt-1">
                    <div className="flex items-center gap-1.5">
                      {m.reaction && <span>{m.reaction}</span>}
                      {mine && seenByPartner && <CheckCheck className="w-3 h-3" />}
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => reactHeart(m)} aria-label="Heart" className="hover:opacity-100 cursor-pointer">
                        <Heart className="w-3 h-3" />
                      </button>
                      <button type="button" onClick={() => setReplyTo(m)} aria-label="Reply" className="hover:opacity-100 cursor-pointer">
                        <Reply className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => (mine ? deleteForAll(m) : deleteForMe(m))}
                        aria-label="Delete"
                        className="hover:opacity-100 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
        {partner?.typing && (
          <div className="text-xs text-[#C084FC]">
            {isAr ? `${partner.displayName} يكتب الآن...` : `${partner.displayName} is typing...`}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Stickers */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {CHAT_STICKERS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => sendMessage(undefined, s)}
            className="w-10 h-10 shrink-0 rounded-xl bg-[#180F28] hover:bg-[#221638] border border-[#2F1F4A] text-lg cursor-pointer"
          >
            {s}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setShowImageInput((v) => !v)}
          className="px-3 h-10 shrink-0 rounded-xl bg-[#180F28] border border-[#2F1F4A] text-xs text-[#C7B3DC] hover:text-white cursor-pointer whitespace-nowrap"
        >
          {isAr ? '+ صورة' : '+ Image'}
        </button>
      </div>

      {replyTo && (
        <div className="px-3 py-2 rounded-xl bg-[#221638] text-xs text-[#D5C3E8] flex items-center justify-between">
          <span className="truncate">{isAr ? 'رد على:' : 'Replying to:'} {replyTo.text || replyTo.sticker}</span>
          <button type="button" onClick={() => setReplyTo(null)} className="text-[#F472B6] cursor-pointer">×</button>
        </div>
      )}

      {showImageInput && (
        <input
          type="url"
          value={imageUrl}
          onChange={(e) => setImageUrl(e.target.value)}
          placeholder="https://..."
          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#180F28] border border-[#352352] text-xs text-white"
        />
      )}

      <form onSubmit={sendMessage} className="flex gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => handleInputChange(e.target.value)}
          maxLength={1500}
          placeholder={isAr ? 'اكتب رسالة لشريكك...' : 'Write a message...'}
          className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#180F28] border border-[#352352] focus:border-[#E11D74] focus:outline-none text-sm text-white"
        />
        <button
          type="submit"
          aria-label={isAr ? 'إرسال' : 'Send'}
          className="min-h-[46px] px-5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
