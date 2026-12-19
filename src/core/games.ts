import type { GameId, GameSyncPayload } from './types';
import { STORY_LINE_MAX_LEN, STORY_STARTERS_BN, sanitizeStoryLine } from './storyCard';

export { STORY_LINE_MAX_LEN };

export interface IcebreakerDeck {
  icebreakers: string[];
  deepPrompts: string[];
  funnyQuestions: string[];
  quietSuggestions: string[];
  dailyTheme: string;
}

export const ICEBREAKERS = [
  'What small thing made today better than yesterday?',
  'If you could teleport for 30 minutes right now, where would you land?',
  'What song matches the exact weather outside your window?',
  'What is an ordinary skill you secretly admire in people?',
];

export const DEEP_PROMPTS = [
  'What belief did you hold strongly five years ago that you have quietly let go of?',
  'When do you feel most understood without having to explain yourself?',
  'What memory feels like home even when everything around you changes?',
  'If no one judged you, what honest thing would you start tomorrow?',
];

export const FUNNY_QUESTIONS = [
  'What harmless conspiracy theory do you half-believe just for entertainment?',
  'If your current mood were a street food, what would it be and why?',
  'What is the most unnecessary object currently within arm’s reach of you?',
  'Which animal looks like it constantly forgets why it walked into a room?',
];

export const QUIET_SUGGESTIONS = [
  'Share three words describing your current surroundings—no pressure to explain.',
  'Type a single question you have been wanting someone to ask you.',
  'Play a quiet round of Word Association or 20 Questions with no rush.',
];

export const BANGLA_ICEBREAKERS = [
  'আজকের দিনে ছোট কোন জিনিসটা আপনার মন একটু ভালো করেছে?',
  'বৃষ্টি হলে চা, গান নাকি ঘুম—কোনটা বেশি পছন্দ?',
  'যেকোনো একটা জায়গায় ৩০ মিনিটের জন্য যেতে পারলে কোথায় যেতেন?',
  'Banglish: Raater bela kon gaan ta shunte bhalo lage?',
];

export const RANDOM_TOPICS = [
  'Night skies, rooftop conversations, and quiet cities',
  'Books or movies that stayed with you for weeks',
  'Street food debates and late-night snacks',
  'Learning a new language without feeling shy',
  'Small habits that actually reduced your stress',
];

const DAILY_THEMES = [
  'Midnight Radio: songs and late-night thoughts',
  'Unspoken Cities: places you want to walk through once',
  'Small Rituals: tea, rain, and quiet routines',
  'Parallel Lives: paths you almost took',
  'Analog Memories: things before smartphones',
];

export function getDailyTheme(date = new Date()): string {
  const dayIndex = Math.floor(date.getTime() / (1000 * 60 * 60 * 24));
  return DAILY_THEMES[dayIndex % DAILY_THEMES.length];
}

export const LOCAL_PHRASEBOOK: Array<{ en: string; bn: string; banglish: string }> = [
  { en: 'How are you?', bn: 'আপনি কেমন আছেন?', banglish: 'Kemon achen? / Kemon acho?' },
  { en: 'I am doing well, thanks.', bn: 'আমি ভালো আছি, ধন্যবাদ।', banglish: 'Ami bhalo achi, dhonnobad.' },
  { en: 'Where are you from?', bn: 'আপনি কোথা থেকে বলছেন?', banglish: 'Apni kotha theke bolchen?' },
  { en: 'Nice talking to you.', bn: 'আপনার সাথে কথা বলে ভালো লাগলো।', banglish: 'Apnar sathe kotha bole bhalo laglo.' },
  { en: 'Take care and stay safe.', bn: 'নিজের খেয়াল রাখবেন, সাবধানে থাকবেন।', banglish: 'Nijer kheyal rakhben, sabdhane thakben.' },
  { en: 'Let us play a game.', bn: 'চলুন একটা খেলা খেলি।', banglish: 'Cholun ekta khela kheli.' },
  { en: 'Give me a moment.', bn: 'একটু সময় দিন।', banglish: 'Ektu somoy din.' },
  { en: 'I do not understand.', bn: 'আমি বুঝতে পারিনি।', banglish: 'Ami bujhte parini.' },
];

export function translateOfflinePhrase(input: string): {
  matched: boolean;
  en: string;
  bn: string;
  banglish: string;
} {
  const q = input.trim().toLowerCase();
  if (!q) {
    return { matched: false, en: '', bn: '', banglish: '' };
  }
  const hit = LOCAL_PHRASEBOOK.find(
    (row) =>
      row.en.toLowerCase().includes(q) ||
      row.bn.includes(input.trim()) ||
      row.banglish.toLowerCase().includes(q),
  );
  if (hit) {
    return { matched: true, ...hit };
  }
  return {
    matched: false,
    en: input,
    bn: 'অফলাইন অভিধানে পাওয়া যায়নি (ক্লাউড অনুবাদ ঐচ্ছিক)',
    banglish: 'Not in offline phrasebook (opt-in cloud translation available)',
  };
}

export const WOULD_YOU_RATHER_PROMPTS = [
  { id: 'wyr1', a: 'Always know when someone is lying', b: 'Never feel awkward in any conversation' },
  { id: 'wyr2', a: 'Live a year without music', b: 'Live a year without internet videos' },
  { id: 'wyr3', a: 'Speak every language fluently', b: 'Play every musical instrument by ear' },
  { id: 'wyr4', a: 'Have a quiet cabin by the sea', b: 'Have a glass studio above a busy city' },
];

export const TRUTH_OR_DARE_SAFE = {
  truths: [
    'What is a quiet hobby you enjoy that most people do not know about?',
    'What was the best advice a stranger or friend ever gave you?',
    'What song do you replay whenever you need to reset your mood?',
  ],
  dares: [
    'Describe your day using only 5 words and one emoji.',
    'Draw your current mood in 15 seconds in Guess the Drawing.',
    'Write a two-line story starting with "The streetlight flickered twice..."',
  ],
};

export interface MiniGameState {
  activeGame: GameId | null;
  wouldYouRather: {
    promptIndex: number;
    myChoice: 'a' | 'b' | null;
    peerChoice: 'a' | 'b' | null;
  };
  truthOrDare: {
    turn: 'self' | 'peer';
    currentType: 'truth' | 'dare' | null;
    prompt: string;
  };
  twentyQuestions: {
    role: 'setter' | 'guesser' | null;
    secretWord: string;
    questionsUsed: number;
    history: Array<{ q: string; answer?: 'yes' | 'no' | 'maybe' }>;
    solved: boolean;
  };
  wordAssociation: {
    words: Array<{ word: string; by: 'self' | 'peer' }>;
    nextTurn: 'self' | 'peer';
  };
  guessDrawing: {
    drawer: 'self' | 'peer';
    promptWord: string;
    strokes: Array<{ x1: number; y1: number; x2: number; y2: number; color: string }>;
    guesses: Array<{ text: string; by: 'self' | 'peer'; correct: boolean }>;
  };
  twoTruthsLie: {
    phase: 'compose' | 'guess' | 'revealed';
    statements: string[];
    lieIndex: number | null;
    peerStatements: string[];
    peerLieGuess: number | null;
    actualPeerLieIndex: number | null;
  };
  story: {
    lines: Array<{ text: string; by: 'self' | 'peer' }>;
    nextTurn: 'self' | 'peer';
  };
}

export function createInitialGameState(isInitiator: boolean): MiniGameState {
  return {
    activeGame: null,
    wouldYouRather: { promptIndex: 0, myChoice: null, peerChoice: null },
    truthOrDare: { turn: isInitiator ? 'self' : 'peer', currentType: null, prompt: '' },
    twentyQuestions: {
      role: null,
      secretWord: '',
      questionsUsed: 0,
      history: [],
      solved: false,
    },
    wordAssociation: {
      words: [{ word: 'Midnight', by: isInitiator ? 'self' : 'peer' }],
      nextTurn: isInitiator ? 'peer' : 'self',
    },
    guessDrawing: {
      drawer: isInitiator ? 'self' : 'peer',
      promptWord: 'Lantern',
      strokes: [],
      guesses: [],
    },
    twoTruthsLie: {
      phase: 'compose',
      statements: ['', '', ''],
      lieIndex: null,
      peerStatements: [],
      peerLieGuess: null,
      actualPeerLieIndex: null,
    },
    story: {
      lines: [{ text: STORY_STARTERS_BN[0], by: isInitiator ? 'self' : 'peer' }],
      nextTurn: isInitiator ? 'peer' : 'self',
    },
  };
}

export function applyGameSyncEvent(
  state: MiniGameState,
  payload: GameSyncPayload,
  fromSelf: boolean,
): MiniGameState {
  const actor: 'self' | 'peer' = fromSelf ? 'self' : 'peer';
  const next: MiniGameState = structuredClone(state);
  next.activeGame = payload.gameId;

  switch (payload.gameId) {
    case 'would_you_rather': {
      if (payload.action === 'next_prompt') {
        const idx = Number(payload.data.promptIndex) || 0;
        next.wouldYouRather = { promptIndex: idx % WOULD_YOU_RATHER_PROMPTS.length, myChoice: null, peerChoice: null };
      } else if (payload.action === 'vote') {
        const choice = payload.data.choice === 'a' ? 'a' : 'b';
        if (fromSelf) next.wouldYouRather.myChoice = choice;
        else next.wouldYouRather.peerChoice = choice;
      }
      break;
    }

    case 'truth_or_dare': {
      if (payload.action === 'pick') {
        next.truthOrDare.currentType = payload.data.kind === 'dare' ? 'dare' : 'truth';
        next.truthOrDare.prompt = String(payload.data.prompt || '');
        next.truthOrDare.turn = fromSelf ? 'peer' : 'self';
      }
      break;
    }

    case 'twenty_questions': {
      if (payload.action === 'start_secret') {
        next.twentyQuestions = {
          role: fromSelf ? 'setter' : 'guesser',
          secretWord: fromSelf ? String(payload.data.secretWord || '') : '',
          questionsUsed: 0,
          history: [],
          solved: false,
        };
      } else if (payload.action === 'ask') {
        const q = String(payload.data.question || '').slice(0, 140);
        if (q && next.twentyQuestions.questionsUsed < 20) {
          next.twentyQuestions.history.push({ q });
          next.twentyQuestions.questionsUsed += 1;
        }
      } else if (payload.action === 'answer') {
        const idx = Number(payload.data.index);
        const ans = payload.data.answer as 'yes' | 'no' | 'maybe';
        if (next.twentyQuestions.history[idx]) {
          next.twentyQuestions.history[idx].answer = ans;
        }
      } else if (payload.action === 'guess') {
        const guess = String(payload.data.guess || '').trim().toLowerCase();
        const isCorrect = Boolean(payload.data.correct) ||
          (Boolean(next.twentyQuestions.secretWord) && guess === next.twentyQuestions.secretWord.trim().toLowerCase());
        if (isCorrect) {
          next.twentyQuestions.solved = true;
        } else {
          next.twentyQuestions.history.push({ q: `Guess: "${guess}"`, answer: 'no' });
          next.twentyQuestions.questionsUsed += 1;
        }
      } else if (payload.action === 'solved_ack') {
        next.twentyQuestions.solved = true;
      }
      break;
    }

    case 'word_association': {
      if (payload.action === 'submit_word') {
        const word = String(payload.data.word || '').trim().slice(0, 32);
        if (word) {
          next.wordAssociation.words.push({ word, by: actor });
          next.wordAssociation.nextTurn = fromSelf ? 'peer' : 'self';
        }
      }
      break;
    }

    case 'guess_drawing': {
      if (payload.action === 'new_round') {
        next.guessDrawing = {
          drawer: fromSelf ? 'self' : 'peer',
          promptWord: fromSelf ? String(payload.data.promptWord || 'Compass') : '',
          strokes: [],
          guesses: [],
        };
      } else if (payload.action === 'stroke') {
        const s = payload.data as { x1: number; y1: number; x2: number; y2: number; color: string };
        next.guessDrawing.strokes.push(s);
      } else if (payload.action === 'clear_canvas') {
        next.guessDrawing.strokes = [];
      } else if (payload.action === 'guess_word') {
        const text = String(payload.data.text || '').trim();
        const correct = Boolean(payload.data.correct);
        if (text) {
          next.guessDrawing.guesses.push({ text, by: actor, correct });
        }
      }
      break;
    }

    case 'two_truths_lie': {
      if (payload.action === 'publish_statements') {
        const list = Array.isArray(payload.data.statements)
          ? payload.data.statements.map((s) => String(s).slice(0, 140)).slice(0, 3)
          : [];
        if (!fromSelf) {
          next.twoTruthsLie.peerStatements = list;
          next.twoTruthsLie.phase = 'guess';
          next.twoTruthsLie.peerLieGuess = null;
          next.twoTruthsLie.actualPeerLieIndex = null;
        }
      } else if (payload.action === 'guess_lie') {
        const idx = Number(payload.data.index);
        next.twoTruthsLie.peerLieGuess = idx;
      } else if (payload.action === 'reveal_lie') {
        if (!fromSelf) {
          next.twoTruthsLie.actualPeerLieIndex = Number(payload.data.lieIndex);
          next.twoTruthsLie.phase = 'revealed';
        }
      }
      break;
    }

    case 'collaborative_story': {
      if (payload.action === 'add_line') {
        const text = sanitizeStoryLine(String(payload.data.text || ''));
        if (text) {
          next.story.lines.push({ text, by: actor });
          next.story.nextTurn = fromSelf ? 'peer' : 'self';
        }
      } else if (payload.action === 'reset') {
        const seedText = sanitizeStoryLine(String(payload.data.seed || STORY_STARTERS_BN[0]));
        next.story = {
          lines: seedText ? [{ text: seedText, by: actor }] : [],
          nextTurn: fromSelf ? 'peer' : 'self',
        };
      }
      break;
    }
  }

  return next;
}
