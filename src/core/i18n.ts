export type UiLocale = 'bn' | 'banglish' | 'en';

export const UI_LOCALE_STORAGE_KEY = 'strangerlink_ui_locale_v1';

export function readUiLocale(): UiLocale {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'bn';
    const raw = window.localStorage.getItem(UI_LOCALE_STORAGE_KEY);
    if (raw === 'bn' || raw === 'banglish' || raw === 'en') return raw;
    return 'bn';
  } catch {
    return 'bn';
  }
}

export function saveUiLocale(locale: UiLocale): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(UI_LOCALE_STORAGE_KEY, locale);
  } catch {
    // ignore storage errors
  }
}

export interface UiStrings {
  localeLabel: string;
  heroHeadline: string;
  heroEnglishSub: string;
  heroSubtext: string;
  startCta: string;
  age18ShortNotice: string;
  age18ConfirmedHint: string;
  wakingUpLabel: string;
  onlineSingular: string;
  onlinePlural: string;
  waitingLabel: string;
  activeChatsLabel: string;
  activeCallsLabel: string;
  lowOnlineInvitation: string;
  unavailableOnline: string;
  connectedDot: string;
  connectingDot: string;
  reconnectingDot: string;
  offlineDot: string;
  trustEncrypted: string;
  trustNoAccounts: string;
  trustVanishes: string;
  preferencesToggle: string;
  privacyAccordionTitle: string;
  shareHeading: string;
  shareWhatsapp: string;
  shareFacebook: string;
  shareCopy: string;
  shareCopied: string;
  footerAge: string;
  footerSafety: string;
  footerReport: string;
  footerMadeIn: string;
  waitingTitle: string;
  waitingOnlineLine: (n: number) => string;
  waitingEstimateFast: string;
  waitingEstimateSolo: string;
  waitingCancel: string;
  peerReconnecting: string;
  peerResumed: string;
  rematchTitle: string;
  rematchSubtitle: string;
  rematchBtn: string;
  rematchWaiting: string;
  rematchPeerReady: string;
  rematchExpired: string;
  skipCooldownNotice: (sec: number) => string;
  spamCooldownNotice: (sec: number) => string;
  icebreakerHint: string;
}

const BN_STRINGS: UiStrings = {
  localeLabel: 'বাংলা',
  heroHeadline: 'রাত জেগে আড্ডা দেওয়ার কেউ আছে?',
  heroEnglishSub: 'Someone out there wants to talk.',
  heroSubtext: 'কোনো অ্যাকাউন্ট না, কোনো নাম না — শুধু কথা।',
  startCta: 'কথা শুরু করো',
  age18ShortNotice: 'Start করলে তুমি নিশ্চিত করছো তোমার বয়স ১৮+ এবং ভদ্রভাবে কথা বলবে।',
  age18ConfirmedHint: '১৮+ নিশ্চিত · সাথে সাথে ম্যাচ · বের হলেই সব মুছে যাবে',
  wakingUpLabel: 'সার্ভার চালু হচ্ছে… একটু অপেক্ষা করো',
  onlineSingular: 'জন এখন অনলাইনে',
  onlinePlural: 'জন এখন অনলাইনে',
  waitingLabel: 'অপেক্ষায়',
  activeChatsLabel: 'টি চ্যাট চলছে',
  activeCallsLabel: 'টি কল চলছে',
  lowOnlineInvitation: 'তুমিই প্রথম হতে পারো — কেউ একজন অপেক্ষা করছে।',
  unavailableOnline: 'অনলাইন সংখ্যা এখন পাওয়া যাচ্ছে না',
  connectedDot: 'সংযুক্ত',
  connectingDot: 'সংযোগ হচ্ছে…',
  reconnectingDot: 'পুনরায় সংযোগ হচ্ছে…',
  offlineDot: 'অফলাইন',
  trustEncrypted: 'কোনো অ্যাকাউন্ট নেই',
  trustNoAccounts: 'কোনো চ্যাট হিস্ট্রি নেই',
  trustVanishes: 'রিপোর্ট করলে আর দেখা হবে না',
  preferencesToggle: 'পছন্দসমূহ (ঐচ্ছিক)',
  privacyAccordionTitle: 'কীভাবে কাজ করে · How it works',
  shareHeading: 'বন্ধুদের সাথে শেয়ার করো',
  shareWhatsapp: 'WhatsApp',
  shareFacebook: 'Facebook',
  shareCopy: 'লিংক কপি',
  shareCopied: 'কপি হয়েছে',
  footerAge: '১৮+ মাত্র',
  footerSafety: 'নিরাপত্তা টিপস',
  footerReport: 'অভিযোগ',
  footerMadeIn: 'Made in Bangladesh',
  waitingTitle: 'একজন সঙ্গী খোঁজা হচ্ছে…',
  waitingOnlineLine: (n) => `এখন ${n.toLocaleString()} জন অনলাইনে আছেন`,
  waitingEstimateFast: 'আনুমানিক অপেক্ষা: ৫–১৫ সেকেন্ড',
  waitingEstimateSolo: 'এখন কিউতে তুমিই প্রথম — অপেক্ষার সময় ছোট্ট গেম খেলো!',
  waitingCancel: 'বাতিল করো',
  peerReconnecting: 'অপরজনের নেটওয়ার্ক ড্রপ করেছে — ৩০ সেকেন্ড অপেক্ষা করা হচ্ছে…',
  peerResumed: 'সংযোগ আবার ফিরে এসেছে!',
  rematchTitle: 'আবার কথা বলতে চাও?',
  rematchSubtitle: 'দুজনই ৬০ সেকেন্ডের মধ্যে চাপ দিলে আবার কানেক্ট হবে। একজন চাপলে অন্যজন কিছু জানবে না।',
  rematchBtn: 'আবার কথা বলো',
  rematchWaiting: 'অপরজনের সম্মতির অপেক্ষায়…',
  rematchPeerReady: 'দুজনই ৬০ সেকেন্ডের মধ্যে চাপ দিলে আবার কানেক্ট হবে।',
  rematchExpired: 'সময় শেষ হয়েছে। নতুন আড্ডা শুরু করো।',
  skipCooldownNotice: (sec) => `দ্রুত স্কিপ করা হচ্ছে — ${sec} সেকেন্ড অপেক্ষা করো।`,
  spamCooldownNotice: (sec) => `স্প্যাম সুরক্ষা: ${sec} সেকেন্ড পরে আবার পাঠাও।`,
  icebreakerHint: 'এক ট্যাপেই শুরু করো:',
};

const BANGLISH_STRINGS: UiStrings = {
  localeLabel: 'Banglish',
  heroHeadline: 'Raat jege adda dewar keu ache?',
  heroEnglishSub: 'Someone out there wants to talk.',
  heroSubtext: 'Kono account na, kono naam na — shudhu kotha.',
  startCta: 'Start Chatting',
  age18ShortNotice: 'Tap korle tumi confirm korcho tomar boyosh 18+ ar respectfully kotha bolbe.',
  age18ConfirmedHint: '18+ confirmed · instant match · ber holei shob muche jabe',
  wakingUpLabel: 'Server waking up… ektu wait koro',
  onlineSingular: 'jon ekhon online',
  onlinePlural: 'jon ekhon online',
  waitingLabel: 'waiting',
  activeChatsLabel: 'active chat',
  activeCallsLabel: 'live call',
  lowOnlineInvitation: 'Tumi-i prothom hote paro — keu ekjon opekkha korche.',
  unavailableOnline: 'Online count ekhon unavailable',
  connectedDot: 'Connected',
  connectingDot: 'Connecting…',
  reconnectingDot: 'Reconnecting…',
  offlineDot: 'Offline',
  trustEncrypted: 'End-to-end encrypted',
  trustNoAccounts: 'No accounts, no profiles',
  trustVanishes: 'Chats vanish when you leave',
  preferencesToggle: 'Preferences (optional)',
  privacyAccordionTitle: 'Privacy & Security',
  shareHeading: 'Bondhuder shathe share koro',
  shareWhatsapp: 'WhatsApp',
  shareFacebook: 'Facebook',
  shareCopy: 'Copy Link',
  shareCopied: 'Copied',
  footerAge: '18+ Only',
  footerSafety: 'Safety Tips',
  footerReport: 'Report Abuse',
  footerMadeIn: 'Made in Bangladesh',
  waitingTitle: 'Match khujchi…',
  waitingOnlineLine: (n) => `Ekhon ${n.toLocaleString()} jon online ache`,
  waitingEstimateFast: 'Estimated wait: 5–15 sec',
  waitingEstimateSolo: 'Queue ekhon khali — wait korte korte solo game khelo!',
  waitingCancel: 'Cancel Matching',
  peerReconnecting: 'Peer er network drop hoyeche — 30s wait korchi…',
  peerResumed: 'Peer abar connected hoyeche!',
  rematchTitle: 'Abar kotha bolte chao?',
  rematchSubtitle: 'Dujon-i 60s er moddhe tap korle abar connect hobe. Kono identity store hoy na.',
  rematchBtn: 'Rematch',
  rematchWaiting: 'Peer er jonno wait korchi…',
  rematchPeerReady: 'Peer rematch chay — tap koro!',
  rematchExpired: 'Rematch window shesh. Notun match start koro.',
  skipCooldownNotice: (sec) => `Beshi druto skip korcho — ${sec}s wait koro.`,
  spamCooldownNotice: (sec) => `Auto-throttle: ${sec}s por abar message pathao.`,
  icebreakerHint: 'Tap kore shuru koro:',
};

const EN_STRINGS: UiStrings = {
  localeLabel: 'English',
  heroHeadline: 'Someone out there wants to talk.',
  heroEnglishSub: 'রাত জেগে আড্ডা দেওয়ার কেউ আছে?',
  heroSubtext: 'No account, no name — just real conversation.',
  startCta: 'Start Chatting',
  age18ShortNotice: 'By tapping Start Chatting, you confirm you are 18+ and agree to be respectful.',
  age18ConfirmedHint: '18+ confirmed · Instant anonymous match · Vanishes when you leave',
  wakingUpLabel: 'Server waking up… please wait a moment',
  onlineSingular: 'person online now',
  onlinePlural: 'people online now',
  waitingLabel: 'waiting',
  activeChatsLabel: 'active chats',
  activeCallsLabel: 'live calls',
  lowOnlineInvitation: 'You could be first — someone out there is waiting.',
  unavailableOnline: 'Live count unavailable right now',
  connectedDot: 'Connected',
  connectingDot: 'Connecting…',
  reconnectingDot: 'Reconnecting…',
  offlineDot: 'Offline',
  trustEncrypted: 'No account needed',
  trustNoAccounts: 'No chat history saved',
  trustVanishes: 'Report keeps you apart',
  preferencesToggle: 'Preferences (optional)',
  privacyAccordionTitle: 'How it works · কীভাবে কাজ করে',
  shareHeading: 'Invite a friend',
  shareWhatsapp: 'WhatsApp',
  shareFacebook: 'Facebook',
  shareCopy: 'Copy link',
  shareCopied: 'Copied',
  footerAge: '18+ Only',
  footerSafety: 'Safety Tips',
  footerReport: 'Report Abuse',
  footerMadeIn: 'Made in Bangladesh',
  waitingTitle: 'Finding someone to talk to…',
  waitingOnlineLine: (n) => `${n.toLocaleString()} ${n === 1 ? 'person' : 'people'} online right now`,
  waitingEstimateFast: 'Estimated wait: 5–15 seconds',
  waitingEstimateSolo: 'You are first in the queue — play a quick game while you wait!',
  waitingCancel: 'Cancel Matching',
  peerReconnecting: 'Peer network dropped — holding the room for 30s…',
  peerResumed: 'Peer reconnected seamlessly!',
  rematchTitle: 'Want to talk again?',
  rematchSubtitle: 'If both of you tap Rematch within 60s, you reconnect. Zero identity stored.',
  rematchBtn: 'Rematch',
  rematchWaiting: 'Waiting for the other person…',
  rematchPeerReady: 'The other person wants to rematch!',
  rematchExpired: 'Rematch window expired. Start a fresh chat anytime.',
  skipCooldownNotice: (sec) => `Slow down a bit — try Next Stranger again in ${sec}s.`,
  spamCooldownNotice: (sec) => `Spam guard active — please wait ${sec}s before sending again.`,
  icebreakerHint: 'Tap to break the ice:',
};

export const UI_STRINGS: Record<UiLocale, UiStrings> = {
  bn: BN_STRINGS,
  banglish: BANGLISH_STRINGS,
  en: EN_STRINGS,
};
