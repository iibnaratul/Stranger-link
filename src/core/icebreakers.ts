/**
 * Curated pool of 55+ unique conversation icebreakers mixing Bangla, Banglish, and English.
 * Tracks already-used items inside volatile session memory so chips never repeat in a session.
 */

export const ICEBREAKER_POOL: readonly string[] = [
  // Featured Bangla / Banglish starters
  'আজকের দিন কেমন গেল?',
  'ঢাকা নাকি বাইরে?',
  'রাত জাগো কেন?',
  'চা নাকি কফি — কোনটা বেশি চলে?',
  'এখন কোন গান শুনছো?',
  'শেষ কবে প্রাণ খুলে হেসেছো?',
  'বৃষ্টি ভালো লাগে নাকি রোদ?',
  'আজকে মনটা কেমন — সত্যি বলো?',
  'রাত ২টার দিকে তোমার মাথায় কী চলে?',
  'পাহাড় নাকি সমুদ্র — কোথায় যেতে চাও?',
  'সবচেয়ে প্রিয় বাংলা সিনেমা কোনটা?',
  'জীবনে সবচেয়ে অপ্রত্যাশিত ভালো ঘটনা কী ছিল?',
  'যদি এখনই ট্রাভেল করতে পারতে, কোথায় যেতে?',
  'শীতের রাত নাকি গ্রীষ্মের দুপুর?',
  'ফুচকা নাকি ঝালমুড়ি?',
  'একটা ছোট জিনিস যা আজকে তোমাকে খুশি করেছে?',
  'বিরিয়ানি নাকি খিচুড়ি?',
  'কোন অভ্যাসটা ছাড়তে চাও কিন্তু পারছো না?',
  'ছোটবেলার কোন স্মৃতি সবচেয়ে বেশি মিস করো?',
  'নীরব থাকা নাকি গল্প করা — কোনটা বেশি আরামদায়ক?',

  // Banglish starters
  'Ajke raate ghum asche na keno?',
  'Tomar favorite hangout spot konta?',
  'Ei muhurte ekta gan recommend koro!',
  'Tumi ki introverted naki extroverted?',
  'Campus/office life kemon cholche?',
  'Shesh kon movie ta dekhe bhalo lagche?',
  'Tumi ki night owl naki early bird?',
  'Kono ekta skill shikhte chaile ki shikhbe?',
  'Chotobelay dream job ki chilo?',
  'Tumi ki beshi think koro naki go with the flow?',
  'Ekta weird habit bolo tomar!',
  'Cha er sathe ki khawa best?',
  'Kon series ta binge-watch kore shesh korecho?',
  'Weekend e normally ki koro?',
  'Jodi 1 din er jonno invisible hote, ki korte?',
  'Tumi ki boi porte bhalobasho?',
  'Keu ekjon ke thank you bolte chaile kaake bolbe?',
  'Kono ekta unpopular opinion dao dekhi!',

  // English starters
  'What is keeping you awake tonight?',
  'What song has been stuck in your head lately?',
  'If you could pause time for an hour, what would you do?',
  'What is one small win you had today?',
  'Would you rather hear a comforting truth or a funny lie?',
  'What kind of conversation are you hoping for right now?',
  'What is the most honest thing you have felt this week?',
  'Coffee walk in the morning or quiet rooftop at midnight?',
  'What is a movie or book you wish you could experience again for the first time?',
  'What makes you feel instantly calm after a chaotic day?',
  'If your mood right now were weather, what would it be?',
  'What is something people usually misunderstand about you?',
  'Do you recharge better alone or around people?',
  'Tell me one random fact you love.',
  'What is a place you have never been to but feel drawn to?',
  'If you could give your younger self one sentence of advice, what would it be?',
  'What is a tiny pleasure that always lifts your mood?',
  'Cats, dogs, or neither?',
];

export class SessionIcebreakerPicker {
  private used = new Set<string>();

  pickThree(seedFn: () => number = Math.random, dailyQuestion?: string): string[] {
    const picked: string[] = [];
    if (dailyQuestion && dailyQuestion.trim()) {
      const cleanDaily = dailyQuestion.trim();
      picked.push(cleanDaily);
      this.used.add(cleanDaily);
    }

    const needed = 3 - picked.length;
    let available = ICEBREAKER_POOL.filter((item) => !this.used.has(item));
    if (available.length < needed) {
      this.used.clear();
      if (picked.length > 0) {
        this.used.add(picked[0]);
      }
      available = ICEBREAKER_POOL.filter((item) => !this.used.has(item));
    }

    const pool = [...available];
    for (let i = 0; i < needed && pool.length > 0; i++) {
      const idx = Math.floor(seedFn() * pool.length);
      const [chosen] = pool.splice(idx, 1);
      if (chosen) {
        picked.push(chosen);
        this.used.add(chosen);
      }
    }
    return picked;
  }

  getUsedCount(): number {
    return this.used.size;
  }

  reset(): void {
    this.used.clear();
  }
}

/**
 * Deterministic featured trio shown on very first match when no prior chips used.
 */
export const FEATURED_STARTERS: readonly [string, string, string] = [
  'আজকের দিন কেমন গেল?',
  'ঢাকা নাকি বাইরে?',
  'রাত জাগো কেন?',
];

const INTEREST_ICEBREAKERS: Record<string, string> = {
  music: 'তোমার এখনকার সবচেয়ে প্রিয় গান কোনটা?',
  technology: 'কোন নতুন টেকনোলজি নিয়ে তুমি এখন বেশি আগ্রহী?',
  books: 'শেষ কোন বইটা পড়ে ভালো লেগেছে?',
  philosophy: 'জীবনের কোন প্রশ্নটা তোমাকে সবচেয়ে বেশি ভাবায়?',
  movies: 'এমন একটা সিনেমা বলো যা সবাইকে দেখার পরামর্শ দেবে।',
  coding: 'এখন কোন প্রজেক্ট বা ল্যাঙ্গুয়েজ নিয়ে কাজ করছো?',
  travel: 'কোন জায়গায় আবার ফিরে যেতে ইচ্ছা করে?',
  gaming: 'এখন কোন গেম খেলছো সবচেয়ে বেশি?',
  art: 'তোমার পছন্দের আঁকা বা সৃজনশীল কাজ কী?',
  'late-night thoughts': 'রাত ২টার দিকে সাধারণত কোন চিন্তাটা আসে?',
  cricket: 'তোমার সবচেয়ে স্মরণীয় ক্রিকেট ম্যাচ কোনটা?',
  food: 'এই মুহূর্তে কোন খাবারটা পেলে সবচেয়ে খুশি হবে?',
};

export function buildSharedInterestIcebreaker(sharedInterests: string[]): string | null {
  if (!Array.isArray(sharedInterests) || sharedInterests.length === 0) return null;
  const first = sharedInterests[0].trim().toLowerCase();
  if (INTEREST_ICEBREAKERS[first]) return INTEREST_ICEBREAKERS[first];
  return `তোমাদের দুজনেরই "${sharedInterests[0]}" পছন্দ — শুরু করবে কোথা থেকে?`;
}
