import type { GameType, QuestionCategory } from '../types';

export interface GameModeMeta {
  id: GameType;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  rulesAr: string;
  rulesEn: string;
  category: QuestionCategory;
  inputKind: 'guess_and_answer' | 'open_secret' | 'options' | 'emoji_clue' | 'draw' | 'voice' | 'who' | 'timed';
  accent: string;
}

export const QUESTION_CATEGORIES: { id: QuestionCategory; ar: string; en: string }[] = [
  { id: 'romantic', ar: 'رومانسية', en: 'Romantic' },
  { id: 'funny', ar: 'مضحكة', en: 'Funny' },
  { id: 'memories', ar: 'ذكريات', en: 'Memories' },
  { id: 'personality', ar: 'شخصية', en: 'Personality' },
  { id: 'bold_respectful', ar: 'جرأة خفيفة', en: 'Playful Bold' },
  { id: 'future_dreams', ar: 'مستقبل وأحلام', en: 'Future & Dreams' },
  { id: 'choices', ar: 'اختيارات ومواقف', en: 'Choices' },
];

export const GAME_MODES: GameModeMeta[] = [
  {
    id: 'know_each_other',
    titleAr: 'مين يعرف التاني أكتر؟',
    titleEn: 'Who Knows Whom Better?',
    descAr: 'اكتب إجابتك وتوقع إجابة شريكك في نفس الوقت.',
    descEn: 'Write your answer and guess your partner’s answer at the same time.',
    rulesAr: 'لكل لاعب إجابته السرية + توقعه لإجابة الطرف الآخر. لا تُكشف الإجابات إلا بعد إرسال الطرفين.',
    rulesEn: 'Each player submits their own secret answer plus a guess for their partner. Revealed together.',
    category: 'personality',
    inputKind: 'guess_and_answer',
    accent: '#E11D74',
  },
  {
    id: 'read_my_mind',
    titleAr: 'اقرأ دماغي',
    titleEn: 'Read My Mind',
    descAr: 'سؤال واحد، إجابتان سريتان، وتطابق لحظي.',
    descEn: 'One prompt, two secret answers, simultaneous reveal.',
    rulesAr: 'فكرا في نفس الشيء وأرسلا سرًا. كلما تطابقت إجابتكما زادت نقاطكما المشتركة.',
    rulesEn: 'Think alike and submit secretly. Higher match means bigger bonus points.',
    category: 'romantic',
    inputKind: 'open_secret',
    accent: '#C084FC',
  },
  {
    id: 'secret_choice',
    titleAr: 'الاختيار السري',
    titleEn: 'Secret Choice',
    descAr: 'اختيارات متعددة سرية تُكشف في لحظة واحدة.',
    descEn: 'Multiple-choice questions revealed simultaneously.',
    rulesAr: 'اختر إجابتك من الاختيارات المتاحة دون رؤية اختيار الطرف الآخر.',
    rulesEn: 'Pick your hidden option without seeing what your partner chose.',
    category: 'choices',
    inputKind: 'options',
    accent: '#F472B6',
  },
  {
    id: 'what_if',
    titleAr: 'لو حصل كده',
    titleEn: 'What If?',
    descAr: 'مواقف افتراضية مضحكة ورومانسية لفتح نقاش ممتع.',
    titleEnShort: undefined,
    descEn: 'Funny and romantic hypothetical scenarios to spark great talks.',
    rulesAr: 'كل طرف يختار تصرفه في الموقف ثم تقارنان الإجابات معًا.',
    rulesEn: 'Choose how you would react and compare your choices together.',
    category: 'funny',
    inputKind: 'options',
    accent: '#A855F7',
  } as GameModeMeta,
  {
    id: 'guess_emoji',
    titleAr: 'خمن بالإيموجي',
    titleEn: 'Emoji Guess',
    descAr: 'صف فيلمًا أو ذكرى بالإيموجي ودع شريكك يخمن.',
    descEn: 'Describe a movie or memory with emojis for your partner to guess.',
    rulesAr: 'المنشئ يكتب الكلمة السرية وتلميح الإيموجي، والشريك يخمنها.',
    rulesEn: 'Host picks a secret phrase with emoji clues; partner guesses.',
    category: 'memories',
    inputKind: 'emoji_clue',
    accent: '#FB7185',
  },
  {
    id: 'draw_guess',
    titleAr: 'ارسم وأنا أخمن',
    titleEn: 'Draw & Guess',
    descAr: 'ارسم مباشرة على اللوحة وليخمن شريكك الكلمة.',
    descEn: 'Draw live on the canvas while your partner guesses the word.',
    rulesAr: 'الرسام يختار الكلمة ويرسل الرسمة مباشرة، والشريك يحاول التخمين قبل انتهاء الوقت.',
    rulesEn: 'Sketch live and share; your partner races the timer to guess right.',
    category: 'funny',
    inputKind: 'draw',
    accent: '#E879F9',
  },
  {
    id: 'memory_challenge',
    titleAr: 'تحدي الذاكرة',
    titleEn: 'Memory Challenge',
    descAr: 'أسئلة عن تفاصيل ومواقف وتواريخ تجمعكما.',
    descEn: 'Questions about your favorite moments, dates, and inside jokes.',
    rulesAr: 'أجيبا عن تفاصيل ذكرياتكما سرًا واكتشفا من يتذكر أدق التفاصيل.',
    rulesEn: 'Answer secretly and discover who remembers the little details best.',
    category: 'memories',
    inputKind: 'open_secret',
    accent: '#F43F5E',
  },
  {
    id: 'who_is_more',
    titleAr: 'مين الأكثر؟',
    titleEn: 'Who Is More Likely?',
    descAr: 'مين الأكثر رومانسية؟ مين الأكثر نسيانًا؟',
    descEn: 'Who is more romantic? Who forgets things faster?',
    rulesAr: 'اختر شخصًا منكما سرًا وتُكشف الاختيارات في نفس اللحظة.',
    rulesEn: 'Secretly pick one of you two and reveal both votes together.',
    category: 'bold_respectful',
    inputKind: 'who',
    accent: '#D946EF',
  },
  {
    id: 'voice_guess',
    titleAr: 'اسمع صوتي وخمن',
    titleEn: 'Voice Clue Guess',
    descAr: 'سجل تلميحًا صوتيًا قصيرًا بموافقتك ليخمنه شريكك.',
    descEn: 'Record a short consented voice clue for your partner to guess.',
    rulesAr: 'لا يُسجَّل الصوت إلا بعد موافقتك الصريحة. يمكنك إعادة التسجيل قبل الإرسال.',
    rulesEn: 'Audio is never recorded without explicit consent. Review before sending.',
    category: 'romantic',
    inputKind: 'voice',
    accent: '#EC4899',
  },
  {
    id: 'quick_challenge',
    titleAr: 'تحديات سريعة',
    titleEn: 'Rapid Fire',
    descAr: 'أسئلة خاطفة بوقت محدد لرفع الحماس والضحك.',
    descEn: 'Timed rapid-fire prompts for instant energy and laughs.',
    rulesAr: 'معك 25 ثانية فقط لكتابة أول إجابة تخطر ببالك سرًا!',
    rulesEn: 'You have 25 seconds to lock in the first answer that comes to mind!',
    category: 'future_dreams',
    inputKind: 'timed',
    accent: '#F97316',
  },
];

export interface PromptItem {
  gameType: GameType;
  category: QuestionCategory;
  ar: string;
  en: string;
  optionsAr?: string[];
  optionsEn?: string[];
}

export const PROMPT_BANK: PromptItem[] = [
  { gameType: 'know_each_other', category: 'personality', ar: 'ما أكثر شيء يُحسّن مزاجك فورًا بعد يوم متعب؟', en: 'What instantly lifts your mood after a long day?' },
  { gameType: 'know_each_other', category: 'romantic', ar: 'ما أكثر لفتة صغيرة تُشعرك بالحب الحقيقي؟', en: 'What small gesture makes you feel most loved?' },
  { gameType: 'know_each_other', category: 'future_dreams', ar: 'ما أول مدينة تتمنى أن نسافر إليها معًا؟', en: 'Which city would you love for us to visit first?' },
  { gameType: 'read_my_mind', category: 'romantic', ar: 'أفضل مكان لموعد مسائي هادئ؟', en: 'Best spot for a quiet evening date?' },
  { gameType: 'read_my_mind', category: 'funny', ar: 'أول أكلة نتفق عليها فورًا عند الجوع؟', en: 'First meal we immediately agree on when hungry?' },
  { gameType: 'read_my_mind', category: 'memories', ar: 'كلمة أو أغنية تفكرك بينا فورًا؟', en: 'A word or song that instantly reminds you of us?' },
  {
    gameType: 'secret_choice',
    category: 'choices',
    ar: 'الويك إند المثالي لينا هو:',
    en: 'Our ideal weekend together is:',
    optionsAr: ['سهرة بيت وفيلم', 'خروجة عشاء وقهوة', 'سفرة سريعة على البحر', 'مغامرة جديدة نجربها'],
    optionsEn: ['Cozy movie night in', 'Dinner & coffee out', 'Quick beach getaway', 'Try a new adventure'],
  },
  {
    gameType: 'secret_choice',
    category: 'romantic',
    ar: 'لغة الحب الأقرب لقلبك؟',
    en: 'Which love language speaks to you most?',
    optionsAr: ['الكلمات اللطيفة', 'الوقت الجيد معًا', 'الهدايا والمفاجآت', 'الأفعال والمساعدة'],
    optionsEn: ['Words of affirmation', 'Quality time', 'Thoughtful surprises', 'Acts of care'],
  },
  {
    gameType: 'what_if',
    category: 'funny',
    ar: 'لو كسبنا تذكرتين سفر مفتوحتين غدًا الصبح، ماذا سنفعل؟',
    en: 'If we won two open flight tickets tomorrow morning, what would we do?',
    optionsAr: ['نسافر فورًا بدون تخطيط', 'نأخذ يومين نجهز الشنط', 'نختار مكان شاطئي دافئ', 'نختار مدينة أوروبية باردة'],
    optionsEn: ['Fly out immediately', 'Pack calmly for 2 days', 'Pick a warm beach town', 'Pick a cozy snowy city'],
  },
  {
    gameType: 'what_if',
    category: 'bold_respectful',
    ar: 'لو تعطل الواي فاي يومًا كاملًا ونحن معًا؟',
    en: 'If Wi-Fi went down for a whole day while we were together?',
    optionsAr: ['نطبخ وجبة جديدة معًا', 'نخرج نتمشى ونتصور', 'نلعب ألعاب ورق وتحديات', 'نسهر نحكي عن أحلامنا'],
    optionsEn: ['Cook something new', 'Go walk and take photos', 'Play cards & games', 'Stay up talking dreams'],
  },
  { gameType: 'memory_challenge', category: 'memories', ar: 'ما أكثر تفصيلة تتذكرها من أول لقاء أو أول مكالمة طويلة بيننا؟', en: 'What detail do you remember most from our first meeting or long call?' },
  { gameType: 'memory_challenge', category: 'memories', ar: 'ما أكثر موقف أضحكنا معًا لدرجة الدموع؟', en: 'Which moment made us laugh the hardest together?' },
  { gameType: 'who_is_more', category: 'bold_respectful', ar: 'مين الأكثر رومانسية وتعبيرًا عن مشاعره؟', en: 'Who is more romantic and expressive?' },
  { gameType: 'who_is_more', category: 'funny', ar: 'مين الأكثر نسيانًا للمواعيد أو المفاتيح؟', en: 'Who forgets keys or small errands more often?' },
  { gameType: 'who_is_more', category: 'personality', ar: 'مين أهدأ وقت الخلافات ويبدأ المصالحة؟', en: 'Who stays calmer and starts making up first?' },
  { gameType: 'quick_challenge', category: 'future_dreams', ar: 'أكتب أول 3 كلمات تصف حياتنا بعد 5 سنوات!', en: 'Type the first 3 words describing our life in 5 years!' },
  { gameType: 'quick_challenge', category: 'romantic', ar: 'لون يصف علاقتنا في كلمة واحدة؟', en: 'One color that describes us?' },
  { gameType: 'guess_emoji', category: 'memories', ar: 'خمن الفيلم أو الموقف من الإيموجي!', en: 'Guess the movie or moment from the emojis!' },
  { gameType: 'draw_guess', category: 'funny', ar: 'ارسم الكلمة السرية ليخمنها شريكك!', en: 'Draw the secret word for your partner to guess!' },
  { gameType: 'voice_guess', category: 'romantic', ar: 'استمع إلى المقطع الصوتي وخمن الكلمة أو الإحساس!', en: 'Listen to the voice clue and guess the word!' },
];

export const DAILY_SURPRISES_BANK = [
  {
    kind: 'love_note',
    titleAr: 'رسالة حب غير متوقعة',
    titleEn: 'Unexpected Love Note',
    promptAr: 'اكتب لشريكك سببًا واحدًا جعلك تبتسم بسببه هذا الأسبوع.',
    promptEn: 'Write one reason your partner made you smile this week.',
    rewardPoints: 30,
  },
  {
    kind: 'challenge',
    titleAr: 'تحدي الـ 60 ثانية اللطيف',
    titleEn: '60-Second Sweet Challenge',
    promptAr: 'أرسل لشريكك الآن 3 أشياء تحبها في شخصيته دون تكرار.',
    promptEn: 'Send your partner 3 distinct things you adore about them right now.',
    rewardPoints: 40,
  },
  {
    kind: 'memory',
    titleAr: 'صندوق الذاكرة السري',
    titleEn: 'Secret Memory Vault',
    promptAr: 'ما هي أكثر صورة أو لحظة تتمنى أن تعيد عيشها معًا اليوم؟',
    promptEn: 'Which photo or moment do you wish you could relive together today?',
    rewardPoints: 35,
  },
  {
    kind: 'gift',
    titleAr: 'هدية افتراضية: كوب قهوة صباحي',
    titleEn: 'Virtual Gift: Morning Coffee',
    promptAr: 'أهديت شريكك كوب قهوة افتراضي! اكتب له دعوة لموعد القهوة القادم.',
    promptEn: 'You gifted a virtual coffee! Write an invite for your next real coffee date.',
    rewardPoints: 30,
  },
  {
    kind: 'dream',
    titleAr: 'سؤال الأحلام المشتركة',
    titleEn: 'Shared Dream Prompt',
    promptAr: 'لو أضفنا عادة جديدة واحدة لحياتنا هذا الشهر، ما ستكون؟',
    promptEn: 'If we added one new habit together this month, what would it be?',
    rewardPoints: 35,
  },
];

export const HOME_ROOMS = [
  { id: 'living', ar: 'غرفة المعيشة الدافئة', en: 'Cozy Living Room', cost: 0 },
  { id: 'balcony', ar: 'شرفة الغروب', en: 'Sunset Balcony', cost: 80 },
  { id: 'cinema', ar: 'ركن السينما الخاص', en: 'Private Movie Corner', cost: 160 },
  { id: 'kitchen', ar: 'مطبخ القهوة والحلويات', en: 'Coffee & Dessert Bar', cost: 240 },
];

export const HOME_FURNITURE = [
  { id: 'velvet_sofa', ar: 'أريكة مخملية بنفسجية', en: 'Plum Velvet Sofa', cost: 0 },
  { id: 'brass_lamp', ar: 'مصباح نحاسي دافئ', en: 'Warm Brass Lamp', cost: 50 },
  { id: 'fairy_lights', ar: 'أضواء رومانسية هادئة', en: 'Soft Fairy Lights', cost: 90 },
  { id: 'olive_tree', ar: 'شجرة زيتون للزينة', en: 'Indoor Olive Tree', cost: 130 },
  { id: 'record_player', ar: 'جهاز أسطوانات موسيقية', en: 'Vinyl Record Player', cost: 180 },
];

export const ISLAND_ZONES = [
  { id: 'beach', ar: 'الشاطئ البنفسجي', en: 'Twilight Beach', cost: 0 },
  { id: 'cafe', ar: 'مقهى البحر الخشبي', en: 'Seaside Wooden Cafe', cost: 100 },
  { id: 'garden', ar: 'حديقة الورد الليلية', en: 'Night Rose Garden', cost: 200 },
  { id: 'observatory', ar: 'مرصد النجوم والأمنيات', en: 'Stargazing Point', cost: 320 },
];

export const AVATAR_PRESETS = ['🌹', '💜', '🌙', '✨', '🦋', '🎧', '☕', '💫'];

export const CHAT_STICKERS = ['❤️', '💜', '🥰', '😘', '🤗', '🌹', '☕', '✨', '😂', '🎉'];

export const ACHIEVEMENT_DEFS = [
  { key: 'first_game', ar: 'أول لعبة معًا', en: 'First Game Together', reward: 25 },
  { key: 'ten_wins', ar: 'أول 10 انتصارات', en: 'First 10 Wins', reward: 100 },
  { key: 'streak_7', ar: '7 أيام مفاجآت متتالية', en: '7-Day Surprise Streak', reward: 120 },
  { key: 'ten_memories', ar: 'أول 10 ذكريات في المتحف', en: '10 Museum Memories', reward: 100 },
  { key: 'first_room_unlock', ar: 'فتح أول غرفة في بيتنا', en: 'First Unlocked Room', reward: 50 },
];

export interface SecretBoxThemeDef {
  id: string;
  nameAr: string;
  nameEn: string;
  cost: number;
  bgClass: string;
  borderClass: string;
  accentHex: string;
  glowStyle: string;
}

export const SECRET_BOX_THEMES: SecretBoxThemeDef[] = [
  {
    id: 'plum_velvet',
    nameAr: 'مخمل بنفسجي',
    nameEn: 'Plum Velvet',
    cost: 0,
    bgClass: 'from-[#2A1344] via-[#1A0D2E] to-[#11081F]',
    borderClass: 'border-[#5A3482]',
    accentHex: '#C084FC',
    glowStyle: '0 0 28px rgba(192,132,252,0.22)',
  },
  {
    id: 'rose_gold',
    nameAr: 'ذهب وردي',
    nameEn: 'Rose Gold',
    cost: 0,
    bgClass: 'from-[#3B1328] via-[#240D1B] to-[#140812]',
    borderClass: 'border-[#B44675]',
    accentHex: '#F472B6',
    glowStyle: '0 0 28px rgba(244,114,182,0.25)',
  },
  {
    id: 'neon_magenta',
    nameAr: 'نيون رومانسي',
    nameEn: 'Neon Romance',
    cost: 60,
    bgClass: 'from-[#4A0F3B] via-[#230E36] to-[#10071C]',
    borderClass: 'border-[#E11D74]',
    accentHex: '#FB7185',
    glowStyle: '0 0 32px rgba(225,29,116,0.34)',
  },
  {
    id: 'moonlight',
    nameAr: 'ضوء القمر',
    nameEn: 'Moonlight',
    cost: 100,
    bgClass: 'from-[#1D1B4B] via-[#141236] to-[#0B0920]',
    borderClass: 'border-[#818CF8]',
    accentHex: '#A5B4FC',
    glowStyle: '0 0 30px rgba(129,140,248,0.28)',
  },
  {
    id: 'starlight_gold',
    nameAr: 'نجوم الليل',
    nameEn: 'Starlight Gold',
    cost: 150,
    bgClass: 'from-[#2D1F18] via-[#1C1224] to-[#0E0818]',
    borderClass: 'border-[#D97706]',
    accentHex: '#FBBF24',
    glowStyle: '0 0 30px rgba(251,191,36,0.24)',
  },
];

export interface OpenWhenTemplateDef {
  key: 'sad' | 'miss_me' | 'happy' | 'encouragement' | 'miss_each_other' | 'birthday' | 'anniversary';
  titleAr: string;
  titleEn: string;
  promptAr: string;
  promptEn: string;
  accentHex: string;
}

export const OPEN_WHEN_TEMPLATES: OpenWhenTemplateDef[] = [
  {
    key: 'sad',
    titleAr: 'افتح لما تكون زعلان',
    titleEn: 'Open when you are sad',
    promptAr: 'اكتب كلمات تواسيه وتفكره قد إيه هو مهم وغالي عندك.',
    promptEn: 'Write words to comfort them and remind them how loved they are.',
    accentHex: '#818CF8',
  },
  {
    key: 'miss_me',
    titleAr: 'افتح لما تشتاقلي',
    titleEn: 'Open when you miss me',
    promptAr: 'احكيله على أكتر تفصيلة بتوحشك فيه لما تبعدوا.',
    promptEn: 'Share the little detail you miss most when you are apart.',
    accentHex: '#F472B6',
  },
  {
    key: 'happy',
    titleAr: 'افتح لما تكون مبسوط',
    titleEn: 'Open when you are happy',
    promptAr: 'احتفل بفرحته وشاركه دعوة أو كلمة تخلي اليوم أجمل.',
    promptEn: 'Celebrate their joy and leave a note that doubles the smile.',
    accentHex: '#FBBF24',
  },
  {
    key: 'encouragement',
    titleAr: 'افتح لما تحتاج تشجيع',
    titleEn: 'Open when you need encouragement',
    promptAr: 'فكره بقوته وإنجازاته وإنك دايمًا في ظهره.',
    promptEn: 'Remind them of their strength and that you are always in their corner.',
    accentHex: '#34D399',
  },
  {
    key: 'miss_each_other',
    titleAr: 'افتح لما نفتقد بعض',
    titleEn: 'Open when we miss each other',
    promptAr: 'وعد أو خطة لأول لحظة ترجعوا تتقابلوا فيها.',
    promptEn: 'A promise or dream for the very first moment you reunite.',
    accentHex: '#C084FC',
  },
  {
    key: 'birthday',
    titleAr: 'افتح في عيد ميلادك',
    titleEn: 'Open on your birthday',
    promptAr: 'أمنية خاصة من قلبك لبداية سنة جديدة كلها حب وسعادة.',
    promptEn: 'A heartfelt wish for a brand new year filled with love and joy.',
    accentHex: '#FB7185',
  },
  {
    key: 'anniversary',
    titleAr: 'افتح في ذكرى خطوبتنا',
    titleEn: 'Open on our engagement anniversary',
    promptAr: 'رسالة تحكي فيها عن رحلتكم سوا وأحلامكم الجاية.',
    promptEn: 'A letter reflecting on your journey together and dreams ahead.',
    accentHex: '#E11D74',
  },
];

