export type Language = 'ar' | 'en';

export type GameType =
  | 'know_each_other'
  | 'read_my_mind'
  | 'secret_choice'
  | 'what_if'
  | 'guess_emoji'
  | 'draw_guess'
  | 'memory_challenge'
  | 'who_is_more'
  | 'voice_guess'
  | 'quick_challenge';

export type QuestionCategory =
  | 'romantic'
  | 'funny'
  | 'memories'
  | 'personality'
  | 'bold_respectful'
  | 'future_dreams'
  | 'choices';

export type LoveAiStyle = 'romantic' | 'funny' | 'spontaneous' | 'smart';

export type WorkspaceTab =
  | 'home'
  | 'games'
  | 'surprises'
  | 'our_secret'
  | 'love_ai'
  | 'world'
  | 'memories'
  | 'chat'
  | 'stats'
  | 'profile';

export interface UserProfile {
  uid: string;
  displayName: string;
  avatar: string;
  language: Language;
  currentRoomId: string;
  relationshipStartDate: string;
  privacyShareAiContext: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Room {
  roomId: string;
  code: string;
  name: string;
  creatorId: string;
  partnerId: string;
  memberUids: string[];
  status: 'waiting' | 'active' | 'closed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoomMember {
  uid: string;
  displayName: string;
  avatar: string;
  online: boolean;
  typing: boolean;
  totalPoints: number;
  wins: number;
  level: number;
  role: 'host' | 'partner';
  joinedAt?: unknown;
  updatedAt?: unknown;
}

export interface GameSession {
  sessionId: string;
  gameType: GameType;
  category: string;
  status: 'active' | 'revealed' | 'completed';
  hostId: string;
  roundIndex: number;
  totalRounds: number;
  promptText: string;
  promptOptions: string[];
  clueText: string;
  drawingData: string;
  audioClue: string;
  submittedUids: string[];
  revealedP1Uid: string;
  revealedP1Answer: string;
  revealedP2Uid: string;
  revealedP2Answer: string;
  matchPercent: number;
  p1RoundPoints: number;
  p2RoundPoints: number;
  winnerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateAnswer {
  userId: string;
  answer: string;
  commitment: string;
  targetGuess: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ScoreEntry {
  id: string;
  gameType: string;
  p1Uid: string;
  p1Score: number;
  p2Uid: string;
  p2Score: number;
  winnerUid: string;
  matchPercent: number;
  summary: string;
  createdAt?: unknown;
}

export interface CustomQuestion {
  id: string;
  creatorId: string;
  category: string;
  text: string;
  options: string[];
  createdAt?: unknown;
}

export interface DailySurprise {
  dayKey: string;
  kind: string;
  titleAr: string;
  titleEn: string;
  promptAr: string;
  promptEn: string;
  rewardPoints: number;
  claimedByUids: string[];
  secretNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SurpriseHistory {
  id: string;
  dayKey: string;
  userId: string;
  titleAr: string;
  titleEn: string;
  rewardPoints: number;
  response: string;
  createdAt?: unknown;
}

export interface LoveAiMessage {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  style: LoveAiStyle;
  content: string;
  createdAt?: unknown;
}

export interface PrivateWorld {
  homeUnlockedRooms: string[];
  homeDecorTheme: string;
  homeFurnitureIds: string[];
  islandUnlockedZones: string[];
  sharedPoints: number;
  streakDays: number;
  lastSurpriseDay: string;
  relationshipStartDate: string;
  updatedAt?: unknown;
}

export interface MemoryItem {
  id: string;
  authorId: string;
  title: string;
  date: string;
  description: string;
  imageUrl: string;
  category: string;
  createdAt?: unknown;
}

export interface FutureMessageMeta {
  id: string;
  authorId: string;
  recipientUid: string;
  title: string;
  unlockAtMs: number;
  opened: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CalendarEvent {
  id: string;
  authorId: string;
  title: string;
  date: string;
  kind: 'anniversary' | 'birthday' | 'date' | 'milestone';
  note: string;
  createdAt?: unknown;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  imageUrl: string;
  sticker: string;
  replyToId: string;
  replyToText: string;
  reaction: string;
  readByUids: string[];
  deletedForUids: string[];
  deletedForAll: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VoiceCall {
  id: string;
  callerId: string;
  callerName: string;
  callerAvatar: string;
  calleeId: string;
  status: 'ringing' | 'active' | 'rejected' | 'ended' | 'busy' | 'missed';
  offerSdp: string;
  answerSdp: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Achievement {
  id: string;
  key: string;
  titleAr: string;
  titleEn: string;
  unlockedByUid: string;
  rewardPoints: number;
  createdAt?: unknown;
}

export interface AppNotification {
  id: string;
  targetUid: string;
  kind: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  read: boolean;
  createdAt?: unknown;
}

export type SecretBoxMode = 'single' | 'mutual';

export interface SecretBox {
  id: string;
  title: string;
  description: string;
  creatorId: string;
  unlockAtMs: number;
  coverUrl: string;
  themeId: string;
  mode: SecretBoxMode;
  allowBothContribute: boolean;
  contributorUids: string[];
  isSealed: boolean;
  opened: boolean;
  deleteRequestedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SecretBoxLetter {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
  isDraft: boolean;
  unlockAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SecretBoxPhoto {
  id: string;
  authorId: string;
  imageUrl: string;
  storagePath: string;
  caption: string;
  date: string;
  unlockAtMs: number;
  createdAt?: unknown;
}

export interface SecretBoxSong {
  id: string;
  authorId: string;
  audioUrl: string;
  storagePath: string;
  title: string;
  artist: string;
  coverUrl: string;
  durationSec: number;
  unlockAtMs: number;
  updatedAt?: unknown;
}

export interface SecretBoxThemeUnlock {
  themeId: string;
  unlockedByUid: string;
  cost: number;
  createdAt?: unknown;
}

export type OpenWhenTemplateKey =
  | 'sad'
  | 'miss_me'
  | 'happy'
  | 'encouragement'
  | 'miss_each_other'
  | 'birthday'
  | 'anniversary';

export interface OpenWhenEnvelope {
  id: string;
  templateKey: OpenWhenTemplateKey;
  title: string;
  authorId: string;
  unlockAtMs: number;
  opened: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OpenWhenContent {
  authorId: string;
  body: string;
  imageUrl: string;
  storagePath: string;
  unlockAtMs: number;
  updatedAt?: unknown;
}
