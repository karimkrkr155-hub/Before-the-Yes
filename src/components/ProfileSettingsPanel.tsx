import { useEffect, useState, type FormEvent } from 'react';
import { deleteUser, signOut } from 'firebase/auth';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Globe, LogOut, Shield, Trash2 } from 'lucide-react';
import type { Language, Room, UserProfile } from '../types';
import { auth, db, getFirebaseProjectInfo } from '../lib/firebase';
import { AVATAR_PRESETS } from '../data/content';

interface ProfileSettingsPanelProps {
  lang: Language;
  profile: UserProfile;
  room: Room;
  onToggleLang: () => void;
  onProfileChange: (next: Partial<UserProfile>) => void;
  onLeaveRoom: () => void;
}

export function ProfileSettingsPanel({
  lang,
  profile,
  room,
  onToggleLang,
  onProfileChange,
  onLeaveRoom,
}: ProfileSettingsPanelProps) {
  const isAr = lang === 'ar';
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [privacyShareAiContext, setPrivacyShareAiContext] = useState(profile.privacyShareAiContext);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [health, setHealth] = useState<{ geminiConfigured: boolean; turnConfigured: boolean } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fbInfo = getFirebaseProjectInfo();

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setHealth({ geminiConfigured: Boolean(d.geminiConfigured), turnConfigured: Boolean(d.turnConfigured) }))
      .catch(() => {});
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        displayName: displayName.trim().slice(0, 60) || profile.displayName,
        avatar: avatar.slice(0, 500),
        privacyShareAiContext,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'rooms', room.roomId, 'members', profile.uid), {
        displayName: displayName.trim().slice(0, 60) || profile.displayName,
        avatar: avatar.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
      onProfileChange({
        displayName: displayName.trim() || profile.displayName,
        avatar,
        privacyShareAiContext,
      });
      setMsg(isAr ? 'تم حفظ التعديلات بنجاح.' : 'Profile updated successfully.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Error');
    } finally {
      setSaving(false);
    }
  }

  async function handleCloseRoom() {
    await updateDoc(doc(db, 'rooms', room.roomId), {
      status: 'closed',
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', profile.uid), {
      currentRoomId: '',
      updatedAt: serverTimestamp(),
    });
    onLeaveRoom();
  }

  async function handleDeleteAccount() {
    const user = auth.currentUser;
    if (!user) return;
    const lastSignInMs = user.metadata.lastSignInTime ? Date.parse(user.metadata.lastSignInTime) : 0;
    const isRecent = Number.isFinite(lastSignInMs) && Date.now() - lastSignInMs <= 5 * 60 * 1000;
    if (!isRecent) {
      setMsg(
        isAr
          ? 'لحذف الحساب بأمان يرجى تسجيل الخروج والدخول مرة أخرى ثم إعادة المحاولة.'
          : 'For security, please sign out and sign back in before deleting your account.'
      );
      setConfirmDelete(false);
      return;
    }
    try {
      await deleteDoc(doc(db, 'users', profile.uid));
      await deleteUser(user);
    } catch {
      setMsg(
        isAr
          ? 'لحذف الحساب يرجى تسجيل الخروج والدخول مرة أخرى ثم المحاولة لأسباب أمنية.'
          : 'For security, please sign out and sign back in before deleting your account.'
      );
      setConfirmDelete(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in max-w-3xl">
      <div className="space-y-1">
        <h2 className="text-2xl font-bold text-white">{isAr ? 'الملف الشخصي والإعدادات' : 'Profile & Settings'}</h2>
        <p className="text-sm text-[#B8A5CC]">{isAr ? 'إدارة حسابك والخصوصية وإعدادات الغرفة.' : 'Manage your profile, privacy, and room controls.'}</p>
      </div>

      <form onSubmit={handleSave} className="bg-[#180F28] border border-[#352352] rounded-2xl p-6 space-y-5">
        <label className="block space-y-1.5">
          <span className="text-xs text-[#D5C3E8]">{isAr ? 'الاسم الظاهر' : 'Display name'}</span>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={60}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#0E0818] border border-[#352352] text-sm text-white"
          />
        </label>

        <div className="space-y-2">
          <span className="text-xs text-[#D5C3E8] block">{isAr ? 'الصورة / الرمز الشخصي' : 'Avatar'}</span>
          <div className="flex flex-wrap gap-2">
            {AVATAR_PRESETS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => setAvatar(emoji)}
                className={`w-11 h-11 rounded-xl text-lg flex items-center justify-center border cursor-pointer ${
                  avatar === emoji ? 'bg-[#E11D74]/25 border-[#E11D74]' : 'bg-[#0E0818] border-[#352352]'
                }`}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-start gap-3 p-4 rounded-xl bg-[#0E0818] border border-[#2F1F4A] cursor-pointer">
          <input
            type="checkbox"
            checked={privacyShareAiContext}
            onChange={(e) => setPrivacyShareAiContext(e.target.checked)}
            className="mt-1 w-4 h-4 accent-[#E11D74]"
          />
          <span className="text-xs text-[#D5C3E8] leading-relaxed">
            {isAr
              ? 'السماح لـ Love AI بالاستفادة من سياق الألعاب العام (لا يشارك الإجابات السرية أو المحادثات الخاصة أبدًا).'
              : 'Allow Love AI to reference general game context (never shares secret answers or private chats).'}
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            {saving ? (isAr ? 'جارٍ الحفظ...' : 'Saving...') : isAr ? 'حفظ التغييرات' : 'Save changes'}
          </button>
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#221638] text-xs text-white cursor-pointer"
          >
            <Globe className="w-4 h-4 text-[#C084FC]" />
            <span>{isAr ? 'Switch to English' : 'التحويل إلى العربية'}</span>
          </button>
        </div>

        {msg && <p className="text-xs text-[#F472B6]">{msg}</p>}
      </form>

      {/* Integration & Security Summary */}
      <div className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl p-6 space-y-3 text-xs text-[#C7B3DC]">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Shield className="w-4 h-4 text-[#C084FC]" />
          <span>{isAr ? 'حالة الإعدادات والخصوصية' : 'Privacy & Integration Setup'}</span>
        </div>
        <p>Firebase Project: <span className="font-mono-code text-white">{fbInfo.projectId}</span></p>
        <p>
          Love AI (Gemini): {health ? (health.geminiConfigured ? (isAr ? 'جاهز ومفعل من الخادم' : 'Configured server-side') : (isAr ? 'غير مفعّل بعد على الخادم' : 'Not configured on server yet')) : '—'}
        </p>
        <p>
          Voice TURN Server: {health ? (health.turnConfigured ? (isAr ? 'مفعل' : 'Configured') : (isAr ? 'STUN افتراضي (يُنصح بإضافة خادم TURN لشبكات الموبايل المقيدة)' : 'Default STUN (relay server recommended for strict mobile networks)')) : '—'}
        </p>
      </div>

      {/* Room & Account Actions */}
      <div className="bg-[#180F28] border border-[#2F1F4A] rounded-2xl p-6 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={onLeaveRoom}
          className="px-4 py-2.5 rounded-xl bg-[#221638] hover:bg-[#2F1F4A] text-white text-xs font-semibold cursor-pointer"
        >
          {isAr ? 'مغادرة الغرفة (يمكنك العودة)' : 'Leave room (rejoin anytime)'}
        </button>
        <button
          type="button"
          onClick={handleCloseRoom}
          className="px-4 py-2.5 rounded-xl bg-[#3D1227] hover:bg-[#521834] text-[#FBCFE8] text-xs font-semibold cursor-pointer"
        >
          {isAr ? 'إنهاء وإغلاق الغرفة' : 'Close room'}
        </button>
        <button
          type="button"
          onClick={() => signOut(auth)}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#221638] text-[#D5C3E8] text-xs cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>{isAr ? 'تسجيل الخروج' : 'Sign out'}</span>
        </button>
        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-[#FDA4AF] hover:bg-[#3D1227] text-xs cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isAr ? 'حذف حسابي وبياناتي' : 'Delete account'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleDeleteAccount}
            className="px-4 py-2.5 rounded-xl bg-[#EF4444] text-white text-xs font-semibold cursor-pointer"
          >
            {isAr ? 'تأكيد حذف الحساب نهائيًا' : 'Confirm delete account'}
          </button>
        )}
      </div>
    </div>
  );
}
