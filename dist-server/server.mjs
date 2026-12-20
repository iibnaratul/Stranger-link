// server.ts
import "dotenv/config";
import express from "express";
import http from "node:http";
import path2 from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

// server/signaling.ts
import crypto4 from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";

// src/core/adda.ts
var ADDA_HOUR_DHAKA = 22;
var DHAKA_OFFSET_MS = 6 * 60 * 60 * 1e3;
function pad2(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}
function formatCountdownHMS(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor(sec % 3600 / 60);
  const s = sec % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}
function getDhakaAddaStatus(now = Date.now()) {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const dhakaNow = new Date(nowMs + DHAKA_OFFSET_MS);
  const year = dhakaNow.getUTCFullYear();
  const month = dhakaNow.getUTCMonth();
  const date = dhakaNow.getUTCDate();
  const hour = dhakaNow.getUTCHours();
  const minute = dhakaNow.getUTCMinutes();
  const dhakaDateKey = `${year}-${pad2(month + 1)}-${pad2(date)}`;
  const isActive = hour === ADDA_HOUR_DHAKA;
  let nextStartDhakaUtcMs = Date.UTC(year, month, date, ADDA_HOUR_DHAKA, 0, 0, 0) - DHAKA_OFFSET_MS;
  if (hour >= ADDA_HOUR_DHAKA + 1) {
    nextStartDhakaUtcMs = Date.UTC(year, month, date + 1, ADDA_HOUR_DHAKA, 0, 0, 0) - DHAKA_OFFSET_MS;
  }
  let countdownSec = 0;
  if (isActive) {
    const endOfAddaUtcMs = Date.UTC(year, month, date, ADDA_HOUR_DHAKA + 1, 0, 0, 0) - DHAKA_OFFSET_MS;
    countdownSec = Math.max(0, Math.ceil((endOfAddaUtcMs - nowMs) / 1e3));
  } else {
    countdownSec = Math.max(0, Math.ceil((nextStartDhakaUtcMs - nowMs) / 1e3));
  }
  return {
    isActive,
    labelBn: isActive ? "\u0986\u09A1\u09CD\u09A1\u09BE \u099A\u09B2\u099B\u09C7 \u{1F525}" : "\u0986\u099C \u09B0\u09BE\u09A4 \u09E7\u09E6\u099F\u09BE\u09B0 \u0986\u09A1\u09CD\u09A1\u09BE",
    labelEn: isActive ? "Adda is live \u{1F525}" : "Daily Adda at 10 PM BD",
    countdownSec,
    formattedCountdown: formatCountdownHMS(countdownSec),
    dhakaHour: hour,
    dhakaMinute: minute,
    dhakaDateKey,
    nextStartMs: isActive ? nowMs : nextStartDhakaUtcMs
  };
}

// src/core/identity.ts
var MOOD_LINE_MAX_LEN = 60;
var BANGLA_DIGITS = ["\u09E6", "\u09E7", "\u09E8", "\u09E9", "\u09EA", "\u09EB", "\u09EC", "\u09ED", "\u09EE", "\u09EF"];
function pad22(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}
function toBanglaDigits(value) {
  return String(value).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}
function getDhakaDateKey(now = Date.now()) {
  const nowMs = now instanceof Date ? now.getTime() : now;
  const dhaka = new Date(nowMs + DHAKA_OFFSET_MS);
  return `${dhaka.getUTCFullYear()}-${pad22(dhaka.getUTCMonth() + 1)}-${pad22(dhaka.getUTCDate())}`;
}
function sanitizeMoodLine(input) {
  return (input || "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, MOOD_LINE_MAX_LEN);
}
function sanitizeAlias(input) {
  if (typeof input !== "string") return "\u09AC\u09C7\u09A8\u09BE\u09AE\u09C0-\u09E6\u09E6";
  const clean = input.replace(/[\u0000-\u001F\u007F<>]/g, "").trim().slice(0, 32);
  return clean || "\u09AC\u09C7\u09A8\u09BE\u09AE\u09C0-\u09E6\u09E6";
}

// server/feedStore.ts
import crypto3 from "node:crypto";

// src/core/conversationControls.ts
var BANGLA_DIGIT_MAP = {
  "\u09E6": "0",
  "\u09E7": "1",
  "\u09E8": "2",
  "\u09E9": "3",
  "\u09EA": "4",
  "\u09EB": "5",
  "\u09EC": "6",
  "\u09ED": "7",
  "\u09EE": "8",
  "\u09EF": "9"
};
function normalizeBanglaDigits(input) {
  return (input || "").replace(/[০-৯]/g, (ch) => BANGLA_DIGIT_MAP[ch] ?? ch);
}
var WORD_DIGITS = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  shunno: "0",
  shunyo: "0",
  ek: "1",
  dui: "2",
  tin: "3",
  char: "4",
  pach: "5",
  choy: "6",
  shat: "7",
  aat: "8",
  noy: "9",
  "\u09B6\u09C2\u09A8\u09CD\u09AF": "0",
  "\u098F\u0995": "1",
  "\u09A6\u09C1\u0987": "2",
  "\u09A4\u09BF\u09A8": "3",
  "\u099A\u09BE\u09B0": "4",
  "\u09AA\u09BE\u0981\u099A": "5",
  "\u099B\u09AF\u09BC": "6",
  "\u09B8\u09BE\u09A4": "7",
  "\u0986\u099F": "8",
  "\u09A8\u09AF\u09BC": "9"
};
function collapseSpokenDigits(input) {
  const tokens = normalizeBanglaDigits(input).toLowerCase().split(/[\s,.\-_/()]+/);
  let run = "";
  let bestRun = "";
  for (const raw of tokens) {
    const t = raw.trim();
    if (/^\d+$/.test(t)) {
      run += t;
    } else if (WORD_DIGITS[t]) {
      run += WORD_DIGITS[t];
    } else {
      if (run.length > bestRun.length) bestRun = run;
      run = "";
    }
  }
  if (run.length > bestRun.length) bestRun = run;
  return bestRun;
}
var EMAIL_RE = /[a-zA-Z0-9._%+-]+\s?(?:@|\(at\)|\bat\b)\s?[a-zA-Z0-9.-]+\s?(?:\.|\bdot\b)\s?[a-zA-Z]{2,}/i;
var BD_MOBILE_OR_BKASH_RE = /(?:\+?880[\s\-().]*1[3-9](?:[\s\-().]*\d){8}|\b0[\s\-().]*1[\s\-().]*[3-9](?:[\s\-().]*\d){8}\b)/;
var GENERIC_PHONE_RE = /(?:\+?\d[\d\s\-().]{8,}\d)/;
var BKASH_KEYWORD_RE = /(?:\b(?:bkash|b-kash|nagad|rocket)\b|(?:^|[\s.,;:!?()\-])(?:বিকাশ|নগদ|রকেট)(?=$|[\s.,;:!?()\-]))/i;
var SOCIAL_LINK_RE = /(?:https?:\/\/)?(?:www\.|m\.|mbasic\.)?(?:facebook\.com|fb\.com|fb\.me|instagram\.com|instagr\.am|t\.me|wa\.me|snapchat\.com|tiktok\.com|twitter\.com|x\.com|linkedin\.com)\/\S+/i;
var SOCIAL_HANDLE_OR_ASK_RE = /(?:\b(?:my|your|ur)\s+(?:fb|facebook|insta|instagram|ig|wa|whatsapp|tg|telegram|snap|snapchat|imo|email|gmail|num|number|id)\b|\b(?:give|send|share|drop|dm|add)\s+(?:me\s+)?(?:your\s+|ur\s+)?(?:fb|facebook|insta|instagram|ig|wa|whatsapp|tg|telegram|snap|snapchat|imo|email|gmail|phone|num|number|id|link)\b|\b(?:fb|facebook|insta|instagram|ig|whatsapp|wa|telegram|tg|snapchat|imo)(?:\s+(?:id|link|number|num|handle|username|dao|de|dite|dewa|lagbe|ache|ta|te)\b|\s*[:=-]\s*@?[a-z0-9._-]{3,})|(?:ফেসবুক|এফবি|ইনস্টা|ইনস্টাগ্রাম|হোয়াটসঅ্যাপ|ইমো|টেলিগ্রাম|জিমেইল|ইমেইল|ফোন\s*নম্বর|নাম্বার|আইডি)\s*(?:দাও|দে|দেবে|দিতে|বলি|পাঠাও|আছে|কী|কি|লাগবে|শেয়ার))/i;
var BARE_EMAIL_HINT_RE = /\b[a-z0-9._%+-]+\s*(?:gmail|yahoo|hotmail|outlook)\s*(?:dot|\.)\s*com\b/i;
var URL_RE = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|me|bd|xyz|app|link|info|ly)\/\S*/i;
var ADDRESS_RE = /(?:\b(?:house|flat|apt|apartment|road|rd|sector|block|lane|thana|upazila|district|zip\s*code|postal\s*code)\b[\s:#.,-]*[\w\d/-]+|(?:বাসা|ফ্ল্যাট|রোড|সেক্টর|থানা|জেলা|গ্রাম|ডাকঘর)\s*[:#\-]?\s*[\u0980-\u09FF\w\d]+|ব্লক\s*(?:[:#\-]\s*[\u0980-\u09FF\w\d]+|[A-Za-z0-9০-৯]{1,3}(?:\s|$)))/i;
function detectPersonalInfoBeforeSend(text) {
  const sample = (text || "").trim();
  if (!sample) return { detected: false, reasons: [] };
  const normalized = normalizeBanglaDigits(sample);
  const reasons = [];
  if (EMAIL_RE.test(sample) || BARE_EMAIL_HINT_RE.test(sample)) {
    reasons.push("\u0987\u09AE\u09C7\u0987\u09B2 / email");
  }
  const spokenDigits = collapseSpokenDigits(sample);
  const hasSpokenPhone = /^01[3-9]\d{8}$/.test(spokenDigits) || /^8801[3-9]\d{8}$/.test(spokenDigits) || spokenDigits.length >= 10;
  const hasBdMobile = BD_MOBILE_OR_BKASH_RE.test(normalized);
  const hasBkashHint = BKASH_KEYWORD_RE.test(sample);
  if ((hasBdMobile || hasSpokenPhone) && hasBkashHint) {
    reasons.push("\u09AC\u09BF\u0995\u09BE\u09B6/\u09A8\u0997\u09A6 (bKash/Nagad)");
  } else if (hasBdMobile || hasSpokenPhone) {
    reasons.push("\u09AB\u09CB\u09A8 \u09A8\u09AE\u09CD\u09AC\u09B0 / phone");
  } else if (GENERIC_PHONE_RE.test(normalized)) {
    reasons.push("\u09AB\u09CB\u09A8 \u09A8\u09AE\u09CD\u09AC\u09B0 / phone");
  } else if (hasBkashHint && /\d{4,}/.test(normalized)) {
    reasons.push("\u09AC\u09BF\u0995\u09BE\u09B6/\u09A8\u0997\u09A6 (bKash/Nagad)");
  }
  if (SOCIAL_LINK_RE.test(sample)) {
    reasons.push("FB/IG/\u09B8\u09CB\u09B6\u09CD\u09AF\u09BE\u09B2 \u09B2\u09BF\u0982\u0995");
  } else if (URL_RE.test(sample)) {
    reasons.push("\u09AC\u09BE\u0987\u09B0\u09C7\u09B0 \u09B2\u09BF\u0982\u0995 / URL");
  }
  if (SOCIAL_HANDLE_OR_ASK_RE.test(sample) && !reasons.includes("FB/IG/\u09B8\u09CB\u09B6\u09CD\u09AF\u09BE\u09B2 \u09B2\u09BF\u0982\u0995")) {
    reasons.push("\u09B8\u09CB\u09B6\u09CD\u09AF\u09BE\u09B2 \u0986\u0987\u09A1\u09BF \u09AC\u09BE \u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997 \u09A4\u09A5\u09CD\u09AF \u099A\u09BE\u0993\u09AF\u09BC\u09BE/\u09A6\u09C7\u0993\u09AF\u09BC\u09BE");
  }
  if (ADDRESS_RE.test(sample)) {
    reasons.push("\u09AC\u09BE\u09B8\u09BE\u09B0 \u09A0\u09BF\u0995\u09BE\u09A8\u09BE / address");
  }
  return {
    detected: reasons.length > 0,
    reasons
  };
}

// src/core/moderation.ts
var ENGLISH_THREAT_PATTERNS = [
  /\b(kill you|murder you|hurt you|stab you|doxx|swat you|i will find you)\b/i,
  /\b(send nudes|naked pic|show body|cam sex|sext)\b/i,
  /\b(suicide|kill yourself|kys)\b/i
];
var BANGLA_MODERATION_PATTERNS = [
  /(মেরে ফেলব|খুন করব|হুমকি|ধর্ষণ|নগ্ন ছবি|সেক্স চ্যাট|বাজে ছবি|চোদ|মাগী|খানকি|বালের|হারামজাদা)/i
];
var BANGLISH_MODERATION_PATTERNS = [
  /\b(mere felbo|khun korbo|bokachoda|khanki|magi|chuda|chudi|baler|haramjada|nude pathao|nangta chobi|sex korba|body dekhao)\b/i
];
var URL_PATTERN = /\b((https?:\/\/|www\.)[^\s/$.?#].[^\s]*|t\.me\/[^\s]+|bit\.ly\/[^\s]+|tinyurl\.com\/[^\s]+|(?:facebook|fb|instagram)\.(?:com|me)\/[^\s]+)\b/i;
var PHONE_PATTERN = /(?:\+?880\s?1[3-9]\d{2}[-\s]?\d{6}|\b01[3-9]\d{2}[-\s]?\d{6}\b|\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,5})/g;
function moderateText(text, level = "standard", spamTracker) {
  const categories = [];
  const matches = [];
  let severity = "none";
  const trimmed = text.trim();
  if (!trimmed) {
    return { flagged: false, severity: "none", categories: [], matches: [], recommendation: "" };
  }
  for (const pat of ENGLISH_THREAT_PATTERNS) {
    const m = trimmed.match(pat);
    if (m) {
      categories.push("Threat / Sexual / Safety");
      matches.push(m[0]);
      severity = "critical";
    }
  }
  for (const pat of BANGLA_MODERATION_PATTERNS) {
    const m = trimmed.match(pat);
    if (m) {
      categories.push("Bangla Abuse / Safety");
      matches.push(m[0]);
      severity = "critical";
    }
  }
  for (const pat of BANGLISH_MODERATION_PATTERNS) {
    const m = trimmed.match(pat);
    if (m) {
      categories.push("Banglish Harassment / Safety");
      matches.push(m[0]);
      severity = "critical";
    }
  }
  const urlMatch = trimmed.match(URL_PATTERN);
  if (urlMatch) {
    categories.push("External Link");
    matches.push(urlMatch[0]);
    if (severity === "none") severity = level === "strict" ? "warning" : "advisory";
  }
  const phoneMatches = normalizeBanglaDigits(trimmed).match(PHONE_PATTERN);
  if (phoneMatches && phoneMatches.length > 0) {
    categories.push("Phone Number");
    matches.push(phoneMatches[0]);
    if (severity === "none") severity = "warning";
  }
  if (spamTracker) {
    const spam = spamTracker.recordAndCheck(trimmed);
    if (spam.isSpam) {
      categories.push("Spam / Flood");
      matches.push(spam.reason || "Spam");
      if (severity === "none" || severity === "advisory") severity = "warning";
    }
  }
  if (categories.length === 0) {
    return { flagged: false, severity: "none", categories: [], matches: [], recommendation: "" };
  }
  const recommendation = severity === "critical" ? "High-risk content detected. You can block, report, or use Panic Exit immediately." : severity === "warning" ? "Caution: avoid sharing phone numbers, external links, or spam." : "External link detected. Verify safety before trusting external destinations.";
  return {
    flagged: true,
    severity,
    categories: Array.from(new Set(categories)),
    matches: matches.slice(0, 3),
    recommendation
  };
}

// src/core/feed.ts
var FEED_POST_MAX_LEN = 280;
var FEED_MAX_IMAGE_BYTES = 1048576;
var FEED_RATE_LIMIT_PER_HOUR = 5;
var FEED_RATE_LIMIT_PER_DAY = 30;
var FEED_AUTO_HIDE_REPORTS = 3;
var FEED_POST_TTL_MS = 24 * 60 * 60 * 1e3;
function validateFeedPostText(text) {
  const clean = (text || "").trim();
  if (!clean) {
    return {
      ok: false,
      errorBn: "\u0995\u09BF\u099B\u09C1 \u09B2\u09BF\u0996\u09C7 \u09A4\u09BE\u09B0\u09AA\u09B0 \u09AA\u09CB\u09B8\u09CD\u099F \u0995\u09B0\u09CB\u0964",
      errorEn: "Write something before posting."
    };
  }
  if (clean.length > FEED_POST_MAX_LEN) {
    return {
      ok: false,
      errorBn: `\u09B8\u09B0\u09CD\u09AC\u09CB\u099A\u09CD\u099A ${toBanglaDigits(FEED_POST_MAX_LEN)} \u0985\u0995\u09CD\u09B7\u09B0\u09C7\u09B0 \u09AE\u09A7\u09CD\u09AF\u09C7 \u09B2\u09C7\u0996\u09CB\u0964`,
      errorEn: `Keep posts within ${FEED_POST_MAX_LEN} characters.`
    };
  }
  const pii = detectPersonalInfoBeforeSend(clean);
  if (pii.detected) {
    return {
      ok: false,
      errorBn: `\u09A8\u09BF\u09B0\u09BE\u09AA\u09A4\u09CD\u09A4\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u09AB\u09CB\u09A8 \u09A8\u09AE\u09CD\u09AC\u09B0, \u09AC\u09BF\u0995\u09BE\u09B6/\u09A8\u0997\u09A6 \u09AC\u09BE \u09B2\u09BF\u0982\u0995 \u09AA\u09CB\u09B8\u09CD\u099F \u0995\u09B0\u09BE \u09AF\u09BE\u09AC\u09C7 \u09A8\u09BE (${pii.reasons.join(", ")})\u0964`,
      errorEn: `Blocked for your safety: phone numbers, wallet numbers, or links are not allowed (${pii.reasons.join(", ")}).`,
      reasons: pii.reasons
    };
  }
  const mod = moderateText(clean, "strict");
  if (mod.severity === "critical") {
    return {
      ok: false,
      errorBn: "\u09B9\u09C1\u09AE\u0995\u09BF \u09AC\u09BE \u0986\u09AA\u09A4\u09CD\u09A4\u09BF\u0995\u09B0 \u09AD\u09BE\u09B7\u09BE \u09AA\u09CB\u09B8\u09CD\u099F \u0995\u09B0\u09BE \u09AF\u09BE\u09AC\u09C7 \u09A8\u09BE\u0964",
      errorEn: "Threats or abusive content are not allowed.",
      reasons: mod.categories
    };
  }
  return { ok: true };
}

// server/durgo.ts
import crypto from "node:crypto";
var MIN_ADMIN_TOKEN_LENGTH = 32;
var ADMIN_LOCKOUT_THRESHOLD = 5;
var ADMIN_LOCKOUT_MS = 15 * 60 * 1e3;
var ADMIN_CANARY_LOCKOUT_MS = 60 * 60 * 1e3;
var ADMIN_SESSION_TTL_MS = 15 * 60 * 1e3;
var ADMIN_COOKIE_NAME = "sl_adm_sid";
var FEED_CURSOR_TTL_MS = 5 * 60 * 1e3;
var FEED_MAX_PAGE_SIZE = 25;
var POW_CHALLENGE_TTL_MS = 2 * 60 * 1e3;
var POW_DEFAULT_DIFFICULTY = 3;
var MAX_TARPIT_DELAY_MS = 2500;
var MIN_AUTH_FAIL_FLOOR_MS = 75;
var WEAK_TOKEN_PATTERNS = [
  /^(.)\1+$/,
  /password/i,
  /changeme/i,
  /strangerlink/i,
  /admin123/i,
  /123456789/,
  /qwerty/i,
  /secret/i,
  /test[-_]?token/i,
  /example/i
];
var FORBIDDEN_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
function validateAdminTokenStrength(token) {
  const clean = (token || "").trim();
  if (!clean) {
    return { ok: false, reason: "ADMIN_TOKEN is missing." };
  }
  if (clean.length < MIN_ADMIN_TOKEN_LENGTH) {
    return {
      ok: false,
      reason: `ADMIN_TOKEN must be at least ${MIN_ADMIN_TOKEN_LENGTH} characters long.`
    };
  }
  for (const pat of WEAK_TOKEN_PATTERNS) {
    if (pat.test(clean)) {
      return { ok: false, reason: "ADMIN_TOKEN matches a weak or predictable pattern." };
    }
  }
  const uniqueChars = new Set(clean).size;
  if (uniqueChars < 12) {
    return {
      ok: false,
      reason: "ADMIN_TOKEN has insufficient entropy (use a random 32+ character secret)."
    };
  }
  return { ok: true };
}
function safeEqualConstantTime(supplied, expected) {
  const digestA = crypto.createHash("sha256").update(supplied, "utf8").digest();
  const digestB = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}
function hasDangerousObjectKeys(value, depth = 0) {
  if (depth > 8 || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasDangerousObjectKeys(item, depth + 1));
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_KEYS.has(key) || key.startsWith("$")) {
      return true;
    }
    const nested = value[key];
    if (hasDangerousObjectKeys(nested, depth + 1)) {
      return true;
    }
  }
  return false;
}
function validateStrictObject(body, schema) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Invalid request payload." };
  }
  if (hasDangerousObjectKeys(body)) {
    return { ok: false, error: "Forbidden keys detected." };
  }
  const record = body;
  const allowedKeys = new Set(Object.keys(schema));
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      return { ok: false, error: "Unexpected field in request payload." };
    }
  }
  for (const [key, rule] of Object.entries(schema)) {
    const val = record[key];
    if (val === void 0 || val === null) {
      if (rule.required) {
        return { ok: false, error: "Missing required field." };
      }
      continue;
    }
    if (rule.type === "string") {
      if (typeof val !== "string") return { ok: false, error: "Invalid field type." };
      if (!rule.allowEmpty && rule.required && val.trim().length === 0) {
        return { ok: false, error: "Required field cannot be empty." };
      }
      if (rule.minLength !== void 0 && val.length < rule.minLength) {
        return { ok: false, error: "Field length below minimum." };
      }
      if (rule.maxLength !== void 0 && val.length > rule.maxLength) {
        return { ok: false, error: "Field exceeds maximum length." };
      }
      if (rule.enumValues && !rule.enumValues.includes(val)) {
        return { ok: false, error: "Invalid field value." };
      }
      if (rule.pattern && !rule.pattern.test(val)) {
        return { ok: false, error: "Field format invalid." };
      }
    } else if (rule.type === "boolean") {
      if (typeof val !== "boolean") return { ok: false, error: "Invalid field type." };
    } else if (rule.type === "number") {
      if (typeof val !== "number" || !Number.isFinite(val)) {
        return { ok: false, error: "Invalid field type." };
      }
    } else if (rule.type === "array") {
      if (!Array.isArray(val)) return { ok: false, error: "Invalid field type." };
      if (rule.maxItems !== void 0 && val.length > rule.maxItems) {
        return { ok: false, error: "List exceeds maximum allowed size." };
      }
      if (rule.itemType === "string" && val.some((x) => typeof x !== "string")) {
        return { ok: false, error: "Invalid list item type." };
      }
      if (rule.itemType === "object" && val.some((x) => !x || typeof x !== "object" || Array.isArray(x))) {
        return { ok: false, error: "Invalid list item type." };
      }
    }
  }
  return { ok: true };
}
var ATTACK_PATTERNS = [
  { name: "xss_script", regex: /<\s*script\b|javascript\s*:|vbscript\s*:|on(?:error|load|click|mouseover)\s*=/i },
  { name: "sqli", regex: /(?:\bunion\s+(?:all\s+)?select\b|\bdrop\s+table\b|\bdelete\s+from\b|\binsert\s+into\b|'\s*or\s+'?1'?\s*=\s*'?1|--\s*$|;\s*select\b)/i },
  { name: "path_traversal", regex: /(?:\.\.[/\\]|%2e%2e[%2f%5c]|\/etc\/passwd|\\windows\\system32)/i },
  { name: "cmd_injection", regex: /(?:;\s*(?:cat|ls|id|whoami|curl|wget|nc|bash|sh)\b|\$\([^)]+\)|`[^`]{1,80}`)/i },
  { name: "null_byte", regex: /\x00|%00/i }
];
function detectAttackPayload(input) {
  if (!input) return null;
  let decoded = input;
  try {
    decoded = decodeURIComponent(input);
  } catch {
  }
  for (const pat of ATTACK_PATTERNS) {
    if (pat.regex.test(input) || pat.regex.test(decoded)) {
      return pat.name;
    }
  }
  return null;
}
function buildHoneypotHtml() {
  return `<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="robots" content="noindex,nofollow" />
<title>\u098F\u0996\u09BE\u09A8\u09C7 \u0995\u09BF\u099B\u09C1 \u09A8\u09C7\u0987</title>
</head>
<body style="background:#0b0e1a;color:#e8ecfa;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;text-align:center;padding:24px;">
<main>
<h1 style="font-size:28px;margin-bottom:10px;color:#7c8cff;">\u09A7\u09B0\u09BE \u09AA\u09A1\u09BC\u09C7\u099B\u09CB \u{1F440}</h1>
<p style="font-size:16px;color:#8e99b5;max-width:380px;line-height:1.6;">\u098F\u0996\u09BE\u09A8\u09C7 \u0995\u09BF\u099B\u09C1 \u09A8\u09C7\u0987\u0964 \u0995\u09CB\u09A8\u09CB \u0997\u09CB\u09AA\u09A8 \u09A6\u09B0\u099C\u09BE, \u0995\u09CB\u09A8\u09CB \u09A1\u09C7\u099F\u09BE\u09AC\u09C7\u09B8, \u0995\u09CB\u09A8\u09CB \u09AA\u09BE\u09B8\u0993\u09AF\u09BC\u09BE\u09B0\u09CD\u09A1 \u2014 \u0995\u09BF\u099B\u09C1\u0987 \u09A8\u09BE\u0964 \u09AD\u09BE\u09B2\u09CB \u09A5\u09C7\u0995\u09CB\u0964</p>
</main>
</body>
</html>`;
}
function parseCookieValue(cookieHeader, name) {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return part.slice(idx + 1).trim() || null;
    }
  }
  return null;
}
var DurgoGuard = class {
  constructor(initialSalt, now = Date.now()) {
    this.previousSalt = null;
    this.saltRotateMs = 24 * 60 * 60 * 1e3;
    // Admin brute-force lockouts per ipHash
    this.adminFailures = /* @__PURE__ */ new Map();
    this.adminSessions = /* @__PURE__ */ new Map();
    // Honeypot repeat prober counts per ipHash
    this.honeypotAttempts = /* @__PURE__ */ new Map();
    // Progressive rate-limit & bot-timing buckets per key
    this.rateBuckets = /* @__PURE__ */ new Map();
    this.botLastReqAt = /* @__PURE__ */ new Map();
    this.botScoreByIp = /* @__PURE__ */ new Map();
    this.pageHitsByIp = /* @__PURE__ */ new Map();
    // Proof-of-Work challenges
    this.powChallenges = /* @__PURE__ */ new Map();
    // Aggregate-only security counters (reset on server restart)
    this.counters = {
      authFailures: 0,
      honeypotHits: 0,
      throttledSessions: 0,
      blockedPayloads: 0,
      canaryTriggers: 0,
      scrapePatterns: 0,
      wsRateLimited: 0
    };
    this.currentSalt = initialSalt ?? crypto.randomBytes(32);
    this.saltRotatedAt = now;
    this.canaryToken = `sl_canary_${crypto.randomBytes(16).toString("hex")}`;
    this.canaryEnvSecret = `sk_decoy_${crypto.randomBytes(16).toString("hex")}`;
  }
  maybeRotateSalt(now) {
    if (now - this.saltRotatedAt >= this.saltRotateMs) {
      this.previousSalt = this.currentSalt;
      this.currentSalt = crypto.randomBytes(32);
      this.saltRotatedAt = now;
    }
  }
  /**
   * Produces a salted, rotating HMAC-SHA256 IP hash. Raw IPs are never stored or logged.
   */
  hashIp(rawIp, now = Date.now()) {
    this.maybeRotateSalt(now);
    return crypto.createHmac("sha256", this.currentSalt).update(rawIp || "unknown").digest("hex").slice(0, 20);
  }
  /**
   * Checks whether an untrusted string matches any planted canary credential.
   * Any hit triggers an instant 60-minute lockout + aggregate counter bump.
   */
  checkAndHandleCanary(supplied, ipHash, now = Date.now()) {
    if (!supplied) return false;
    const hit = safeEqualConstantTime(supplied, this.canaryToken) || safeEqualConstantTime(supplied, this.canaryEnvSecret) || supplied.includes(this.canaryToken) || supplied.includes(this.canaryEnvSecret);
    if (hit) {
      this.counters.canaryTriggers += 1;
      this.counters.authFailures += 1;
      this.adminFailures.set(ipHash, {
        count: ADMIN_LOCKOUT_THRESHOLD + 5,
        lockedUntil: now + ADMIN_CANARY_LOCKOUT_MS,
        lastAttemptAt: now
      });
      return true;
    }
    return false;
  }
  isAdminLockedOut(ipHash, now = Date.now()) {
    const rec = this.adminFailures.get(ipHash);
    if (!rec) return false;
    if (rec.lockedUntil > now) return true;
    if (now - rec.lastAttemptAt > ADMIN_LOCKOUT_MS) {
      this.adminFailures.delete(ipHash);
    }
    return false;
  }
  recordAdminFailure(ipHash, now = Date.now()) {
    this.counters.authFailures += 1;
    const prev = this.adminFailures.get(ipHash) || { count: 0, lockedUntil: 0, lastAttemptAt: now };
    const nextCount = prev.count + 1;
    const lockedOut = nextCount >= ADMIN_LOCKOUT_THRESHOLD;
    const lockedUntil = lockedOut ? now + ADMIN_LOCKOUT_MS : prev.lockedUntil;
    this.adminFailures.set(ipHash, { count: nextCount, lockedUntil, lastAttemptAt: now });
    const backoffMs = Math.min(2e3, 100 * Math.pow(2, Math.min(nextCount - 1, 5)));
    return { lockedOut, backoffMs };
  }
  clearAdminFailures(ipHash) {
    this.adminFailures.delete(ipHash);
  }
  createAdminSession(ipHash, now = Date.now()) {
    const id = crypto.randomBytes(24).toString("base64url");
    const session = {
      id,
      ipHash,
      createdAt: now,
      expiresAt: now + ADMIN_SESSION_TTL_MS
    };
    this.adminSessions.set(id, session);
    return session;
  }
  verifyAdminSessionCookie(cookieId, ipHash, now = Date.now()) {
    if (!cookieId) return false;
    if (this.checkAndHandleCanary(cookieId, ipHash, now)) return false;
    const session = this.adminSessions.get(cookieId);
    if (!session) return false;
    if (now >= session.expiresAt) {
      this.adminSessions.delete(cookieId);
      return false;
    }
    if (!safeEqualConstantTime(session.ipHash, ipHash)) {
      this.counters.authFailures += 1;
      return false;
    }
    return true;
  }
  revokeAdminSession(cookieId) {
    if (cookieId) this.adminSessions.delete(cookieId);
  }
  /**
   * Authenticates an admin request using either:
   * 1) IP-bound short-lived session cookie, OR
   * 2) Authorization: Bearer <ADMIN_TOKEN> (constant-time SHA-256 comparison).
   * Always returns identical failure shape so callers cannot enumerate config/path/token state.
   */
  authenticateAdminRequest(params) {
    const now = params.now ?? Date.now();
    if (this.isAdminLockedOut(params.ipHash, now)) {
      this.counters.authFailures += 1;
      return { ok: false, via: "none", backoffMs: 250, lockedOut: true };
    }
    const cookieId = parseCookieValue(params.cookieHeader, ADMIN_COOKIE_NAME);
    if (cookieId && this.verifyAdminSessionCookie(cookieId, params.ipHash, now)) {
      return { ok: true, via: "cookie", backoffMs: 0, lockedOut: false };
    }
    const expected = (params.configuredToken || "").trim();
    const strength = validateAdminTokenStrength(expected);
    if (params.authHeader) {
      const supplied = params.authHeader.startsWith("Bearer ") ? params.authHeader.slice(7).trim() : params.authHeader.trim();
      if (this.checkAndHandleCanary(supplied, params.ipHash, now)) {
        return { ok: false, via: "none", backoffMs: 400, lockedOut: true };
      }
      if (strength.ok && supplied && safeEqualConstantTime(supplied, expected)) {
        this.clearAdminFailures(params.ipHash);
        return { ok: true, via: "bearer", backoffMs: 0, lockedOut: false };
      }
      const fail2 = this.recordAdminFailure(params.ipHash, now);
      return { ok: false, via: "none", backoffMs: fail2.backoffMs, lockedOut: fail2.lockedOut };
    }
    const fail = this.recordAdminFailure(params.ipHash, now);
    return { ok: false, via: "none", backoffMs: fail.backoffMs, lockedOut: fail.lockedOut };
  }
  /**
   * Tracks honeypot hit and computes progressive tarpit delay (capped).
   */
  recordHoneypotHit(ipHash, now = Date.now()) {
    this.counters.honeypotHits += 1;
    const prev = this.honeypotAttempts.get(ipHash);
    const count = prev && now - prev.lastAt < 30 * 6e4 ? prev.count + 1 : 1;
    this.honeypotAttempts.set(ipHash, { count, lastAt: now });
    const delayMs = Math.min(MAX_TARPIT_DELAY_MS, Math.max(150, count * 220));
    return { attempts: count, delayMs };
  }
  recordBlockedPayload() {
    this.counters.blockedPayloads += 1;
  }
  recordWsRateLimited() {
    this.counters.wsRateLimited += 1;
  }
  /**
   * Returns decoy credentials response for honeypot login routes.
   * Contains a unique canary token — clearly fake & monitored strictly via aggregate counters.
   */
  buildDecoyAdminJson() {
    return {
      ok: true,
      session: this.canaryToken,
      note: "\u09A7\u09B0\u09BE \u09AA\u09A1\u09BC\u09C7\u099B\u09CB \u{1F440} \u2014 \u098F\u0987 \u099F\u09CB\u0995\u09C7\u09A8\u099F\u09BF \u09A8\u0995\u09B2\u0964",
      expiresIn: 3600
    };
  }
  buildDecoyEnvText() {
    return `# decoy config \u2014 \u09A7\u09B0\u09BE \u09AA\u09A1\u09BC\u09C7\u099B\u09CB \u{1F440}
APP_ENV=honeypot
ADMIN_TOKEN=${this.canaryToken}
API_SECRET=${this.canaryEnvSecret}
DATABASE_URL=postgres://decoy:none@127.0.0.1:1/nothing
`;
  }
  /**
   * Progressive sliding-window rate limiter keyed by scope + ipHash/session.
   */
  checkRateLimit(key, maxCount, windowMs, now = Date.now()) {
    const arr = (this.rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= maxCount) {
      this.rateBuckets.set(key, arr);
      this.counters.throttledSessions += 1;
      return false;
    }
    arr.push(now);
    this.rateBuckets.set(key, arr);
    return true;
  }
  /**
   * Detects bot-like request timing/header anomalies and returns a silent shadow-throttle delay.
   * Never returns an error message explaining the detection rule.
   */
  evaluateBotThrottle(params) {
    const now = params.now ?? Date.now();
    const prevScoreObj = this.botScoreByIp.get(params.ipHash);
    let score = prevScoreObj && now - prevScoreObj.updatedAt < 5 * 6e4 ? prevScoreObj.score : 0;
    const ua = (params.userAgent || "").trim();
    if (!ua || ua.length < 10) {
      score += 2;
    } else if (/sqlmap|nikto|nmap|dirbuster|gobuster|masscan|acunetix|nuclei/i.test(ua)) {
      score += 5;
      this.counters.blockedPayloads += 1;
    }
    const lastTs = this.botLastReqAt.get(params.ipHash);
    if (lastTs && now - lastTs < 70) {
      score += 1;
    } else if (score > 0 && lastTs && now - lastTs > 5e3) {
      score = Math.max(0, score - 1);
    }
    this.botLastReqAt.set(params.ipHash, now);
    this.botScoreByIp.set(params.ipHash, { score, updatedAt: now });
    if (score >= 4) {
      this.counters.throttledSessions += 1;
      return { throttle: true, delayMs: Math.min(900, score * 120) };
    }
    return { throttle: false, delayMs: 0 };
  }
  /**
   * Proof-of-Work challenge generator and verifier (only invoked when abuse threshold trips).
   */
  createPowChallenge(scope, difficulty = POW_DEFAULT_DIFFICULTY, now = Date.now()) {
    const id = `pow_${crypto.randomBytes(8).toString("hex")}`;
    const nonce = crypto.randomBytes(16).toString("hex");
    const challenge = {
      id,
      nonce,
      difficulty,
      expiresAt: now + POW_CHALLENGE_TTL_MS,
      scope
    };
    this.powChallenges.set(id, challenge);
    return challenge;
  }
  verifyPowSolution(challengeId, solution, scope, now = Date.now()) {
    if (!challengeId || !solution || solution.length > 64) return false;
    const challenge = this.powChallenges.get(challengeId);
    if (!challenge || challenge.scope !== scope || now >= challenge.expiresAt) {
      if (challenge) this.powChallenges.delete(challengeId);
      return false;
    }
    const hash = crypto.createHash("sha256").update(`${challenge.nonce}:${solution}`, "utf8").digest("hex");
    const prefix = "0".repeat(challenge.difficulty);
    if (!hash.startsWith(prefix)) return false;
    this.powChallenges.delete(challengeId);
    return true;
  }
  shouldRequirePow(ipHash, scope, now = Date.now()) {
    const bot = this.botScoreByIp.get(ipHash);
    if (bot && now - bot.updatedAt < 5 * 6e4 && bot.score >= 3) {
      return true;
    }
    const bucketKey = `pow_trip:${scope}:${ipHash}`;
    const hits = (this.rateBuckets.get(bucketKey) || []).filter((t) => now - t < 10 * 6e4);
    return scope === "post" ? hits.length >= 3 : hits.length >= 4;
  }
  recordPowTripAction(ipHash, scope, now = Date.now()) {
    const bucketKey = `pow_trip:${scope}:${ipHash}`;
    const hits = (this.rateBuckets.get(bucketKey) || []).filter((t) => now - t < 10 * 6e4);
    hits.push(now);
    this.rateBuckets.set(bucketKey, hits);
  }
  /**
   * Issues an expiring HMAC-signed feed pagination cursor (5-min TTL) to deter scraping.
   */
  issueFeedCursor(beforeTs, now = Date.now()) {
    const payload = Buffer.from(
      JSON.stringify({ b: beforeTs, e: now + FEED_CURSOR_TTL_MS }),
      "utf8"
    ).toString("base64url");
    const sig = crypto.createHmac("sha256", this.currentSalt).update(`cursor:${payload}`).digest("base64url").slice(0, 22);
    return `${payload}.${sig}`;
  }
  verifyFeedCursor(cursor, ipHash, now = Date.now()) {
    const hits = (this.pageHitsByIp.get(ipHash) || []).filter((t) => now - t < 6e4);
    hits.push(now);
    this.pageHitsByIp.set(ipHash, hits);
    if (hits.length > 20) {
      this.counters.scrapePatterns += 1;
    }
    const parts = cursor.split(".");
    if (parts.length !== 2) {
      this.counters.scrapePatterns += 1;
      return { ok: false };
    }
    const [payload, suppliedSig] = parts;
    const expectedSig = crypto.createHmac("sha256", this.currentSalt).update(`cursor:${payload}`).digest("base64url").slice(0, 22);
    const validSig = safeEqualConstantTime(suppliedSig, expectedSig);
    if (!validSig && this.previousSalt) {
      const prevSig = crypto.createHmac("sha256", this.previousSalt).update(`cursor:${payload}`).digest("base64url").slice(0, 22);
      if (!safeEqualConstantTime(suppliedSig, prevSig)) {
        this.counters.scrapePatterns += 1;
        return { ok: false };
      }
    } else if (!validSig) {
      this.counters.scrapePatterns += 1;
      return { ok: false };
    }
    try {
      const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      if (typeof parsed.b !== "number" || typeof parsed.e !== "number" || now >= parsed.e) {
        return { ok: false };
      }
      return { ok: true, beforeTs: parsed.b };
    } catch {
      return { ok: false };
    }
  }
  getSecurityCounters() {
    return { ...this.counters };
  }
  pruneExpired(now = Date.now()) {
    for (const [id, sess] of this.adminSessions.entries()) {
      if (now >= sess.expiresAt) this.adminSessions.delete(id);
    }
    for (const [id, ch] of this.powChallenges.entries()) {
      if (now >= ch.expiresAt) this.powChallenges.delete(id);
    }
    for (const [ip, rec] of this.adminFailures.entries()) {
      if (now > rec.lockedUntil && now - rec.lastAttemptAt > ADMIN_LOCKOUT_MS) {
        this.adminFailures.delete(ip);
      }
    }
    for (const [key, arr] of this.rateBuckets.entries()) {
      const kept = arr.filter((t) => now - t < 15 * 6e4);
      if (kept.length === 0) this.rateBuckets.delete(key);
      else this.rateBuckets.set(key, kept);
    }
    for (const [ip, rec] of this.honeypotAttempts.entries()) {
      if (now - rec.lastAt > 30 * 6e4) this.honeypotAttempts.delete(ip);
    }
    for (const [ip, arr] of this.pageHitsByIp.entries()) {
      const kept = arr.filter((t) => now - t < 6e4);
      if (kept.length === 0) this.pageHitsByIp.delete(ip);
      else this.pageHitsByIp.set(ip, kept);
    }
    for (const [ip, rec] of this.botScoreByIp.entries()) {
      if (now - rec.updatedAt > 10 * 6e4) this.botScoreByIp.delete(ip);
    }
    for (const [ip, ts] of this.botLastReqAt.entries()) {
      if (now - ts > 10 * 6e4) this.botLastReqAt.delete(ip);
    }
  }
};
async function sleepMs(ms) {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

// server/mediaSanitizer.ts
import crypto2 from "node:crypto";
var MIME_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};
var POLYGLOT_MARKERS = [
  Buffer.from("<?php", "ascii"),
  Buffer.from("<script", "ascii"),
  Buffer.from("<svg", "ascii"),
  Buffer.from("#!/bin/", "ascii"),
  Buffer.from("<html>", "ascii")
];
function containsPolyglotSignature(buf) {
  const lower = Buffer.from(buf.toString("latin1").toLowerCase(), "latin1");
  return POLYGLOT_MARKERS.some((marker) => lower.includes(marker));
}
function sanitizeJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 255 || buf[1] !== 216) return null;
  const parts = [buf.subarray(0, 2)];
  let pos = 2;
  let sawSos = false;
  while (pos < buf.length - 1) {
    if (buf[pos] !== 255) return null;
    while (pos < buf.length && buf[pos] === 255) pos += 1;
    if (pos >= buf.length) return null;
    const marker = buf[pos];
    pos += 1;
    if (marker === 217) {
      parts.push(Buffer.from([255, 217]));
      if (pos !== buf.length) return null;
      return sawSos ? Buffer.concat(parts) : null;
    }
    if (marker === 218) {
      if (pos + 2 > buf.length) return null;
      const segLen2 = buf.readUInt16BE(pos);
      if (segLen2 < 2 || pos + segLen2 > buf.length) return null;
      sawSos = true;
      const eoiIdx = buf.lastIndexOf(Buffer.from([255, 217]));
      if (eoiIdx === -1 || eoiIdx < pos + segLen2) return null;
      if (eoiIdx + 2 !== buf.length) return null;
      parts.push(Buffer.from([255, 218]));
      parts.push(buf.subarray(pos, buf.length));
      return Buffer.concat(parts);
    }
    if (marker === 1 || marker >= 208 && marker <= 215) {
      parts.push(Buffer.from([255, marker]));
      continue;
    }
    if (pos + 2 > buf.length) return null;
    const segLen = buf.readUInt16BE(pos);
    if (segLen < 2 || pos + segLen > buf.length) return null;
    const isMetadata = marker >= 225 && marker <= 239 || marker === 254;
    if (!isMetadata) {
      parts.push(Buffer.from([255, marker]));
      parts.push(buf.subarray(pos, pos + segLen));
    }
    pos += segLen;
  }
  return null;
}
var PNG_CRITICAL_KEEP = /* @__PURE__ */ new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS"]);
function sanitizePng(buf) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(sig)) return null;
  const parts = [buf.subarray(0, 8)];
  let pos = 8;
  let sawIhdr = false;
  let sawIend = false;
  while (pos + 12 <= buf.length) {
    const length = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString("ascii");
    const chunkEnd = pos + 12 + length;
    if (chunkEnd > buf.length) return null;
    if (type === "IHDR") {
      if (pos !== 8 || length !== 13) return null;
      sawIhdr = true;
    }
    if (PNG_CRITICAL_KEEP.has(type)) {
      parts.push(buf.subarray(pos, chunkEnd));
    }
    pos = chunkEnd;
    if (type === "IEND") {
      if (length !== 0) return null;
      sawIend = true;
      break;
    }
  }
  if (!sawIhdr || !sawIend || pos !== buf.length) return null;
  return Buffer.concat(parts);
}
function sanitizeWebp(buf) {
  if (buf.length < 20 || buf.subarray(0, 4).toString("ascii") !== "RIFF" || buf.subarray(8, 12).toString("ascii") !== "WEBP") {
    return null;
  }
  const declaredSize = buf.readUInt32LE(4) + 8;
  if (declaredSize !== buf.length) return null;
  const keptChunks = [];
  let pos = 12;
  while (pos + 8 <= buf.length) {
    const fourCc = buf.subarray(pos, pos + 4).toString("ascii");
    const chunkLen = buf.readUInt32LE(pos + 4);
    const paddedLen = chunkLen + chunkLen % 2;
    const chunkEnd = pos + 8 + paddedLen;
    if (chunkEnd > buf.length) return null;
    if (fourCc !== "EXIF" && fourCc !== "XMP " && fourCc !== "ICCP") {
      keptChunks.push(buf.subarray(pos, chunkEnd));
    }
    pos = chunkEnd;
  }
  if (pos !== buf.length || keptChunks.length === 0) return null;
  const payload = Buffer.concat(keptChunks);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(4 + payload.length, 4);
  header.write("WEBP", 8, "ascii");
  return Buffer.concat([header, payload]);
}
function sanitizeUploadedImageDataUrl(raw) {
  if (raw === void 0 || raw === null || raw === "") return { ok: true };
  if (typeof raw !== "string") return { ok: false, error: "Invalid image payload." };
  const match = raw.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { ok: false, error: "Only JPG, PNG, or WebP images are accepted." };
  }
  const mime = match[1];
  let buf;
  try {
    buf = Buffer.from(match[2], "base64");
  } catch {
    return { ok: false, error: "Corrupted image encoding." };
  }
  if (buf.length < 12 || buf.length > FEED_MAX_IMAGE_BYTES) {
    return { ok: false, error: "Image must be 1 MB or smaller." };
  }
  let clean = null;
  if (mime === "image/jpeg") {
    clean = sanitizeJpeg(buf);
  } else if (mime === "image/png") {
    clean = sanitizePng(buf);
  } else if (mime === "image/webp") {
    clean = sanitizeWebp(buf);
  }
  if (!clean) {
    return { ok: false, error: "Image structure invalid or metadata/polyglot rejected." };
  }
  if (containsPolyglotSignature(clean)) {
    return { ok: false, error: "Suspicious embedded content rejected." };
  }
  return {
    ok: true,
    mime,
    ext: MIME_EXT[mime],
    buffer: clean
  };
}
var IsolatedMediaStore = class {
  constructor() {
    this.entries = /* @__PURE__ */ new Map();
  }
  store(mime, ext, buffer, ttlMs, now = Date.now()) {
    const filename = `m_${crypto2.randomBytes(16).toString("hex")}.${ext}`;
    this.entries.set(filename, {
      filename,
      mime,
      buffer,
      expiresAt: now + ttlMs
    });
    return filename;
  }
  get(filename, now = Date.now()) {
    if (!/^m_[a-f0-9]{32}\.(?:jpg|png|webp)$/.test(filename)) return null;
    const entry = this.entries.get(filename);
    if (!entry) return null;
    if (now >= entry.expiresAt) {
      this.entries.delete(filename);
      return null;
    }
    return entry;
  }
  delete(filename) {
    this.entries.delete(filename);
  }
  pruneExpired(now = Date.now()) {
    let removed = 0;
    for (const [k, v] of this.entries.entries()) {
      if (now >= v.expiresAt) {
        this.entries.delete(k);
        removed += 1;
      }
    }
    return removed;
  }
};

// server/feedStore.ts
var InMemoryFeedStore = class {
  constructor(salt, now = Date.now()) {
    this.mediaStore = new IsolatedMediaStore();
    this.posts = /* @__PURE__ */ new Map();
    this.postRateBuckets = /* @__PURE__ */ new Map();
    this.postsToday = 0;
    this.reportsToday = 0;
    this.hidesToday = 0;
    this.visitorHashesToday = /* @__PURE__ */ new Set();
    this.salt = salt ?? crypto3.randomBytes(32);
    this.currentDayKey = getDhakaDateKey(now);
  }
  rollDayIfNeeded(now) {
    const today = getDhakaDateKey(now);
    if (today !== this.currentDayKey) {
      this.currentDayKey = today;
      this.postsToday = 0;
      this.reportsToday = 0;
      this.hidesToday = 0;
      this.visitorHashesToday.clear();
    }
  }
  deriveAuthorRef(authorKey) {
    const clean = (authorKey || "").trim();
    if (!clean) return "anon";
    return crypto3.createHmac("sha256", this.salt).update(`author:${clean}`).digest("hex").slice(0, 20);
  }
  recordVisitor(visitorHash, now = Date.now()) {
    this.rollDayIfNeeded(now);
    if (visitorHash) {
      this.visitorHashesToday.add(visitorHash);
    }
  }
  checkPostRate(key, now) {
    const dayAgo = now - FEED_POST_TTL_MS;
    const hourAgo = now - 36e5;
    const arr = (this.postRateBuckets.get(key) || []).filter((ts) => ts > dayAgo);
    this.postRateBuckets.set(key, arr);
    const inHour = arr.filter((ts) => ts > hourAgo).length;
    if (inHour >= FEED_RATE_LIMIT_PER_HOUR) {
      return {
        allowed: false,
        error: `\u09AA\u09CD\u09B0\u09A4\u09BF \u0998\u09A3\u09CD\u099F\u09BE\u09AF\u09BC \u09B8\u09B0\u09CD\u09AC\u09CB\u099A\u09CD\u099A ${FEED_RATE_LIMIT_PER_HOUR}\u099F\u09BF \u09AA\u09CB\u09B8\u09CD\u099F \u0995\u09B0\u09BE \u09AF\u09BE\u09AC\u09C7\u0964 \u098F\u0995\u099F\u09C1 \u09AA\u09B0\u09C7 \u0986\u09AC\u09BE\u09B0 \u099A\u09C7\u09B7\u09CD\u099F\u09BE \u0995\u09B0\u09CB\u0964`
      };
    }
    if (arr.length >= FEED_RATE_LIMIT_PER_DAY) {
      return {
        allowed: false,
        error: `\u0986\u099C\u0995\u09C7\u09B0 \u09B8\u09B0\u09CD\u09AC\u09CB\u099A\u09CD\u099A ${FEED_RATE_LIMIT_PER_DAY}\u099F\u09BF \u09AA\u09CB\u09B8\u09CD\u099F\u09C7\u09B0 \u09B8\u09C0\u09AE\u09BE \u09B6\u09C7\u09B7 \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964`
      };
    }
    return { allowed: true };
  }
  recordPostRate(key, now) {
    const dayAgo = now - FEED_POST_TTL_MS;
    const arr = (this.postRateBuckets.get(key) || []).filter((ts) => ts > dayAgo);
    arr.push(now);
    this.postRateBuckets.set(key, arr);
  }
  createPost(input) {
    const now = input.now ?? Date.now();
    this.rollDayIfNeeded(now);
    this.pruneExpired(now);
    const validation = validateFeedPostText(input.text);
    if (!validation.ok) {
      return { ok: false, status: 400, error: validation.errorBn || validation.errorEn };
    }
    const imageCheck = sanitizeUploadedImageDataUrl(input.imageDataUrl);
    if (!imageCheck.ok) {
      return { ok: false, status: 400, error: imageCheck.error };
    }
    const authorRef = this.deriveAuthorRef(input.authorKey);
    const ipRate = this.checkPostRate(`ip:${input.ipHash}`, now);
    if (!ipRate.allowed) return { ok: false, status: 429, error: ipRate.error };
    const authRate = this.checkPostRate(`au:${authorRef}`, now);
    if (!authRate.allowed) return { ok: false, status: 429, error: authRate.error };
    this.recordPostRate(`ip:${input.ipHash}`, now);
    this.recordPostRate(`au:${authorRef}`, now);
    let mediaFilename;
    let publicMediaUrl;
    if (imageCheck.buffer && imageCheck.mime && imageCheck.ext) {
      mediaFilename = this.mediaStore.store(
        imageCheck.mime,
        imageCheck.ext,
        imageCheck.buffer,
        FEED_POST_TTL_MS,
        now
      );
      publicMediaUrl = `/api/media/${mediaFilename}`;
    }
    const id = `pst_${crypto3.randomBytes(6).toString("hex")}`;
    const stored = {
      id,
      authorRef,
      alias: sanitizeAlias(input.alias),
      mood: sanitizeMoodLine(input.mood || ""),
      text: input.text.trim(),
      imageDataUrl: publicMediaUrl,
      mediaFilename,
      createdAt: now,
      expiresAt: now + FEED_POST_TTL_MS,
      dhakaDateKey: getDhakaDateKey(now),
      isDailyAnswer: input.isDailyAnswer === true,
      dailyQuestionText: input.isDailyAnswer && typeof input.dailyQuestionText === "string" ? input.dailyQuestionText.trim().slice(0, 180) : void 0,
      allowDirectChat: input.allowDirectChat !== false,
      shunlamBy: /* @__PURE__ */ new Set(),
      reportHashes: /* @__PURE__ */ new Set(),
      reports: [],
      hidden: false
    };
    this.posts.set(id, stored);
    this.postsToday += 1;
    return {
      ok: true,
      status: 201,
      post: this.toPublicPost(stored, authorRef, /* @__PURE__ */ new Set([authorRef]))
    };
  }
  toPublicPost(post, viewerAuthorRef, onlineRefs) {
    const isMine = Boolean(viewerAuthorRef && viewerAuthorRef === post.authorRef);
    return {
      id: post.id,
      authorRef: post.authorRef,
      alias: post.alias,
      mood: post.mood,
      text: post.text,
      imageDataUrl: post.imageDataUrl,
      createdAt: post.createdAt,
      expiresAt: post.expiresAt,
      isDailyAnswer: post.isDailyAnswer,
      dailyQuestionText: post.dailyQuestionText,
      allowDirectChat: post.allowDirectChat,
      authorOnline: onlineRefs.has(post.authorRef),
      isMine,
      hasShunlamByMe: Boolean(viewerAuthorRef && post.shunlamBy.has(viewerAuthorRef)),
      // Private "শুনলাম" count is strictly visible ONLY to the post author
      ...isMine ? { shunlamCount: post.shunlamBy.size } : {}
    };
  }
  listPosts(options) {
    const now = options.now ?? Date.now();
    this.rollDayIfNeeded(now);
    this.pruneExpired(now);
    const q = (options.query || "").trim().toLowerCase().slice(0, 80);
    const onlineRefs = options.onlineRefs ?? /* @__PURE__ */ new Set();
    const results = [];
    for (const post of this.posts.values()) {
      if (post.hidden) continue;
      if (typeof options.beforeTs === "number" && post.createdAt >= options.beforeTs) continue;
      if (options.filter === "daily" && !post.isDailyAnswer) continue;
      if (options.filter === "mine" && post.authorRef !== options.viewerAuthorRef) continue;
      if (q && !post.text.toLowerCase().includes(q) && !(post.dailyQuestionText || "").toLowerCase().includes(q)) {
        continue;
      }
      results.push(post);
    }
    results.sort((a, b) => b.createdAt - a.createdAt);
    const maxItems = Math.min(
      FEED_MAX_PAGE_SIZE,
      Math.max(1, options.limit ?? FEED_MAX_PAGE_SIZE)
    );
    return results.slice(0, maxItems).map((p) => this.toPublicPost(p, options.viewerAuthorRef, onlineRefs));
  }
  getMediaEntry(filename, now = Date.now()) {
    this.pruneExpired(now);
    return this.mediaStore.get(filename, now);
  }
  toggleShunlam(postId, reactorRef, now = Date.now()) {
    this.pruneExpired(now);
    const post = this.posts.get(postId);
    if (!post || post.hidden) {
      return { ok: false, status: 404, error: "\u09AA\u09CB\u09B8\u09CD\u099F\u099F\u09BF \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF \u09AC\u09BE \u09AE\u09C1\u099B\u09C7 \u0997\u09C7\u099B\u09C7\u0964" };
    }
    if (!reactorRef || reactorRef === "anon") {
      return { ok: false, status: 400, error: "Valid session key required." };
    }
    if (post.shunlamBy.has(reactorRef)) {
      post.shunlamBy.delete(reactorRef);
      return { ok: true, status: 200, active: false };
    }
    post.shunlamBy.add(reactorRef);
    return { ok: true, status: 200, active: true };
  }
  reportPost(postId, reporterIpHash, reason, details = "", now = Date.now()) {
    this.rollDayIfNeeded(now);
    this.pruneExpired(now);
    const post = this.posts.get(postId);
    if (!post) {
      return { ok: false, status: 404, error: "\u09AA\u09CB\u09B8\u09CD\u099F\u099F\u09BF \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" };
    }
    const cleanReason = (reason || "").trim().slice(0, 80);
    if (!cleanReason) {
      return { ok: false, status: 400, error: "Report reason is required." };
    }
    const alreadyReportedBySameIp = post.reportHashes.has(reporterIpHash);
    const reportId = `FRPT-${crypto3.randomBytes(5).toString("hex").toUpperCase()}`;
    if (!alreadyReportedBySameIp) {
      post.reportHashes.add(reporterIpHash);
      post.reports.push({
        id: reportId,
        reason: cleanReason,
        details: (details || "").trim().slice(0, 400),
        createdAt: now
      });
      this.reportsToday += 1;
    }
    let autoHidden = false;
    if (!post.hidden && post.reportHashes.size >= FEED_AUTO_HIDE_REPORTS) {
      post.hidden = true;
      this.hidesToday += 1;
      autoHidden = true;
    }
    return { ok: true, status: 201, reportId, autoHidden };
  }
  getPublicAliasCard(authorRef, onlineInfo, now = Date.now()) {
    this.rollDayIfNeeded(now);
    this.pruneExpired(now);
    let postsToday = 0;
    let latestPost = null;
    for (const post of this.posts.values()) {
      if (post.hidden) continue;
      if (post.authorRef === authorRef) {
        postsToday += 1;
        if (!latestPost || post.createdAt > latestPost.createdAt) {
          latestPost = post;
        }
      }
    }
    if (!latestPost && !onlineInfo?.online) return null;
    return {
      authorRef,
      alias: onlineInfo?.alias || latestPost?.alias || "\u09AC\u09C7\u09A8\u09BE\u09AE\u09C0",
      mood: onlineInfo?.mood ?? latestPost?.mood ?? "",
      postsToday,
      allowDirectChat: onlineInfo ? Boolean(onlineInfo.allowDirectChat) : Boolean(latestPost?.allowDirectChat),
      online: Boolean(onlineInfo?.online)
    };
  }
  listForAdmin(now = Date.now()) {
    this.pruneExpired(now);
    const rows = [];
    for (const post of this.posts.values()) {
      rows.push({
        id: post.id,
        alias: post.alias,
        text: post.text,
        hasImage: Boolean(post.imageDataUrl),
        createdAt: post.createdAt,
        expiresAt: post.expiresAt,
        hidden: post.hidden,
        reportCount: post.reportHashes.size,
        reports: [...post.reports]
      });
    }
    rows.sort((a, b) => {
      if (b.reportCount !== a.reportCount) return b.reportCount - a.reportCount;
      return b.createdAt - a.createdAt;
    });
    return rows;
  }
  applyAdminAction(postId, action, now = Date.now()) {
    this.rollDayIfNeeded(now);
    const post = this.posts.get(postId);
    if (!post) return { ok: false, status: 404, error: "Post not found." };
    if (action === "delete") {
      if (post.mediaFilename) this.mediaStore.delete(post.mediaFilename);
      this.posts.delete(postId);
      return { ok: true, status: 200 };
    }
    if (action === "hide") {
      if (!post.hidden) {
        post.hidden = true;
        this.hidesToday += 1;
      }
      return { ok: true, status: 200 };
    }
    if (action === "restore") {
      post.hidden = false;
      post.reportHashes.clear();
      return { ok: true, status: 200 };
    }
    return { ok: false, status: 400, error: "Unknown action." };
  }
  getMyShunlamTotal(authorRef, now = Date.now()) {
    this.pruneExpired(now);
    let total = 0;
    for (const post of this.posts.values()) {
      if (post.authorRef === authorRef) {
        total += post.shunlamBy.size;
      }
    }
    return total;
  }
  getAggregateStats(now = Date.now()) {
    this.rollDayIfNeeded(now);
    this.pruneExpired(now);
    return {
      postsToday: this.postsToday,
      reportsToday: this.reportsToday,
      hidesToday: this.hidesToday,
      feedVisitorsToday: this.visitorHashesToday.size
    };
  }
  pruneExpired(now = Date.now()) {
    let removed = 0;
    for (const [id, post] of this.posts.entries()) {
      if (now >= post.expiresAt) {
        if (post.mediaFilename) this.mediaStore.delete(post.mediaFilename);
        this.posts.delete(id);
        removed += 1;
      }
    }
    this.mediaStore.pruneExpired(now);
    const dayAgo = now - FEED_POST_TTL_MS;
    for (const [key, timestamps] of this.postRateBuckets.entries()) {
      const kept = timestamps.filter((t) => t > dayAgo);
      if (kept.length === 0) this.postRateBuckets.delete(key);
      else this.postRateBuckets.set(key, kept);
    }
    return removed;
  }
};

// server/matchmaking.ts
var AGE_INDEX = {
  "18-24": 0,
  "25-34": 1,
  "35-44": 2,
  "45+": 3
};
var MOOD_AFFINITY = {
  Happy: ["Happy", "Excited", "Curious", "Relaxed"],
  Sad: ["Thoughtful", "Lonely", "Relaxed", "Sad"],
  Bored: ["Curious", "Excited", "Bored", "Happy"],
  Curious: ["Curious", "Thoughtful", "Excited", "Happy"],
  Relaxed: ["Relaxed", "Thoughtful", "Happy", "Curious"],
  Excited: ["Excited", "Happy", "Curious", "Bored"],
  Thoughtful: ["Thoughtful", "Curious", "Relaxed", "Sad"],
  Lonely: ["Lonely", "Thoughtful", "Relaxed", "Sad"]
};
function getRelaxationStage(waitMs) {
  if (waitMs >= 2e4) return 3;
  if (waitMs >= 12e3) return 2;
  if (waitMs >= 8e3) return 1;
  return 0;
}
function sanitizePreferences(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.ageConfirmed18Plus !== true) return null;
  const validAges = ["18-24", "25-34", "35-44", "45+"];
  if (!validAges.includes(raw.ageBracket)) return null;
  const interests = Array.isArray(raw.interests) ? raw.interests.filter((i) => typeof i === "string").map((i) => i.trim().toLowerCase().slice(0, 24)).filter((i) => i.length > 0).slice(0, 6) : [];
  return {
    ...raw,
    countryCode: typeof raw.countryCode === "string" ? raw.countryCode.trim().toUpperCase().slice(0, 4) : "",
    region: typeof raw.region === "string" ? raw.region.trim().slice(0, 32) : "",
    interests
  };
}
function computeCompatibility(a, b, now = Date.now()) {
  if (a.connectionId === b.connectionId) {
    return { compatible: false, score: 0, reasons: [] };
  }
  if (a.clientToken === b.clientToken) {
    return { compatible: false, score: 0, reasons: [] };
  }
  if (a.blockedTokens.has(b.clientToken) || b.blockedTokens.has(a.clientToken)) {
    return { compatible: false, score: 0, reasons: [] };
  }
  const maxWaitMs = Math.max(now - a.joinedAt, now - b.joinedAt);
  const stage = getRelaxationStage(maxWaitMs);
  const reasons = [];
  let score = 0;
  const ageDiff = Math.abs(AGE_INDEX[a.preferences.ageBracket] - AGE_INDEX[b.preferences.ageBracket]);
  if (ageDiff === 0) {
    score += 25;
    reasons.push("Same age bracket");
  } else if (ageDiff === 1) {
    score += 17;
    reasons.push("Adjacent age bracket");
  } else if (stage >= 2 || a.preferences.matchingMode === "random_global" || b.preferences.matchingMode === "random_global") {
    score += 6;
  } else {
    return { compatible: false, score: 0, reasons: [] };
  }
  const langA = a.preferences.language;
  const langB = b.preferences.language;
  if (langA === langB) {
    score += 25;
    if (langA !== "Any language") reasons.push(`Shared language: ${langA}`);
  } else if (langA === "Any language" || langB === "Any language") {
    score += 18;
    reasons.push("Flexible language preference");
  } else if (langA === "\u09AC\u09BE\u0982\u09B2\u09BE" && langB === "Banglish" || langA === "Banglish" && langB === "\u09AC\u09BE\u0982\u09B2\u09BE") {
    score += 20;
    reasons.push("Compatible Bangla/Banglish");
  } else if (stage >= 2) {
    score += 5;
  } else {
    return { compatible: false, score: 0, reasons: [] };
  }
  if (a.preferences.mood === b.preferences.mood) {
    score += 18;
    reasons.push(`Matching mood: ${a.preferences.mood}`);
  } else if (MOOD_AFFINITY[a.preferences.mood]?.includes(b.preferences.mood) || MOOD_AFFINITY[b.preferences.mood]?.includes(a.preferences.mood)) {
    score += 12;
    reasons.push("Complementary mood");
  } else if (stage >= 1) {
    score += 5;
  }
  if (a.preferences.intention === b.preferences.intention) {
    score += 16;
    reasons.push(`Aligned goal: ${a.preferences.intention}`);
  } else if (a.preferences.intention === "Just listen" && b.preferences.intention === "Share experiences" || b.preferences.intention === "Just listen" && a.preferences.intention === "Share experiences") {
    score += 16;
    reasons.push("Listener & sharer match");
  } else if (a.preferences.matchingMode === b.preferences.matchingMode) {
    score += 10;
  }
  const locMatch = checkLocationPreference(a.preferences, b.preferences, stage);
  if (!locMatch.ok) {
    return { compatible: false, score: 0, reasons: [] };
  }
  score += locMatch.points;
  if (locMatch.reason) reasons.push(locMatch.reason);
  const sharedInterests = a.preferences.interests.filter(
    (item) => b.preferences.interests.includes(item)
  );
  if (sharedInterests.length > 0) {
    score += Math.min(24, sharedInterests.length * 8);
    reasons.push(`Shared interest: ${sharedInterests.slice(0, 3).join(", ")}`);
  }
  if (a.preferences.matchingMode === "same_interest" && sharedInterests.length === 0 && stage < 1) {
    return { compatible: false, score: 0, reasons: [] };
  }
  const minThreshold = stage === 0 ? 45 : stage === 1 ? 30 : stage === 2 ? 10 : 1;
  if (score < minThreshold) {
    return { compatible: false, score, reasons };
  }
  return { compatible: true, score: Math.min(100, score), reasons };
}
function checkLocationPreference(a, b, stage) {
  const needsCountry = (p) => (p.locationMode === "same_country" || p.locationMode === "manual_country") && p.countryCode;
  const needsRegion = (p) => p.locationMode === "same_region" && p.region;
  if (needsCountry(a) || needsCountry(b)) {
    const codeA = a.countryCode;
    const codeB = b.countryCode;
    if (codeA && codeB && codeA === codeB) {
      return { ok: true, points: 8, reason: `Country match (${codeA})` };
    }
    if (stage >= 2) {
      return { ok: true, points: 2 };
    }
    return { ok: false, points: 0 };
  }
  if (needsRegion(a) || needsRegion(b)) {
    if (a.region && b.region && a.region === b.region) {
      return { ok: true, points: 7, reason: `Region match (${a.region})` };
    }
    if (stage >= 2) {
      return { ok: true, points: 2 };
    }
    return { ok: false, points: 0 };
  }
  return { ok: true, points: 6 };
}
function buildPeerSummary(prefs) {
  const regionLabel = prefs.locationMode === "anywhere" ? "Global" : prefs.countryCode ? prefs.countryCode : prefs.region || "Global";
  return {
    ageBracket: prefs.ageBracket,
    mood: prefs.mood,
    feeling: prefs.feeling,
    intention: prefs.intention,
    language: prefs.language,
    interests: prefs.interests.slice(0, 6),
    regionLabel
  };
}
var MatchmakingEngine = class {
  constructor() {
    this.queue = /* @__PURE__ */ new Map();
    this.sessionBlocks = /* @__PURE__ */ new Map();
  }
  enqueue(participant) {
    const existingBlocks = this.sessionBlocks.get(participant.clientToken);
    if (existingBlocks) {
      for (const tok of existingBlocks) {
        participant.blockedTokens.add(tok);
      }
    }
    this.queue.set(participant.connectionId, participant);
  }
  dequeue(connectionId) {
    return this.queue.delete(connectionId);
  }
  updateMode(connectionId, matchingMode) {
    const item = this.queue.get(connectionId);
    if (!item) return false;
    item.preferences = { ...item.preferences, matchingMode };
    return true;
  }
  recordBlock(tokenA, tokenB) {
    if (!tokenA || !tokenB || tokenA === tokenB) return;
    if (!this.sessionBlocks.has(tokenA)) this.sessionBlocks.set(tokenA, /* @__PURE__ */ new Set());
    if (!this.sessionBlocks.has(tokenB)) this.sessionBlocks.set(tokenB, /* @__PURE__ */ new Set());
    this.sessionBlocks.get(tokenA).add(tokenB);
    this.sessionBlocks.get(tokenB).add(tokenA);
  }
  getQueueSize() {
    return this.queue.size;
  }
  getQueueSnapshot(connectionId, now = Date.now()) {
    const item = this.queue.get(connectionId);
    if (!item) return null;
    const waitMs = Math.max(0, now - item.joinedAt);
    const relaxationStage = getRelaxationStage(waitMs);
    let position = 1;
    for (const other of this.queue.values()) {
      if (other.joinedAt < item.joinedAt) position++;
    }
    const notes = {
      0: "Searching for high-compatibility match...",
      1: "Expanding mood & interest compatibility...",
      2: "Relaxing regional & language filters...",
      3: "Matching with any available compatible peer..."
    };
    return {
      position,
      queueSize: this.queue.size,
      waitMs,
      relaxationStage,
      note: notes[relaxationStage]
    };
  }
  findMatches(now = Date.now()) {
    const participants = Array.from(this.queue.values()).sort((a, b) => a.joinedAt - b.joinedAt);
    const matchedIds = /* @__PURE__ */ new Set();
    const results = [];
    for (let i = 0; i < participants.length; i++) {
      const a = participants[i];
      if (matchedIds.has(a.connectionId)) continue;
      let bestPartner = null;
      let bestScore = -1;
      let bestReasons = [];
      for (let j = i + 1; j < participants.length; j++) {
        const b = participants[j];
        if (matchedIds.has(b.connectionId)) continue;
        const evalResult = computeCompatibility(a, b, now);
        if (evalResult.compatible && evalResult.score > bestScore) {
          bestScore = evalResult.score;
          bestPartner = b;
          bestReasons = evalResult.reasons;
        }
      }
      if (bestPartner) {
        matchedIds.add(a.connectionId);
        matchedIds.add(bestPartner.connectionId);
        this.queue.delete(a.connectionId);
        this.queue.delete(bestPartner.connectionId);
        results.push({
          initiator: a,
          responder: bestPartner,
          score: bestScore,
          reasons: bestReasons
        });
      }
    }
    return results;
  }
  pruneStaleState(activeConnectionIds, maxBlockTokens = 5e3) {
    for (const connId of this.queue.keys()) {
      if (!activeConnectionIds.has(connId)) {
        this.queue.delete(connId);
      }
    }
    if (this.sessionBlocks.size > maxBlockTokens) {
      const overflow = this.sessionBlocks.size - maxBlockTokens;
      let removed = 0;
      for (const key of this.sessionBlocks.keys()) {
        this.sessionBlocks.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }
  clear() {
    this.queue.clear();
    this.sessionBlocks.clear();
  }
};

// server/presence.ts
var DEFAULT_PRESENCE_TTL_MS = 45e3;
function sanitizePresenceKey(raw, fallbackConnectionId) {
  if (typeof raw === "string") {
    const cleaned = raw.trim();
    if (/^[a-zA-Z0-9_-]{16,64}$/.test(cleaned)) {
      return cleaned;
    }
  }
  return `conn_${fallbackConnectionId}`;
}
var PresenceTracker = class {
  constructor(staleTimeoutMs = DEFAULT_PRESENCE_TTL_MS) {
    this.byConnection = /* @__PURE__ */ new Map();
    this.byPresenceKey = /* @__PURE__ */ new Map();
    this.activeCallRooms = /* @__PURE__ */ new Set();
    this.lastEmitted = null;
    this.staleTimeoutMs = staleTimeoutMs;
  }
  register(connectionId, rawPresenceKey, now = Date.now()) {
    const presenceKey = sanitizePresenceKey(rawPresenceKey, connectionId);
    const existing = this.byConnection.get(connectionId);
    if (existing) {
      if (existing.presenceKey === presenceKey) {
        existing.lastHeartbeatAt = now;
        return false;
      }
      this.removeFromKeyGroup(existing.presenceKey, connectionId);
      existing.presenceKey = presenceKey;
      existing.lastHeartbeatAt = now;
    } else {
      this.byConnection.set(connectionId, {
        connectionId,
        presenceKey,
        lastHeartbeatAt: now
      });
    }
    if (!this.byPresenceKey.has(presenceKey)) {
      this.byPresenceKey.set(presenceKey, /* @__PURE__ */ new Set());
    }
    this.byPresenceKey.get(presenceKey).add(connectionId);
    return true;
  }
  heartbeat(connectionId, now = Date.now()) {
    const rec = this.byConnection.get(connectionId);
    if (rec) {
      rec.lastHeartbeatAt = now;
    }
  }
  unregister(connectionId) {
    const rec = this.byConnection.get(connectionId);
    if (!rec) return false;
    this.byConnection.delete(connectionId);
    this.removeFromKeyGroup(rec.presenceKey, connectionId);
    return true;
  }
  setRoomCallActive(roomId, active) {
    if (!roomId) return false;
    if (active) {
      if (this.activeCallRooms.has(roomId)) return false;
      this.activeCallRooms.add(roomId);
      return true;
    }
    return this.activeCallRooms.delete(roomId);
  }
  clearRoom(roomId) {
    return this.activeCallRooms.delete(roomId);
  }
  collectStaleConnections(now = Date.now()) {
    const stale = [];
    for (const [connectionId, rec] of this.byConnection.entries()) {
      if (now - rec.lastHeartbeatAt > this.staleTimeoutMs) {
        stale.push(connectionId);
      }
    }
    return stale;
  }
  getOnlineCount() {
    return this.byPresenceKey.size;
  }
  getSocketCount() {
    return this.byConnection.size;
  }
  getActiveCallsCount() {
    return this.activeCallRooms.size;
  }
  computeStats(waitingCount, activeConversationsCount, now = Date.now()) {
    return {
      online: this.getOnlineCount(),
      waiting: Math.max(0, waitingCount),
      activeConversations: Math.max(0, activeConversationsCount),
      activeCalls: this.getActiveCallsCount(),
      updatedAt: now
    };
  }
  hasChanged(next) {
    if (!this.lastEmitted) return true;
    return this.lastEmitted.online !== next.online || this.lastEmitted.waiting !== next.waiting || this.lastEmitted.activeConversations !== next.activeConversations || this.lastEmitted.activeCalls !== next.activeCalls;
  }
  markEmitted(stats) {
    this.lastEmitted = { ...stats };
  }
  clear() {
    this.byConnection.clear();
    this.byPresenceKey.clear();
    this.activeCallRooms.clear();
    this.lastEmitted = null;
  }
  removeFromKeyGroup(presenceKey, connectionId) {
    const group = this.byPresenceKey.get(presenceKey);
    if (!group) return;
    group.delete(connectionId);
    if (group.size === 0) {
      this.byPresenceKey.delete(presenceKey);
    }
  }
};

// server/env.ts
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
var DEFAULT_STUN_URLS = [
  "stun:stun.l.google.com:19302",
  "stun:stun1.l.google.com:19302"
];
function cleanPlaceholder(value, placeholders) {
  if (!value) return void 0;
  const trimmed = value.trim();
  if (!trimmed) return void 0;
  if (placeholders.includes(trimmed)) return void 0;
  return trimmed;
}
function parseAndValidateEnv(env = process.env) {
  const warnings = [];
  const errors = [];
  const nodeEnv = (env.NODE_ENV || "development").trim();
  const isProduction = nodeEnv === "production";
  const rawPort = (env.PORT || "3000").trim();
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push("PORT must be an integer between 1 and 65535.");
  }
  let appUrl;
  const cleanedAppUrl = cleanPlaceholder(env.APP_URL, ["MY_APP_URL"]);
  if (cleanedAppUrl) {
    try {
      const parsed = new URL(cleanedAppUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        errors.push("APP_URL must start with http:// or https://.");
      } else {
        appUrl = parsed.origin;
      }
    } catch {
      errors.push("APP_URL must be a valid URL (for example https://your-service.onrender.com).");
    }
  }
  const allowedOrigins = [];
  const rawAllowed = (env.ALLOWED_ORIGINS || "").trim();
  if (rawAllowed.length > 0) {
    for (const part of rawAllowed.split(",")) {
      const entry = part.trim();
      if (!entry) continue;
      try {
        const parsed = new URL(entry);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          errors.push("Each entry in ALLOWED_ORIGINS must use http:// or https://.");
        } else {
          if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
            warnings.push("ALLOWED_ORIGINS entry had a path/query stripped to origin only.");
          }
          if (!allowedOrigins.includes(parsed.origin)) {
            allowedOrigins.push(parsed.origin);
          }
        }
      } catch {
        errors.push("Each entry in ALLOWED_ORIGINS must be a valid origin URL.");
      }
    }
  }
  const stunUrls = [];
  const rawStun = (env.STUN_URLS || "").trim();
  if (rawStun.length > 0) {
    for (const part of rawStun.split(",")) {
      const entry = part.trim();
      if (!entry) continue;
      if (!/^stuns?:/i.test(entry)) {
        errors.push("Each entry in STUN_URLS must start with stun: or stuns:.");
      } else {
        stunUrls.push(entry);
      }
    }
  }
  const resolvedStunUrls = stunUrls.length > 0 ? stunUrls : [...DEFAULT_STUN_URLS];
  const turnUrl = cleanPlaceholder(env.TURN_URL, []);
  let turnConfigured = false;
  let turnCredentialsComplete = false;
  if (turnUrl) {
    if (!/^turns?:/i.test(turnUrl)) {
      errors.push("TURN_URL must start with turn: or turns:.");
    } else {
      turnConfigured = true;
      const hasUser = Boolean(env.TURN_USERNAME && env.TURN_USERNAME.trim().length > 0);
      const hasCred = Boolean(env.TURN_CREDENTIAL && env.TURN_CREDENTIAL.trim().length > 0);
      turnCredentialsComplete = hasUser && hasCred;
      if (!turnCredentialsComplete) {
        warnings.push(
          "TURN_URL is set, but TURN_USERNAME and/or TURN_CREDENTIAL is missing. Most TURN relays will reject authentication."
        );
      }
    }
  }
  const redisUrlConfigured = Boolean(env.REDIS_URL && env.REDIS_URL.trim().length > 0);
  if (redisUrlConfigured) {
    warnings.push(
      "REDIS_URL is configured, but this release operates in single-instance volatile memory mode and does not connect to Redis."
    );
  }
  const rawRetention = (env.REPORT_RETENTION_HOURS || "24").trim();
  const parsedRetention = Number(rawRetention);
  let reportRetentionHours = 24;
  if (!Number.isFinite(parsedRetention) || parsedRetention < 1 || parsedRetention > 168) {
    errors.push("REPORT_RETENTION_HOURS must be a number between 1 and 168.");
  } else {
    reportRetentionHours = parsedRetention;
  }
  const rawHops = (env.TRUST_PROXY_HOPS ?? "1").trim();
  const trustProxyHops = Number(rawHops);
  if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
    errors.push("TRUST_PROXY_HOPS must be an integer between 0 and 5.");
  }
  const cfProxyEnabled = (env.CF_PROXY_ENABLED || "").trim().toLowerCase() === "true";
  if (cfProxyEnabled && trustProxyHops < 2) {
    warnings.push(
      "CF_PROXY_ENABLED is true while TRUST_PROXY_HOPS < 2. Behind Cloudflare + Render, set TRUST_PROXY_HOPS=2."
    );
  }
  const geminiConfigured = Boolean(cleanPlaceholder(env.GEMINI_API_KEY, ["MY_GEMINI_API_KEY"]));
  const rawAdminToken = cleanPlaceholder(env.ADMIN_TOKEN, []);
  let adminTokenConfigured = false;
  if (rawAdminToken) {
    const check = validateAdminTokenStrength(rawAdminToken);
    if (!check.ok) {
      errors.push(check.reason || "ADMIN_TOKEN is too weak.");
    } else {
      adminTokenConfigured = true;
    }
  } else if (isProduction) {
    errors.push("ADMIN_TOKEN is required in production (minimum 32 high-entropy characters).");
  } else {
    warnings.push(
      "ADMIN_TOKEN is not set in development. Admin moderation endpoints remain locked (HTTP 404)."
    );
  }
  if (isProduction) {
    if (!turnConfigured) {
      warnings.push(
        "TURN_URL is not configured. Running in STUN-only P2P + E2EE WebSocket fallback mode; Relay-Only IP privacy mode is unavailable."
      );
    }
    if (allowedOrigins.length === 0 && !appUrl) {
      warnings.push(
        "ALLOWED_ORIGINS and APP_URL are not set. Origin checks will match Host/X-Forwarded-Host headers only."
      );
    }
    if (env.NODE_ENV === "production" && !rawStun) {
    }
  }
  if (errors.length > 0) {
    throw new Error(`Invalid server configuration:
- ${errors.join("\n- ")}`);
  }
  return {
    nodeEnv,
    isProduction,
    port,
    appUrl,
    allowedOrigins,
    stunUrls: resolvedStunUrls,
    turnUrl,
    turnConfigured,
    turnCredentialsComplete,
    redisUrlConfigured,
    reportRetentionHours,
    trustProxyHops,
    cfProxyEnabled,
    buildTimestamp: (env.BUILD_TIMESTAMP || (/* @__PURE__ */ new Date()).toISOString()).trim(),
    geminiConfigured,
    adminTokenConfigured,
    warnings
  };
}
function normalizeIp(raw) {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate) return null;
  if (candidate.startsWith("::ffff:")) {
    const mapped = candidate.slice(7);
    if (net.isIP(mapped) === 4) {
      return mapped;
    }
  }
  return net.isIP(candidate) !== 0 ? candidate : null;
}
function extractTrustedClientIp(params) {
  if (params.cfProxyEnabled && params.cfConnectingIp) {
    const cfRaw = Array.isArray(params.cfConnectingIp) ? params.cfConnectingIp[0] : params.cfConnectingIp;
    const cfIp = normalizeIp(cfRaw);
    if (cfIp) return cfIp;
  }
  if (params.trustProxyHops > 0 && params.xForwardedFor) {
    const xffHeader = Array.isArray(params.xForwardedFor) ? params.xForwardedFor.join(",") : params.xForwardedFor;
    const parts = xffHeader.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) {
      const idx = Math.max(0, parts.length - params.trustProxyHops);
      const hopIp = normalizeIp(parts[idx]);
      if (hopIp) return hopIp;
    }
  }
  return normalizeIp(params.remoteAddress) || "unknown";
}
function resolveStaticDistDir(moduleDir, cwd = process.cwd()) {
  const candidates = [
    path.resolve(moduleDir, "dist"),
    path.resolve(moduleDir, "../dist"),
    path.resolve(cwd, "dist")
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return path.basename(moduleDir) === "dist-server" ? candidates[1] : candidates[0];
}

// server/signaling.ts
var MAX_SIGNAL_BYTES = 64 * 1024;
var MAX_RELAY_BYTES = 32 * 1024;
var RATE_LIMIT_WINDOW_MS = 1e4;
var RATE_LIMIT_MAX_MSGS = 80;
var ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1e3;
var HEARTBEAT_INTERVAL_MS = 2e4;
var STATS_BROADCAST_DEBOUNCE_MS = 250;
var RESUME_GRACE_MS = 3e4;
var REMATCH_WINDOW_MS = 6e4;
var SKIP_WINDOW_MS = 6e4;
var SKIP_FREE_LIMIT = 8;
var MAX_WS_CONNS_PER_IP = 8;
function buildIceServersFromEnv(env = process.env) {
  const stunRaw = (env.STUN_URLS || "").trim();
  const parsedStun = stunRaw ? stunRaw.split(",").map((s) => s.trim()).filter((s) => /^stuns?:/i.test(s)) : [];
  const stunUrls = parsedStun.length > 0 ? parsedStun : [...DEFAULT_STUN_URLS];
  const servers = [];
  if (stunUrls.length > 0) {
    servers.push({ urls: stunUrls });
  }
  const turnUrl = (env.TURN_URL || "").trim();
  if (turnUrl && /^turns?:/i.test(turnUrl)) {
    servers.push({
      urls: turnUrl,
      username: env.TURN_USERNAME?.trim() || void 0,
      credential: env.TURN_CREDENTIAL?.trim() || void 0
    });
  }
  return servers;
}
function isOriginAllowed(originHeader, hostHeader, allowedOriginsEnv, appUrlEnv) {
  if (!originHeader) return false;
  let parsedOrigin;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }
  if (allowedOriginsEnv && allowedOriginsEnv.trim().length > 0) {
    const allowed = allowedOriginsEnv.split(",").map((s) => s.trim()).filter(Boolean);
    if (allowed.includes(parsedOrigin.origin)) return true;
  }
  if (appUrlEnv && appUrlEnv.startsWith("http")) {
    try {
      const appUrl = new URL(appUrlEnv);
      if (appUrl.origin === parsedOrigin.origin) return true;
    } catch {
    }
  }
  if (hostHeader) {
    const cleanHost = hostHeader.split(",")[0].trim();
    if (parsedOrigin.host === cleanHost) return true;
    if ((cleanHost.startsWith("localhost") || cleanHost.startsWith("127.0.0.1") || cleanHost.startsWith("0.0.0.0")) && (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1")) {
      return true;
    }
  }
  return false;
}
var SignalingService = class {
  constructor(reportRetentionHours = Number(process.env.REPORT_RETENTION_HOURS || "24"), options) {
    this.matchmaking = new MatchmakingEngine();
    this.presence = new PresenceTracker();
    this.connections = /* @__PURE__ */ new Map();
    this.rooms = /* @__PURE__ */ new Map();
    this.pendingResumes = /* @__PURE__ */ new Map();
    this.pendingRematches = /* @__PURE__ */ new Map();
    this.pendingHandoffs = /* @__PURE__ */ new Map();
    this.reports = /* @__PURE__ */ new Map();
    this.ipRateLimits = /* @__PURE__ */ new Map();
    this.skipHistoryByIp = /* @__PURE__ */ new Map();
    this.processSalt = crypto4.randomBytes(32);
    this.startedAt = Date.now();
    this.lastRestartAt = new Date(this.startedAt).toISOString();
    this.totalVisits = 0;
    this.totalMatches = 0;
    this.totalMessages = 0;
    this.peakOnline = 0;
    this.matchWaitBuckets = { lt5s: 0, "5to15s": 0, "15to60s": 0, gt60s: 0 };
    this.chatDurationBuckets = { lt1m: 0, "1to5m": 0, "5to15m": 0, gt15m: 0 };
    this.refCounters = { group: 0, fb: 0, wa: 0, other: 0 };
    this.totalSkips = 0;
    this.totalRoomEnds = 0;
    this.wss = null;
    this.matchLoopTimer = null;
    this.sweepTimer = null;
    this.heartbeatTimer = null;
    this.statsBroadcastTimer = null;
    this.durgo = options?.durgo ?? new DurgoGuard(this.processSalt);
    this.feedStore = options?.feedStore ?? new InMemoryFeedStore(this.processSalt);
    this.resumeGraceMs = options?.resumeGraceMs ?? RESUME_GRACE_MS;
    this.rematchWindowMs = options?.rematchWindowMs ?? REMATCH_WINDOW_MS;
    const safeHours = Number.isFinite(reportRetentionHours) && reportRetentionHours > 0 ? Math.min(reportRetentionHours, 168) : 24;
    this.reportRetentionMs = safeHours * 60 * 60 * 1e3;
  }
  getOnlineAuthorRefs() {
    const refs = /* @__PURE__ */ new Set();
    for (const conn of this.connections.values()) {
      if (conn.authorRef && conn.allowDirectChat && !conn.roomId) {
        refs.add(conn.authorRef);
      }
    }
    return refs;
  }
  getOnlineAuthorInfo(authorRef) {
    for (const conn of this.connections.values()) {
      if (conn.authorRef === authorRef) {
        return {
          online: !conn.roomId && conn.allowDirectChat,
          alias: conn.alias,
          mood: conn.mood,
          allowDirectChat: conn.allowDirectChat
        };
      }
    }
    return { online: false };
  }
  hashIp(rawIp) {
    return this.durgo.hashIp(rawIp);
  }
  attach(server) {
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_SIGNAL_BYTES
    });
    server.on("upgrade", (req, socket, head) => {
      const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      if (reqUrl.pathname !== "/ws") {
        socket.destroy();
        return;
      }
      const origin = req.headers.origin;
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      if (!isOriginAllowed(origin, host, process.env.ALLOWED_ORIGINS, process.env.APP_URL)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      const trustHopsRaw = Number(process.env.TRUST_PROXY_HOPS ?? "1");
      const trustProxyHops = Number.isInteger(trustHopsRaw) && trustHopsRaw >= 0 && trustHopsRaw <= 5 ? trustHopsRaw : 1;
      const cfProxyEnabled = (process.env.CF_PROXY_ENABLED || "").trim().toLowerCase() === "true";
      const rawIp = extractTrustedClientIp({
        cfConnectingIp: req.headers["cf-connecting-ip"],
        xForwardedFor: req.headers["x-forwarded-for"],
        remoteAddress: req.socket.remoteAddress,
        trustProxyHops,
        cfProxyEnabled
      });
      const ipHash = this.hashIp(rawIp);
      let activeForIp = 0;
      for (const conn of this.connections.values()) {
        if (conn.ipHash === ipHash) activeForIp += 1;
      }
      if (activeForIp >= MAX_WS_CONNS_PER_IP) {
        this.durgo.recordWsRateLimited();
        socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n");
        socket.destroy();
        return;
      }
      if (!this.checkRateLimit(this.ipRateLimits, ipHash, 120, 6e4)) {
        this.durgo.recordWsRateLimited();
        socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n");
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.handleConnection(ws, ipHash);
      });
    });
    this.matchLoopTimer = setInterval(() => this.runMatchCycle(), 1e3);
    this.sweepTimer = setInterval(() => this.sweepExpiredState(), 6e4);
    this.heartbeatTimer = setInterval(() => this.runHeartbeatSweep(), HEARTBEAT_INTERVAL_MS);
    return this.wss;
  }
  stop() {
    if (this.matchLoopTimer) {
      clearInterval(this.matchLoopTimer);
      this.matchLoopTimer = null;
    }
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.statsBroadcastTimer) {
      clearTimeout(this.statsBroadcastTimer);
      this.statsBroadcastTimer = null;
    }
    if (this.wss) {
      for (const conn of this.connections.values()) {
        try {
          if (conn.ws.readyState === WebSocket.OPEN) {
            conn.ws.close(1001, "Server shutting down");
          } else {
            conn.ws.terminate();
          }
        } catch {
        }
      }
      this.wss.close();
      this.wss = null;
    }
    for (const entry of this.pendingResumes.values()) {
      clearTimeout(entry.timer);
    }
    this.pendingResumes.clear();
    this.pendingRematches.clear();
    this.skipHistoryByIp.clear();
    this.matchmaking.clear();
    this.presence.clear();
    this.connections.clear();
    this.rooms.clear();
    this.ipRateLimits.clear();
    this.reports.clear();
  }
  getGlobalStats(now = Date.now()) {
    const stats = this.presence.computeStats(
      this.matchmaking.getQueueSize(),
      this.rooms.size,
      now
    );
    if (stats.online > this.peakOnline) {
      this.peakOnline = stats.online;
    }
    return stats;
  }
  getAggregateCounters(now = Date.now()) {
    const stats = this.getGlobalStats(now);
    if (stats.online > this.peakOnline) {
      this.peakOnline = stats.online;
    }
    return {
      totalVisits: this.totalVisits,
      totalMatches: this.totalMatches,
      totalMessages: this.totalMessages,
      peakOnline: this.peakOnline,
      uptimeSec: Math.round((now - this.startedAt) / 1e3)
    };
  }
  recordWaitBucket(waitMs) {
    const sec = Math.max(0, waitMs / 1e3);
    if (sec < 5) this.matchWaitBuckets.lt5s += 1;
    else if (sec < 15) this.matchWaitBuckets["5to15s"] += 1;
    else if (sec < 60) this.matchWaitBuckets["15to60s"] += 1;
    else this.matchWaitBuckets.gt60s += 1;
  }
  recordChatDurationBucket(durationMs) {
    const sec = Math.max(0, durationMs / 1e3);
    if (sec < 60) this.chatDurationBuckets.lt1m += 1;
    else if (sec < 300) this.chatDurationBuckets["1to5m"] += 1;
    else if (sec < 900) this.chatDurationBuckets["5to15m"] += 1;
    else this.chatDurationBuckets.gt15m += 1;
  }
  getSkipRate() {
    if (this.totalRoomEnds <= 0) return 0;
    return Math.round(this.totalSkips / this.totalRoomEnds * 1e3) / 1e3;
  }
  broadcastServerRestarting(graceSec = 5) {
    const payload = {
      type: "session:server_restarting",
      graceSec,
      messageBn: "\u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u0986\u09AA\u09A1\u09C7\u099F \u09B9\u099A\u09CD\u099B\u09C7 \u2014 \u0995\u09AF\u09BC\u09C7\u0995 \u09B8\u09C7\u0995\u09C7\u09A8\u09CD\u09A1\u09C7 \u0986\u09AC\u09BE\u09B0 \u099A\u09BE\u09B2\u09C1 \u09B9\u09AC\u09C7\u0964",
      messageEn: "Server is restarting for an update \u2014 back in a few seconds."
    };
    const frame = JSON.stringify(payload);
    let sent = 0;
    for (const conn of this.connections.values()) {
      if (conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.send(frame);
        sent += 1;
      }
    }
    return sent;
  }
  getOperationalHealth(now = Date.now()) {
    const turnUrl = (process.env.TURN_URL || "").trim();
    const turnConfigured = Boolean(turnUrl && /^turns?:/i.test(turnUrl));
    const redisConfigured = Boolean(process.env.REDIS_URL && process.env.REDIS_URL.trim().length > 0);
    return {
      websocket: this.wss ? "ok" : "stopped",
      matchmaking: "ok",
      turn: turnConfigured ? "configured" : "unconfigured",
      redis: redisConfigured ? "configured_unused_single_instance" : "disabled_single_instance",
      aggregates: this.getGlobalStats(now),
      counters: this.getAggregateCounters(now),
      matchWaitBuckets: { ...this.matchWaitBuckets },
      chatDurationBuckets: { ...this.chatDurationBuckets },
      skipRate: this.getSkipRate(),
      refCounters: { ...this.refCounters },
      lastRestartAt: this.lastRestartAt,
      addaActive: getDhakaAddaStatus(now).isActive,
      security: this.durgo.getSecurityCounters()
    };
  }
  scheduleStatsBroadcast(force = false) {
    if (this.statsBroadcastTimer) return;
    this.statsBroadcastTimer = setTimeout(() => {
      this.statsBroadcastTimer = null;
      const stats = this.getGlobalStats();
      if (!force && !this.presence.hasChanged(stats)) return;
      this.presence.markEmitted(stats);
      const frame = JSON.stringify({ type: "presence:stats", stats });
      for (const conn of this.connections.values()) {
        if (conn.ws.readyState === WebSocket.OPEN) {
          conn.ws.send(frame);
        }
      }
    }, STATS_BROADCAST_DEBOUNCE_MS);
  }
  runHeartbeatSweep() {
    const now = Date.now();
    for (const conn of Array.from(this.connections.values())) {
      if (!conn.isAlive) {
        conn.ws.terminate();
        this.cleanupConnection(conn.id, "peer_disconnected");
        continue;
      }
      conn.isAlive = false;
      if (conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.ping();
      }
    }
    const staleIds = this.presence.collectStaleConnections(now);
    for (const staleId of staleIds) {
      const conn = this.connections.get(staleId);
      if (conn) {
        conn.ws.terminate();
      }
      this.cleanupConnection(staleId, "timeout");
    }
  }
  checkRateLimit(bucketMap, key, maxCount, windowMs) {
    const now = Date.now();
    const arr = (bucketMap.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= maxCount) {
      bucketMap.set(key, arr);
      return false;
    }
    arr.push(now);
    bucketMap.set(key, arr);
    return true;
  }
  handleConnection(ws, ipHash) {
    const connectionId = crypto4.randomUUID();
    const ctx = {
      id: connectionId,
      ws,
      clientToken: "",
      roomId: null,
      ipHash,
      msgTimestamps: [],
      lastSeenSeq: -1,
      isAlive: true,
      refCounted: false,
      authorRef: "",
      alias: "\u09AC\u09C7\u09A8\u09BE\u09AE\u09C0",
      mood: "",
      allowDirectChat: true
    };
    this.connections.set(connectionId, ctx);
    this.presence.register(connectionId);
    this.totalVisits += 1;
    const initialStats = this.getGlobalStats();
    this.send(ws, {
      type: "hello",
      connectionId,
      iceServers: buildIceServersFromEnv(),
      serverTime: Date.now(),
      stats: initialStats
    });
    this.scheduleStatsBroadcast();
    ws.on("pong", () => {
      ctx.isAlive = true;
      this.presence.heartbeat(connectionId);
    });
    ws.on("message", (rawData) => {
      const text = typeof rawData === "string" ? rawData : rawData.toString("utf8");
      if (Buffer.byteLength(text, "utf8") > MAX_SIGNAL_BYTES) {
        this.durgo.recordBlockedPayload();
        this.send(ws, { type: "error", code: "PAYLOAD_TOO_LARGE", message: "Signaling payload too large." });
        return;
      }
      const now = Date.now();
      ctx.msgTimestamps = ctx.msgTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
      if (ctx.msgTimestamps.length >= RATE_LIMIT_MAX_MSGS) {
        this.durgo.recordWsRateLimited();
        this.send(ws, { type: "error", code: "RATE_LIMITED", message: "Too many signaling messages." });
        return;
      }
      ctx.msgTimestamps.push(now);
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        this.durgo.recordBlockedPayload();
        this.send(ws, { type: "error", code: "INVALID_JSON", message: "Invalid signaling message." });
        return;
      }
      if (!msg || typeof msg !== "object" || hasDangerousObjectKeys(msg)) {
        this.durgo.recordBlockedPayload();
        this.send(ws, { type: "error", code: "INVALID_PAYLOAD", message: "Invalid signaling message." });
        return;
      }
      this.handleClientMessage(ctx, msg);
    });
    ws.on("close", () => {
      this.cleanupConnection(connectionId, "peer_disconnected");
    });
    ws.on("error", () => {
      this.cleanupConnection(connectionId, "peer_disconnected");
    });
  }
  handleClientMessage(ctx, msg) {
    if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;
    ctx.isAlive = true;
    this.presence.heartbeat(ctx.id);
    switch (msg.type) {
      case "ping": {
        this.send(ctx.ws, { type: "pong", ts: typeof msg.ts === "number" ? msg.ts : Date.now() });
        break;
      }
      case "presence:register": {
        this.presence.register(ctx.id, msg.presenceKey);
        if (typeof msg.authorKey === "string" && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.authorKey)) {
          ctx.authorRef = this.feedStore.deriveAuthorRef(msg.authorKey);
        }
        if (typeof msg.alias === "string") {
          ctx.alias = sanitizeAlias(msg.alias);
        }
        if (typeof msg.mood === "string") {
          ctx.mood = sanitizeMoodLine(msg.mood);
        }
        if (typeof msg.allowDirectChat === "boolean") {
          ctx.allowDirectChat = msg.allowDirectChat;
        }
        if (!ctx.refCounted) {
          ctx.refCounted = true;
          if (msg.ref === "group" || msg.ref === "fb" || msg.ref === "wa") {
            this.refCounters[msg.ref] += 1;
          } else {
            this.refCounters.other += 1;
          }
        }
        this.send(ctx.ws, { type: "presence:stats", stats: this.getGlobalStats() });
        this.scheduleStatsBroadcast();
        break;
      }
      case "identity:update": {
        if (typeof msg.authorKey === "string" && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.authorKey)) {
          ctx.authorRef = this.feedStore.deriveAuthorRef(msg.authorKey);
        }
        ctx.alias = sanitizeAlias(msg.alias);
        ctx.mood = sanitizeMoodLine(msg.mood);
        ctx.allowDirectChat = Boolean(msg.allowDirectChat);
        break;
      }
      case "chat_handoff:request": {
        const handoffId = `hof_${crypto4.randomBytes(6).toString("hex")}`;
        const prefs = sanitizePreferences(msg.preferences);
        if (!prefs) {
          this.send(ctx.ws, { type: "chat_handoff:status", handoffId, status: "offline" });
          return;
        }
        const clientToken = typeof msg.clientToken === "string" && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.clientToken) ? msg.clientToken : crypto4.randomUUID();
        ctx.clientToken = clientToken;
        const targetConn = Array.from(this.connections.values()).find(
          (c) => c.id !== ctx.id && c.authorRef === msg.targetAuthorRef && c.allowDirectChat && !c.roomId
        );
        if (!targetConn) {
          this.send(ctx.ws, { type: "chat_handoff:status", handoffId, status: "offline" });
          return;
        }
        const expiresAt = Date.now() + 45e3;
        this.pendingHandoffs.set(handoffId, {
          handoffId,
          fromConnId: ctx.id,
          toConnId: targetConn.id,
          fromPreferences: prefs,
          fromClientToken: clientToken,
          expiresAt
        });
        this.send(ctx.ws, { type: "chat_handoff:status", handoffId, status: "sent" });
        this.send(targetConn.ws, {
          type: "chat_handoff:incoming",
          handoffId,
          fromAlias: ctx.alias || "\u09AC\u09C7\u09A8\u09BE\u09AE\u09C0",
          fromMood: ctx.mood || "",
          expiresAt
        });
        break;
      }
      case "chat_handoff:respond": {
        const entry = this.pendingHandoffs.get(msg.handoffId);
        if (!entry || Date.now() >= entry.expiresAt || entry.toConnId !== ctx.id) {
          this.pendingHandoffs.delete(msg.handoffId);
          this.send(ctx.ws, { type: "chat_handoff:status", handoffId: msg.handoffId, status: "expired" });
          return;
        }
        this.pendingHandoffs.delete(msg.handoffId);
        const fromConn = this.connections.get(entry.fromConnId);
        if (!fromConn || fromConn.roomId || ctx.roomId) {
          this.send(ctx.ws, { type: "chat_handoff:status", handoffId: msg.handoffId, status: "offline" });
          return;
        }
        if (!msg.accept) {
          this.send(fromConn.ws, { type: "chat_handoff:status", handoffId: msg.handoffId, status: "declined" });
          return;
        }
        const responderPrefs = msg.preferences && sanitizePreferences(msg.preferences) || entry.fromPreferences;
        const responderToken = typeof msg.clientToken === "string" && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.clientToken) ? msg.clientToken : crypto4.randomUUID();
        ctx.clientToken = responderToken;
        this.matchmaking.dequeue(fromConn.id);
        this.matchmaking.dequeue(ctx.id);
        const roomId = crypto4.randomUUID();
        const resumeTokenA = crypto4.randomBytes(16).toString("hex");
        const resumeTokenB = crypto4.randomBytes(16).toString("hex");
        fromConn.roomId = roomId;
        ctx.roomId = roomId;
        fromConn.lastSeenSeq = -1;
        ctx.lastSeenSeq = -1;
        this.rooms.set(roomId, {
          roomId,
          participants: [fromConn.id, ctx.id],
          clientTokens: [entry.fromClientToken, responderToken],
          preferences: [entry.fromPreferences, responderPrefs],
          resumeTokens: [resumeTokenA, resumeTokenB],
          createdAt: Date.now(),
          lastActivityAt: Date.now()
        });
        this.totalMatches += 1;
        this.send(fromConn.ws, {
          type: "match:found",
          roomId,
          role: "initiator",
          peerSummary: buildPeerSummary(responderPrefs),
          peerAlias: ctx.alias,
          peerMood: ctx.mood,
          compatibilityScore: 100,
          compatibilityReasons: ["\u099B\u09BE\u09AF\u09BC\u09BE \u09A5\u09C7\u0995\u09C7 \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0986\u09A1\u09CD\u09A1\u09BE"],
          peerAnonToken: responderToken,
          resumeToken: resumeTokenA
        });
        this.send(ctx.ws, {
          type: "match:found",
          roomId,
          role: "responder",
          peerSummary: buildPeerSummary(entry.fromPreferences),
          peerAlias: fromConn.alias,
          peerMood: fromConn.mood,
          compatibilityScore: 100,
          compatibilityReasons: ["\u099B\u09BE\u09AF\u09BC\u09BE \u09A5\u09C7\u0995\u09C7 \u09B8\u09B0\u09BE\u09B8\u09B0\u09BF \u0986\u09A1\u09CD\u09A1\u09BE"],
          peerAnonToken: entry.fromClientToken,
          resumeToken: resumeTokenB
        });
        this.scheduleStatsBroadcast();
        break;
      }
      case "session:call_state": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) return;
        const changed = this.presence.setRoomCallActive(msg.roomId, Boolean(msg.active));
        if (changed) {
          this.scheduleStatsBroadcast();
        }
        break;
      }
      case "queue:join": {
        if (ctx.roomId) {
          this.terminateRoom(ctx.roomId, ctx.id, "peer_left");
        }
        const skipCheck = this.checkSkipCooldown(ctx.ipHash);
        if (!skipCheck.allowed) {
          this.send(ctx.ws, {
            type: "error",
            code: "SKIP_RATE_LIMITED",
            message: `Too many rapid match skips. Please wait ${skipCheck.cooldownSec}s.`,
            cooldownSec: skipCheck.cooldownSec
          });
          return;
        }
        const prefs = sanitizePreferences(msg.preferences);
        if (!prefs) {
          this.send(ctx.ws, {
            type: "error",
            code: "INVALID_PREFERENCES",
            message: "Valid 18+ confirmation and preferences are required."
          });
          return;
        }
        const clientToken = typeof msg.clientToken === "string" && /^[a-zA-Z0-9_-]{12,64}$/.test(msg.clientToken) ? msg.clientToken : crypto4.randomUUID();
        ctx.clientToken = clientToken;
        const blocked = new Set(
          Array.isArray(msg.blockedTokens) ? msg.blockedTokens.filter((t) => typeof t === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(t)).slice(0, 100) : []
        );
        this.matchmaking.enqueue({
          connectionId: ctx.id,
          clientToken,
          preferences: prefs,
          blockedTokens: blocked,
          joinedAt: Date.now()
        });
        this.runMatchCycle();
        const status = this.matchmaking.getQueueSnapshot(ctx.id);
        if (status) {
          this.send(ctx.ws, { type: "queue:status", ...status });
        }
        this.scheduleStatsBroadcast();
        break;
      }
      case "queue:cancel": {
        if (this.matchmaking.dequeue(ctx.id)) {
          this.scheduleStatsBroadcast();
        }
        break;
      }
      case "queue:mode": {
        if (typeof msg.matchingMode === "string") {
          this.matchmaking.updateMode(ctx.id, msg.matchingMode);
          const status = this.matchmaking.getQueueSnapshot(ctx.id);
          if (status) {
            this.send(ctx.ws, { type: "queue:status", ...status });
          }
        }
        break;
      }
      case "session:counter_msg": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) return;
        if (this.checkRateLimit(this.ipRateLimits, `msgcnt:${ctx.id}`, 40, 1e4)) {
          this.totalMessages += 1;
        }
        break;
      }
      case "session:resume": {
        this.handleSessionResume(ctx, msg.roomId, msg.resumeToken);
        break;
      }
      case "session:rematch_request": {
        this.handleRematchRequest(ctx, msg.rematchId, msg.rematchToken);
        break;
      }
      case "signal:ecdh": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) {
          this.send(ctx.ws, {
            type: "error",
            code: "UNAUTHORIZED_ROOM",
            message: "Not authorized for this signaling room."
          });
          return;
        }
        const jwk = msg.publicKeyJwk;
        if (!jwk || typeof jwk !== "object" || jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.x !== "string" || typeof jwk.y !== "string") {
          this.send(ctx.ws, {
            type: "error",
            code: "INVALID_ECDH_KEY",
            message: "Invalid ECDH P-256 public key payload."
          });
          return;
        }
        this.send(peer.ws, msg);
        break;
      }
      case "signal:offer":
      case "signal:answer":
      case "signal:ice": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) {
          this.send(ctx.ws, {
            type: "error",
            code: "UNAUTHORIZED_ROOM",
            message: "Not authorized for this signaling room."
          });
          return;
        }
        this.send(peer.ws, msg);
        break;
      }
      case "signal:relay_envelope": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (!peer) {
          this.send(ctx.ws, {
            type: "error",
            code: "UNAUTHORIZED_ROOM",
            message: "Not authorized for this signaling room."
          });
          return;
        }
        const validChannel = msg.channel === "text" || msg.channel === "media" || msg.channel === "game";
        if (!validChannel || typeof msg.ciphertext !== "string" || typeof msg.iv !== "string" || msg.iv.length < 8 || msg.iv.length > 64 || msg.ciphertext.length < 16 || msg.ciphertext.length > MAX_RELAY_BYTES) {
          this.send(ctx.ws, {
            type: "error",
            code: "INVALID_RELAY_ENVELOPE",
            message: "Relay envelope invalid or oversized."
          });
          return;
        }
        if (typeof msg.seq !== "number" || !Number.isInteger(msg.seq) || msg.seq < 1) {
          this.send(ctx.ws, {
            type: "error",
            code: "INVALID_RELAY_SEQ",
            message: "Relay envelope sequence number is required."
          });
          return;
        }
        if (msg.seq <= ctx.lastSeenSeq) {
          this.send(ctx.ws, {
            type: "error",
            code: "REPLAY_DETECTED",
            message: "Out-of-order or replayed envelope rejected."
          });
          return;
        }
        ctx.lastSeenSeq = msg.seq;
        if (msg.channel === "text") {
          this.totalMessages += 1;
        }
        this.send(peer.ws, msg);
        break;
      }
      case "session:block": {
        const peer = this.getVerifiedPeer(ctx, msg.roomId);
        if (peer && ctx.clientToken && peer.clientToken) {
          this.matchmaking.recordBlock(ctx.clientToken, peer.clientToken);
        }
        if (ctx.roomId) {
          this.terminateRoom(ctx.roomId, ctx.id, "blocked");
        }
        break;
      }
      case "session:leave": {
        if (!ctx.roomId || ctx.roomId !== msg.roomId) return;
        const reason = msg.reason === "panic" ? "panic" : msg.reason === "block" ? "blocked" : "peer_left";
        if (reason === "blocked") {
          const peer = this.getVerifiedPeer(ctx, msg.roomId);
          if (peer && ctx.clientToken && peer.clientToken) {
            this.matchmaking.recordBlock(ctx.clientToken, peer.clientToken);
          }
        }
        const allowRematch = msg.reason === "leave" || msg.reason === "next";
        this.terminateRoom(ctx.roomId, ctx.id, reason, allowRematch, msg.reason === "next");
        break;
      }
    }
  }
  getVerifiedPeer(ctx, roomId) {
    if (!roomId || ctx.roomId !== roomId) return null;
    const room = this.rooms.get(roomId);
    if (!room) return null;
    if (!room.participants.includes(ctx.id)) return null;
    room.lastActivityAt = Date.now();
    const peerId = room.participants[0] === ctx.id ? room.participants[1] : room.participants[0];
    return this.connections.get(peerId) || null;
  }
  runMatchCycle() {
    const now = Date.now();
    const matches = this.matchmaking.findMatches(now);
    for (const m of matches) {
      const connA = this.connections.get(m.initiator.connectionId);
      const connB = this.connections.get(m.responder.connectionId);
      if (!connA || !connB) continue;
      const roomId = crypto4.randomUUID();
      const resumeTokenA = crypto4.randomBytes(16).toString("hex");
      const resumeTokenB = crypto4.randomBytes(16).toString("hex");
      connA.roomId = roomId;
      connB.roomId = roomId;
      connA.lastSeenSeq = -1;
      connB.lastSeenSeq = -1;
      this.rooms.set(roomId, {
        roomId,
        participants: [connA.id, connB.id],
        clientTokens: [m.initiator.clientToken, m.responder.clientToken],
        preferences: [m.initiator.preferences, m.responder.preferences],
        resumeTokens: [resumeTokenA, resumeTokenB],
        createdAt: now,
        lastActivityAt: now
      });
      this.totalMatches += 1;
      this.recordWaitBucket(now - m.initiator.joinedAt);
      this.recordWaitBucket(now - m.responder.joinedAt);
      this.send(connA.ws, {
        type: "match:found",
        roomId,
        role: "initiator",
        peerSummary: buildPeerSummary(m.responder.preferences),
        peerAlias: connB.alias,
        peerMood: connB.mood,
        compatibilityScore: m.score,
        compatibilityReasons: m.reasons,
        peerAnonToken: m.responder.clientToken,
        resumeToken: resumeTokenA
      });
      this.send(connB.ws, {
        type: "match:found",
        roomId,
        role: "responder",
        peerSummary: buildPeerSummary(m.initiator.preferences),
        peerAlias: connA.alias,
        peerMood: connA.mood,
        compatibilityScore: m.score,
        compatibilityReasons: m.reasons,
        peerAnonToken: m.initiator.clientToken,
        resumeToken: resumeTokenB
      });
    }
    if (matches.length > 0) {
      this.scheduleStatsBroadcast();
    }
    for (const conn of this.connections.values()) {
      if (!conn.roomId) {
        const status = this.matchmaking.getQueueSnapshot(conn.id, now);
        if (status) {
          this.send(conn.ws, { type: "queue:status", ...status });
        }
      }
    }
  }
  checkSkipCooldown(ipHash, now = Date.now()) {
    let record = this.skipHistoryByIp.get(ipHash);
    if (!record) {
      record = { timestamps: [], cooldownUntil: 0, strikes: 0 };
      this.skipHistoryByIp.set(ipHash, record);
    }
    if (now < record.cooldownUntil) {
      return { allowed: false, cooldownSec: Math.ceil((record.cooldownUntil - now) / 1e3) };
    }
    record.timestamps = record.timestamps.filter((t) => now - t < SKIP_WINDOW_MS);
    if (record.timestamps.length >= SKIP_FREE_LIMIT) {
      record.strikes += 1;
      const cooldownSec = Math.min(30, 5 * Math.pow(2, record.strikes - 1));
      record.cooldownUntil = now + cooldownSec * 1e3;
      return { allowed: false, cooldownSec };
    }
    record.timestamps.push(now);
    return { allowed: true, cooldownSec: 0 };
  }
  handleSessionResume(ctx, roomId, resumeToken) {
    const pending = this.pendingResumes.get(roomId);
    if (!pending || Date.now() >= pending.expiresAt || pending.droppedResumeToken !== resumeToken) {
      this.send(ctx.ws, {
        type: "error",
        code: "RESUME_EXPIRED",
        message: "Previous session expired and could not be resumed."
      });
      return;
    }
    const stayingConn = this.connections.get(pending.stayingConnId);
    clearTimeout(pending.timer);
    this.pendingResumes.delete(roomId);
    if (!stayingConn) {
      this.send(ctx.ws, {
        type: "error",
        code: "RESUME_PEER_GONE",
        message: "The other person already left."
      });
      return;
    }
    const participants = ["", ""];
    const resumeTokens = ["", ""];
    participants[pending.stayingRoleIdx] = stayingConn.id;
    participants[pending.droppedRoleIdx] = ctx.id;
    resumeTokens[pending.stayingRoleIdx] = pending.stayingResumeToken;
    resumeTokens[pending.droppedRoleIdx] = pending.droppedResumeToken;
    ctx.roomId = roomId;
    ctx.clientToken = pending.clientTokens[pending.droppedRoleIdx];
    ctx.lastSeenSeq = -1;
    stayingConn.roomId = roomId;
    this.rooms.set(roomId, {
      roomId,
      participants,
      clientTokens: pending.clientTokens,
      preferences: pending.preferences,
      resumeTokens,
      createdAt: Date.now(),
      lastActivityAt: Date.now()
    });
    this.send(ctx.ws, { type: "session:resumed", roomId });
    this.send(stayingConn.ws, { type: "session:peer_resumed", roomId });
    this.scheduleStatsBroadcast();
  }
  handleRematchRequest(ctx, rematchId, rematchToken) {
    const entry = this.pendingRematches.get(rematchId);
    if (!entry || Date.now() >= entry.expiresAt) {
      this.pendingRematches.delete(rematchId);
      this.send(ctx.ws, { type: "session:rematch_status", rematchId, status: "expired" });
      return;
    }
    const peerIdx = entry.peers.findIndex((p) => p.token === rematchToken);
    if (peerIdx === -1) {
      this.send(ctx.ws, { type: "session:rematch_status", rematchId, status: "expired" });
      return;
    }
    const requester = entry.peers[peerIdx];
    const other = entry.peers[peerIdx === 0 ? 1 : 0];
    requester.requested = true;
    requester.connId = ctx.id;
    if (!other.requested) {
      this.send(ctx.ws, { type: "session:rematch_status", rematchId, status: "waiting" });
      return;
    }
    this.pendingRematches.delete(rematchId);
    const connA = this.connections.get(entry.peers[0].connId);
    const connB = this.connections.get(entry.peers[1].connId);
    if (!connA || !connB) {
      this.send(ctx.ws, { type: "session:rematch_status", rematchId, status: "expired" });
      return;
    }
    const roomId = crypto4.randomUUID();
    const resumeTokenA = crypto4.randomBytes(16).toString("hex");
    const resumeTokenB = crypto4.randomBytes(16).toString("hex");
    connA.roomId = roomId;
    connB.roomId = roomId;
    connA.lastSeenSeq = -1;
    connB.lastSeenSeq = -1;
    this.rooms.set(roomId, {
      roomId,
      participants: [connA.id, connB.id],
      clientTokens: [entry.peers[0].clientToken, entry.peers[1].clientToken],
      preferences: [entry.peers[0].preferences, entry.peers[1].preferences],
      resumeTokens: [resumeTokenA, resumeTokenB],
      createdAt: Date.now(),
      lastActivityAt: Date.now()
    });
    this.totalMatches += 1;
    this.send(connA.ws, {
      type: "match:found",
      roomId,
      role: "initiator",
      peerSummary: buildPeerSummary(entry.peers[1].preferences),
      compatibilityScore: 100,
      compatibilityReasons: ["Mutual rematch"],
      peerAnonToken: entry.peers[1].clientToken,
      resumeToken: resumeTokenA
    });
    this.send(connB.ws, {
      type: "match:found",
      roomId,
      role: "responder",
      peerSummary: buildPeerSummary(entry.peers[0].preferences),
      compatibilityScore: 100,
      compatibilityReasons: ["Mutual rematch"],
      peerAnonToken: entry.peers[0].clientToken,
      resumeToken: resumeTokenB
    });
    this.scheduleStatsBroadcast();
  }
  terminateRoom(roomId, actingConnId, reason, allowRematch = false, wasSkip = false) {
    const room = this.rooms.get(roomId);
    if (!room) {
      const pending = this.pendingResumes.get(roomId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingResumes.delete(roomId);
        const stayingConn = this.connections.get(pending.stayingConnId);
        if (stayingConn && stayingConn.id !== actingConnId) {
          stayingConn.roomId = null;
          stayingConn.lastSeenSeq = -1;
          this.send(stayingConn.ws, { type: "session:ended", roomId, reason });
        }
      }
      return;
    }
    this.rooms.delete(roomId);
    this.presence.clearRoom(roomId);
    this.recordChatDurationBucket(Date.now() - room.createdAt);
    this.totalRoomEnds += 1;
    if (wasSkip) {
      this.totalSkips += 1;
    }
    let rematchId;
    let rematchTokens;
    let rematchExpiresAt;
    if (allowRematch && reason === "peer_left" && room.preferences[0] && room.preferences[1]) {
      rematchId = crypto4.randomUUID();
      rematchTokens = [
        crypto4.randomBytes(16).toString("hex"),
        crypto4.randomBytes(16).toString("hex")
      ];
      rematchExpiresAt = Date.now() + this.rematchWindowMs;
      this.pendingRematches.set(rematchId, {
        rematchId,
        expiresAt: rematchExpiresAt,
        peers: [
          {
            connId: room.participants[0],
            clientToken: room.clientTokens[0],
            token: rematchTokens[0],
            preferences: room.preferences[0],
            requested: false
          },
          {
            connId: room.participants[1],
            clientToken: room.clientTokens[1],
            token: rematchTokens[1],
            preferences: room.preferences[1],
            requested: false
          }
        ]
      });
    }
    for (let i = 0; i < room.participants.length; i++) {
      const participantId = room.participants[i];
      const conn = this.connections.get(participantId);
      if (!conn) continue;
      conn.roomId = null;
      conn.lastSeenSeq = -1;
      if (participantId !== actingConnId) {
        this.send(conn.ws, {
          type: "session:ended",
          roomId,
          reason,
          ...rematchId && rematchTokens && rematchExpiresAt ? {
            rematchId,
            rematchToken: rematchTokens[i],
            rematchExpiresAt
          } : {}
        });
      } else if (rematchId && rematchTokens && rematchExpiresAt) {
        this.send(conn.ws, {
          type: "session:ended",
          roomId,
          reason,
          rematchId,
          rematchToken: rematchTokens[i],
          rematchExpiresAt
        });
      }
    }
    this.scheduleStatsBroadcast();
  }
  cleanupConnection(connectionId, reason) {
    this.matchmaking.dequeue(connectionId);
    const conn = this.connections.get(connectionId);
    if (conn?.roomId) {
      const room = this.rooms.get(conn.roomId);
      if (room && (reason === "peer_disconnected" || reason === "timeout")) {
        const droppedIdx = room.participants[0] === connectionId ? 0 : 1;
        const stayingIdx = droppedIdx === 0 ? 1 : 0;
        const stayingConn = this.connections.get(room.participants[stayingIdx]);
        this.rooms.delete(room.roomId);
        this.presence.clearRoom(room.roomId);
        if (stayingConn) {
          const heldRoomId = room.roomId;
          const timer = setTimeout(() => {
            const pending = this.pendingResumes.get(heldRoomId);
            if (!pending) return;
            this.pendingResumes.delete(heldRoomId);
            const peerStillHere = this.connections.get(pending.stayingConnId);
            if (peerStillHere) {
              peerStillHere.roomId = null;
              peerStillHere.lastSeenSeq = -1;
              this.send(peerStillHere.ws, {
                type: "session:ended",
                roomId: heldRoomId,
                reason: "peer_disconnected"
              });
            }
            this.scheduleStatsBroadcast();
          }, this.resumeGraceMs);
          timer.unref?.();
          this.pendingResumes.set(heldRoomId, {
            roomId: heldRoomId,
            stayingConnId: stayingConn.id,
            stayingRoleIdx: stayingIdx,
            droppedRoleIdx: droppedIdx,
            droppedResumeToken: room.resumeTokens[droppedIdx],
            stayingResumeToken: room.resumeTokens[stayingIdx],
            clientTokens: room.clientTokens,
            preferences: room.preferences,
            expiresAt: Date.now() + this.resumeGraceMs,
            timer
          });
          this.send(stayingConn.ws, {
            type: "session:peer_reconnecting",
            roomId: heldRoomId,
            graceSec: Math.round(this.resumeGraceMs / 1e3)
          });
        }
      } else {
        this.terminateRoom(conn.roomId, connectionId, reason);
      }
    }
    for (const [heldRoomId, pending] of this.pendingResumes.entries()) {
      if (pending.stayingConnId === connectionId) {
        clearTimeout(pending.timer);
        this.pendingResumes.delete(heldRoomId);
      }
    }
    this.presence.unregister(connectionId);
    this.connections.delete(connectionId);
    this.scheduleStatsBroadcast();
  }
  submitAbuseReport(input) {
    const ipHash = this.hashIp(input.ipRaw || "unknown");
    if (!this.checkRateLimit(this.ipRateLimits, `report:${ipHash}`, 10, 60 * 60 * 1e3)) {
      return { ok: false, error: "Too many reports submitted recently." };
    }
    const reason = (input.reason || "").trim().slice(0, 80);
    if (!reason) {
      return { ok: false, error: "Report reason is required." };
    }
    const details = (input.details || "").trim().slice(0, 1e3);
    const evidence = Array.isArray(input.selectedEvidence) ? input.selectedEvidence.slice(0, 10).map((item) => ({
      sender: item.sender === "peer" ? "peer" : "self",
      text: String(item.text || "").slice(0, 500),
      createdAt: Number(item.createdAt) || Date.now()
    })) : [];
    const now = Date.now();
    const reportId = `RPT-${crypto4.randomBytes(6).toString("hex").toUpperCase()}`;
    const expiresAt = now + this.reportRetentionMs;
    this.reports.set(reportId, {
      reportId,
      createdAt: now,
      expiresAt,
      reason,
      details,
      selectedEvidence: evidence,
      roomRefHash: input.roomId ? this.hashIp(input.roomId) : "none"
    });
    return { ok: true, reportId, expiresAt };
  }
  getReportCountForTests() {
    return this.reports.size;
  }
  sweepExpiredState() {
    const now = Date.now();
    for (const [id, rpt] of this.reports.entries()) {
      if (now >= rpt.expiresAt) {
        this.reports.delete(id);
      }
    }
    for (const [roomId, room] of this.rooms.entries()) {
      if (now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
        this.terminateRoom(roomId, "", "timeout");
      }
    }
    for (const [key, timestamps] of this.ipRateLimits.entries()) {
      const windowMs = key.startsWith("report:") ? 60 * 60 * 1e3 : 6e4;
      const active = timestamps.filter((t) => now - t < windowMs);
      if (active.length === 0) {
        this.ipRateLimits.delete(key);
      } else {
        this.ipRateLimits.set(key, active);
      }
    }
    for (const [id, rematch] of this.pendingRematches.entries()) {
      if (now >= rematch.expiresAt) {
        this.pendingRematches.delete(id);
      }
    }
    for (const [id, handoff] of this.pendingHandoffs.entries()) {
      if (now >= handoff.expiresAt) {
        this.pendingHandoffs.delete(id);
      }
    }
    this.feedStore.pruneExpired(now);
    this.durgo.pruneExpired(now);
    for (const [ipHash, rec] of this.skipHistoryByIp.entries()) {
      rec.timestamps = rec.timestamps.filter((t) => now - t < SKIP_WINDOW_MS);
      if (rec.timestamps.length === 0 && now >= rec.cooldownUntil) {
        this.skipHistoryByIp.delete(ipHash);
      }
    }
    this.matchmaking.pruneStaleState(new Set(this.connections.keys()));
  }
  send(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }
};

// src/core/sameSky.ts
var SAME_SKY_CITIES = [
  { id: "dhaka", cityBn: "\u09A2\u09BE\u0995\u09BE", cityInBn: "\u09A2\u09BE\u0995\u09BE\u09AF\u09BC", cityEn: "Dhaka", lat: 23.8103, lon: 90.4125 },
  { id: "chattogram", cityBn: "\u099A\u099F\u09CD\u099F\u0997\u09CD\u09B0\u09BE\u09AE", cityInBn: "\u099A\u099F\u09CD\u099F\u0997\u09CD\u09B0\u09BE\u09AE\u09C7", cityEn: "Chattogram", lat: 22.3569, lon: 91.7832 },
  { id: "sylhet", cityBn: "\u09B8\u09BF\u09B2\u09C7\u099F", cityInBn: "\u09B8\u09BF\u09B2\u09C7\u099F\u09C7", cityEn: "Sylhet", lat: 24.8949, lon: 91.8687 },
  { id: "rajshahi", cityBn: "\u09B0\u09BE\u099C\u09B6\u09BE\u09B9\u09C0", cityInBn: "\u09B0\u09BE\u099C\u09B6\u09BE\u09B9\u09C0\u09A4\u09C7", cityEn: "Rajshahi", lat: 24.3745, lon: 88.6042 },
  { id: "khulna", cityBn: "\u0996\u09C1\u09B2\u09A8\u09BE", cityInBn: "\u0996\u09C1\u09B2\u09A8\u09BE\u09AF\u09BC", cityEn: "Khulna", lat: 22.8456, lon: 89.5403 },
  { id: "barishal", cityBn: "\u09AC\u09B0\u09BF\u09B6\u09BE\u09B2", cityInBn: "\u09AC\u09B0\u09BF\u09B6\u09BE\u09B2\u09C7", cityEn: "Barishal", lat: 22.701, lon: 90.3535 },
  { id: "rangpur", cityBn: "\u09B0\u0982\u09AA\u09C1\u09B0", cityInBn: "\u09B0\u0982\u09AA\u09C1\u09B0\u09C7", cityEn: "Rangpur", lat: 25.7439, lon: 89.2752 },
  { id: "mymensingh", cityBn: "\u09AE\u09AF\u09BC\u09AE\u09A8\u09B8\u09BF\u0982\u09B9", cityInBn: "\u09AE\u09AF\u09BC\u09AE\u09A8\u09B8\u09BF\u0982\u09B9\u09C7", cityEn: "Mymensingh", lat: 24.7471, lon: 90.4203 },
  { id: "kolkata", cityBn: "\u0995\u09B2\u0995\u09BE\u09A4\u09BE", cityInBn: "\u0995\u09B2\u0995\u09BE\u09A4\u09BE\u09AF\u09BC", cityEn: "Kolkata", lat: 22.5726, lon: 88.3639 },
  { id: "london", cityBn: "\u09B2\u09A8\u09CD\u09A1\u09A8", cityInBn: "\u09B2\u09A8\u09CD\u09A1\u09A8\u09C7", cityEn: "London", lat: 51.5072, lon: -0.1276 },
  { id: "new_york", cityBn: "\u09A8\u09BF\u0989 \u0987\u09AF\u09BC\u09B0\u09CD\u0995", cityInBn: "\u09A8\u09BF\u0989 \u0987\u09AF\u09BC\u09B0\u09CD\u0995\u09C7", cityEn: "New York", lat: 40.7128, lon: -74.006 },
  { id: "dubai", cityBn: "\u09A6\u09C1\u09AC\u09BE\u0987", cityInBn: "\u09A6\u09C1\u09AC\u09BE\u0987\u09AF\u09BC\u09C7", cityEn: "Dubai", lat: 25.2048, lon: 55.2708 }
];
function findSkyCityById(cityId) {
  return SAME_SKY_CITIES.find((c) => c.id === cityId) ?? null;
}
function describeSkyFromWmo(code, isDay) {
  if (code === 0 || code === 1) {
    return isDay ? { labelBn: "\u09B0\u09CB\u09A6\u09C7\u09B2\u09BE \u0986\u0995\u09BE\u09B6", labelEn: "Clear sun", emoji: "\u2600\uFE0F" } : { labelBn: "\u099A\u09BE\u0981\u09A6 \u0986\u09B0 \u09A4\u09BE\u09B0\u09BE", labelEn: "Clear night", emoji: "\u{1F319}" };
  }
  if (code === 2 || code === 3) {
    return isDay ? { labelBn: "\u09AE\u09C7\u0998\u09B2\u09BE \u0986\u0995\u09BE\u09B6", labelEn: "Cloudy sky", emoji: "\u26C5" } : { labelBn: "\u09AE\u09C7\u0998\u09B2\u09BE \u09B0\u09BE\u09A4", labelEn: "Cloudy night", emoji: "\u2601\uFE0F" };
  }
  if (code === 45 || code === 48) {
    return { labelBn: "\u0995\u09C1\u09AF\u09BC\u09BE\u09B6\u09BE", labelEn: "Foggy sky", emoji: "\u{1F32B}\uFE0F" };
  }
  if (code >= 51 && code <= 67 || code >= 80 && code <= 82) {
    return { labelBn: "\u09AC\u09C3\u09B7\u09CD\u099F\u09BF", labelEn: "Rain", emoji: "\u{1F327}\uFE0F" };
  }
  if (code >= 71 && code <= 77) {
    return { labelBn: "\u09A4\u09C1\u09B7\u09BE\u09B0", labelEn: "Snow", emoji: "\u2744\uFE0F" };
  }
  if (code >= 95 && code <= 99) {
    return { labelBn: "\u099D\u09A1\u09BC-\u09AC\u09C3\u09B7\u09CD\u099F\u09BF", labelEn: "Storm", emoji: "\u26C8\uFE0F" };
  }
  return isDay ? { labelBn: "\u09B6\u09BE\u09A8\u09CD\u09A4 \u0986\u0995\u09BE\u09B6", labelEn: "Calm sky", emoji: "\u{1F324}\uFE0F" } : { labelBn: "\u09B6\u09BE\u09A8\u09CD\u09A4 \u09B0\u09BE\u09A4", labelEn: "Quiet night", emoji: "\u{1F30C}" };
}
function buildOfflineSkyPayload(city, nowHourUtc = (/* @__PURE__ */ new Date()).getUTCHours()) {
  const approxLocalHour = (nowHourUtc + Math.round(city.lon / 15) + 24) % 24;
  const isDay = approxLocalHour >= 6 && approxLocalHour < 18;
  const cond = isDay ? { labelBn: "\u09B6\u09BE\u09A8\u09CD\u09A4 \u0986\u0995\u09BE\u09B6", labelEn: "Calm sky", emoji: "\u{1F324}\uFE0F" } : { labelBn: "\u09B0\u09BE\u09A4\u09C7\u09B0 \u0986\u0995\u09BE\u09B6", labelEn: "Night sky", emoji: "\u{1F319}" };
  return {
    cityId: city.id,
    cityBn: city.cityBn,
    cityInBn: city.cityInBn,
    cityEn: city.cityEn,
    ...cond,
    shared: true
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path2.dirname(__filename);
var APP_VERSION = process.env.npm_package_version || "1.0.0";
var ALLOWED_TRANSLATION_TARGETS = /* @__PURE__ */ new Set(["English", "\u09AC\u09BE\u0982\u09B2\u09BE", "Banglish", "Hindi", "Arabic"]);
var REPORT_SCHEMA = {
  reason: { type: "string", required: true, minLength: 1, maxLength: 80 },
  details: { type: "string", maxLength: 1e3, allowEmpty: true },
  roomId: { type: "string", maxLength: 80, allowEmpty: true },
  selectedEvidence: { type: "array", maxItems: 10, itemType: "object" }
};
var FEED_POST_SCHEMA = {
  alias: { type: "string", maxLength: 60, allowEmpty: true },
  mood: { type: "string", maxLength: 120, allowEmpty: true },
  text: { type: "string", required: true, minLength: 1, maxLength: 320 },
  imageDataUrl: { type: "string", maxLength: 15e5, allowEmpty: true },
  isDailyAnswer: { type: "boolean" },
  dailyQuestionText: { type: "string", maxLength: 200, allowEmpty: true },
  allowDirectChat: { type: "boolean" },
  ageConfirmed18Plus: { type: "boolean", required: true },
  authorKey: { type: "string", pattern: /^[a-zA-Z0-9_-]{12,64}$/ },
  powChallengeId: { type: "string", maxLength: 40 },
  powSolution: { type: "string", maxLength: 64 }
};
var FEED_REPORT_SCHEMA = {
  reason: { type: "string", required: true, minLength: 1, maxLength: 80 },
  details: { type: "string", maxLength: 400, allowEmpty: true },
  roomId: { type: "string", maxLength: 80, allowEmpty: true },
  selectedEvidence: { type: "array", maxItems: 10, itemType: "object" },
  powChallengeId: { type: "string", maxLength: 40 },
  powSolution: { type: "string", maxLength: 64 }
};
var ADMIN_SESSION_SCHEMA = {
  token: { type: "string", required: true, minLength: 1, maxLength: 256 }
};
var ADMIN_ACTION_SCHEMA = {
  action: { type: "string", required: true, enumValues: ["hide", "restore", "delete"] }
};
var TRANSLATE_SCHEMA = {
  text: { type: "string", required: true, minLength: 1, maxLength: 600 },
  targetLang: { type: "string", maxLength: 24 },
  explicitConsent: { type: "boolean", required: true }
};
var EMPTY_OBJECT_SCHEMA = {};
async function createAppServer() {
  const config = parseAndValidateEnv(process.env);
  for (const warning of config.warnings) {
    console.warn(`[STRANGER//LINK] ${warning}`);
  }
  const app = express();
  const startedAt = Date.now();
  app.set("trust proxy", config.trustProxyHops);
  app.disable("x-powered-by");
  app.disable("etag");
  app.use("/api/feed/posts", express.json({ limit: "1600kb", strict: true }));
  app.use(express.json({ limit: "64kb", strict: true }));
  const signaling = new SignalingService(config.reportRetentionHours);
  const { durgo } = signaling;
  app.use((err, _req, res, next) => {
    if (err && typeof err === "object" && "type" in err) {
      const errType = err.type;
      if (errType === "entity.parse.failed" || errType === "entity.too.large") {
        durgo.recordBlockedPayload();
        res.status(errType === "entity.too.large" ? 413 : 400).json({ error: "Invalid request body." });
        return;
      }
    }
    next(err);
  });
  const getHashedIp = (req) => durgo.hashIp(
    extractTrustedClientIp({
      cfConnectingIp: req.headers["cf-connecting-ip"],
      xForwardedFor: req.headers["x-forwarded-for"],
      remoteAddress: req.socket.remoteAddress,
      trustProxyHops: config.trustProxyHops,
      cfProxyEnabled: config.cfProxyEnabled
    })
  );
  const isHttpsReq = (req) => req.secure || req.headers["x-forwarded-proto"] === "https";
  const sendUniformAdminNotFound = async (res, startedMs, extraDelayMs = 0) => {
    const jitter = Math.floor(Math.random() * 25);
    const target = Math.max(MIN_AUTH_FAIL_FLOOR_MS + jitter, extraDelayMs);
    const elapsed = Date.now() - startedMs;
    if (target > elapsed) {
      await sleepMs(target - elapsed);
    }
    res.status(404).json({ error: "Not found." });
  };
  app.use((req, res, next) => {
    const rawHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
    const hostname = rawHost.split(":")[0];
    const isAiStudioPreview = !config.isProduction || hostname.endsWith(".run.app") || hostname === "localhost" || hostname === "127.0.0.1";
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (!isAiStudioPreview) {
      res.setHeader("X-Frame-Options", "DENY");
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    } else {
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    }
    res.setHeader(
      "Permissions-Policy",
      "camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()"
    );
    const frameAncestors = isAiStudioPreview ? "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.run.app" : "frame-ancestors 'none'";
    const baseCsp = config.isProduction ? [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      frameAncestors,
      "object-src 'none'",
      "script-src 'self'",
      "style-src 'self' https://fonts.googleapis.com",
      "style-src-attr 'unsafe-inline'",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' blob: data:",
      "media-src 'self' blob: mediastream:",
      "connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "require-trusted-types-for 'script'",
      "trusted-types default"
    ].join("; ") : [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      frameAncestors,
      "object-src 'none'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' blob: data:",
      "media-src 'self' blob: mediastream:",
      "connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com",
      "worker-src 'self' blob:",
      "manifest-src 'self'"
    ].join("; ");
    res.setHeader("Content-Security-Policy", baseCsp);
    if (config.isProduction && isHttpsReq(req)) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
    }
    next();
  });
  const HONEYPOT_HTML_PATHS = [
    "/admin",
    "/admin/",
    "/wp-admin",
    "/wp-admin/*",
    "/wp-login.php",
    "/phpmyadmin",
    "/administrator",
    "/panel"
  ];
  app.all(HONEYPOT_HTML_PATHS, async (req, res) => {
    const ipHash = getHashedIp(req);
    const { delayMs } = durgo.recordHoneypotHit(ipHash);
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Cache-Control", "no-store");
    await sleepMs(delayMs);
    res.status(404).type("html").send(buildHoneypotHtml());
  });
  app.all(["/.env", "/.env.*", "/.git", "/.git/*"], async (req, res) => {
    const ipHash = getHashedIp(req);
    const { delayMs } = durgo.recordHoneypotHit(ipHash);
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Cache-Control", "no-store");
    await sleepMs(delayMs);
    res.status(200).type("text/plain").send(durgo.buildDecoyEnvText());
  });
  app.all(["/api/admin/login", "/api/v1/admin", "/api/export", "/api/dump"], async (req, res) => {
    const ipHash = getHashedIp(req);
    const { delayMs } = durgo.recordHoneypotHit(ipHash);
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Cache-Control", "no-store");
    await sleepMs(delayMs);
    res.status(200).json(durgo.buildDecoyAdminJson());
  });
  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send("User-agent: *\nDisallow: /api/\nDisallow: /ws\nDisallow: /admin\n");
  });
  app.use("/api", async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    const ipHash = getHashedIp(req);
    const attack = detectAttackPayload(req.originalUrl || req.url);
    if (attack) {
      durgo.recordBlockedPayload();
      const { delayMs } = durgo.recordHoneypotHit(ipHash);
      await sleepMs(Math.min(delayMs, 800));
      res.status(400).json({ error: "Invalid request." });
      return;
    }
    if (req.path !== "/health") {
      const bot = durgo.evaluateBotThrottle({
        ipHash,
        userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : void 0
      });
      if (bot.throttle) {
        await sleepMs(bot.delayMs);
      }
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      const origin = req.headers.origin;
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      const hasClientHeader = req.headers["x-strangerlink-client"] === "1";
      if (!hasClientHeader || origin && !isOriginAllowed(origin, host, process.env.ALLOWED_ORIGINS, process.env.APP_URL)) {
        durgo.recordBlockedPayload();
        res.status(403).json({ error: "Origin or CSRF verification failed." });
        return;
      }
    }
    next();
  });
  app.get("/api/health", (_req, res) => {
    const ops = signaling.getOperationalHealth();
    const sec = ops.security;
    res.json({
      ok: ops.websocket === "ok",
      status: ops.websocket === "ok" ? "healthy" : "degraded",
      mode: "single-instance-ephemeral",
      buildTimestamp: config.buildTimestamp,
      uptimeSec: Math.round((Date.now() - startedAt) / 1e3),
      queueActive: true,
      services: {
        websocket: ops.websocket,
        matchmaking: ops.matchmaking,
        turn: ops.turn,
        redis: ops.redis
      },
      aggregates: {
        online: ops.aggregates.online,
        waiting: ops.aggregates.waiting,
        activeConversations: ops.aggregates.activeConversations,
        activeCalls: ops.aggregates.activeCalls
      },
      counters: {
        totalVisits: ops.counters.totalVisits,
        totalMatches: ops.counters.totalMatches,
        totalMessages: ops.counters.totalMessages,
        peakOnline: ops.counters.peakOnline,
        uptimeSec: Math.round((Date.now() - startedAt) / 1e3)
      },
      countersResetOnRestart: true,
      matchWaitBuckets: ops.matchWaitBuckets,
      chatDurationBuckets: ops.chatDurationBuckets,
      skipRate: ops.skipRate,
      refCounters: ops.refCounters,
      lastRestartAt: ops.lastRestartAt,
      addaActive: ops.addaActive,
      ...signaling.feedStore.getAggregateStats(),
      // DURGO aggregate-only security counters (zero IPs, zero content, zero identities)
      authFailures: sec.authFailures,
      honeypotHits: sec.honeypotHits,
      throttledSessions: sec.throttledSessions,
      blockedPayloads: sec.blockedPayloads,
      security: sec
    });
  });
  app.get("/api/media/:filename", (req, res) => {
    const filename = typeof req.params.filename === "string" ? req.params.filename : "";
    const entry = signaling.feedStore.getMediaEntry(filename);
    if (!entry) {
      res.status(404).json({ error: "Not found." });
      return;
    }
    res.setHeader("Content-Type", entry.mime);
    res.setHeader("Content-Disposition", `inline; filename="${entry.filename}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(entry.buffer);
  });
  const weatherCache = /* @__PURE__ */ new Map();
  const WEATHER_CACHE_TTL_MS = 10 * 60 * 1e3;
  app.get("/api/weather", async (req, res) => {
    const cityId = typeof req.query.city === "string" ? req.query.city.trim().toLowerCase() : "";
    const city = findSkyCityById(cityId);
    if (!city) {
      res.status(400).json({ error: "Unknown city identifier." });
      return;
    }
    const cached = weatherCache.get(city.id);
    if (cached && Date.now() < cached.expiresAt) {
      res.json(cached.payload);
      return;
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3e3);
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=weather_code,is_day`;
      const upstream = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);
      if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
      const data = await upstream.json();
      const wmo = typeof data.current?.weather_code === "number" ? data.current.weather_code : -1;
      const isDay = data.current?.is_day === 1;
      const cond = describeSkyFromWmo(wmo, isDay);
      const payload = {
        cityId: city.id,
        cityBn: city.cityBn,
        cityInBn: city.cityInBn,
        cityEn: city.cityEn,
        labelBn: cond.labelBn,
        labelEn: cond.labelEn,
        emoji: cond.emoji,
        shared: true
      };
      weatherCache.set(city.id, { payload, expiresAt: Date.now() + WEATHER_CACHE_TTL_MS });
      res.json(payload);
    } catch {
      const fallback = buildOfflineSkyPayload(city);
      weatherCache.set(city.id, { payload: fallback, expiresAt: Date.now() + 6e4 });
      res.json(fallback);
    }
  });
  app.get("/api/stats", (_req, res) => {
    res.json(signaling.getGlobalStats());
  });
  app.post("/api/report", (req, res) => {
    const schemaCheck = validateStrictObject(req.body, REPORT_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    const rawIp = extractTrustedClientIp({
      cfConnectingIp: req.headers["cf-connecting-ip"],
      xForwardedFor: req.headers["x-forwarded-for"],
      remoteAddress: req.socket.remoteAddress,
      trustProxyHops: config.trustProxyHops,
      cfProxyEnabled: config.cfProxyEnabled
    });
    const result = signaling.submitAbuseReport({
      reason: req.body.reason,
      details: req.body.details || "",
      roomId: req.body.roomId,
      selectedEvidence: req.body.selectedEvidence,
      ipRaw: rawIp
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({
      reportId: result.reportId,
      expiresAt: result.expiresAt,
      retentionPolicy: "Report evidence is isolated from ordinary chat memory and automatically purged after the disclosed retention window."
    });
  });
  app.get("/api/feed/posts", (req, res) => {
    const ipHash = getHashedIp(req);
    if (!durgo.checkRateLimit(`feed_read:${ipHash}`, 90, 6e4)) {
      res.status(429).json({ error: "\u0985\u09A8\u09C7\u0995 \u09A6\u09CD\u09B0\u09C1\u09A4 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7 \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u099A\u09CD\u099B\u09C7\u0964 \u098F\u0995\u099F\u09C1 \u0985\u09AA\u09C7\u0995\u09CD\u09B7\u09BE \u0995\u09B0\u09CB\u0964" });
      return;
    }
    const rawAuthorKey = typeof req.headers["x-author-key"] === "string" && /^[a-zA-Z0-9_-]{12,64}$/.test(req.headers["x-author-key"]) ? req.headers["x-author-key"] : "";
    const viewerAuthorRef = rawAuthorKey ? signaling.feedStore.deriveAuthorRef(rawAuthorKey) : void 0;
    signaling.feedStore.recordVisitor(viewerAuthorRef || ipHash);
    const filterParam = typeof req.query.filter === "string" ? req.query.filter : "all";
    const filter = filterParam === "daily" || filterParam === "mine" ? filterParam : "all";
    const query = typeof req.query.q === "string" ? req.query.q.slice(0, 80) : "";
    const rawLimit = typeof req.query.limit === "string" ? Number(req.query.limit) : FEED_MAX_PAGE_SIZE;
    const limit = Number.isInteger(rawLimit) ? Math.min(FEED_MAX_PAGE_SIZE, Math.max(1, rawLimit)) : FEED_MAX_PAGE_SIZE;
    let beforeTs;
    if (typeof req.query.cursor === "string" && req.query.cursor.trim()) {
      const verified = durgo.verifyFeedCursor(req.query.cursor.trim(), ipHash);
      if (!verified.ok) {
        res.status(400).json({ error: "\u09AA\u09C7\u0987\u099C\u09BF\u09A8\u09C7\u09B6\u09A8 \u099F\u09CB\u0995\u09C7\u09A8 \u09AE\u09C7\u09AF\u09BC\u09BE\u09A6\u09CB\u09A4\u09CD\u09A4\u09C0\u09B0\u09CD\u09A3 \u09AC\u09BE \u0985\u09AC\u09C8\u09A7\u0964" });
        return;
      }
      beforeTs = verified.beforeTs;
    }
    const fetched = signaling.feedStore.listPosts({
      viewerAuthorRef,
      query,
      filter,
      onlineRefs: signaling.getOnlineAuthorRefs(),
      beforeTs,
      limit: limit + 1
    });
    const hasMore = fetched.length > limit;
    const posts = hasMore ? fetched.slice(0, limit) : fetched;
    const nextCursor = hasMore && posts.length > 0 ? durgo.issueFeedCursor(posts[posts.length - 1].createdAt) : null;
    const myShunlamTotal = viewerAuthorRef ? signaling.feedStore.getMyShunlamTotal(viewerAuthorRef) : 0;
    res.json({
      posts,
      nextCursor,
      myAuthorRef: viewerAuthorRef || null,
      myShunlamTotal,
      storageMode: "ephemeral-memory",
      resetNoticeBn: "\u09AA\u09CB\u09B8\u09CD\u099F\u0997\u09C1\u09B2\u09CB \u09E8\u09EA \u0998\u09A3\u09CD\u099F\u09BE \u09AA\u09B0 \u0985\u09A5\u09AC\u09BE \u09B8\u09BE\u09B0\u09CD\u09AD\u09BE\u09B0 \u09B0\u09BF\u09B8\u09CD\u099F\u09BE\u09B0\u09CD\u099F \u09B9\u09B2\u09C7 \u09B8\u09CD\u09AC\u09AF\u09BC\u0982\u0995\u09CD\u09B0\u09BF\u09AF\u09BC\u09AD\u09BE\u09AC\u09C7 \u09AE\u09C1\u099B\u09C7 \u09AF\u09BE\u09AF\u09BC\u0964"
    });
  });
  app.post("/api/feed/posts", (req, res) => {
    const ipHash = getHashedIp(req);
    const schemaCheck = validateStrictObject(req.body, FEED_POST_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    if (detectAttackPayload(req.body.text || "")) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: "\u09A8\u09BF\u09B0\u09BE\u09AA\u09A4\u09CD\u09A4\u09BE\u09B0 \u0995\u09BE\u09B0\u09A3\u09C7 \u098F\u0987 \u09B2\u09C7\u0996\u09BE \u09AA\u09CB\u09B8\u09CD\u099F \u0995\u09B0\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    if (!durgo.checkRateLimit(`post_ip:${ipHash}`, 12, 10 * 6e4)) {
      res.status(429).json({ error: "\u098F\u0995\u099F\u09C1 \u0985\u09AA\u09C7\u0995\u09CD\u09B7\u09BE \u0995\u09B0\u09C7 \u0986\u09AC\u09BE\u09B0 \u09AA\u09CB\u09B8\u09CD\u099F \u0995\u09B0\u09CB\u0964" });
      return;
    }
    if (durgo.shouldRequirePow(ipHash, "post")) {
      const okPow = durgo.verifyPowSolution(req.body.powChallengeId, req.body.powSolution, "post");
      if (!okPow) {
        const challenge = durgo.createPowChallenge("post");
        res.status(428).json({ error: "Verification required.", powChallenge: challenge });
        return;
      }
    }
    const rawAuthorKey = typeof req.headers["x-author-key"] === "string" && /^[a-zA-Z0-9_-]{12,64}$/.test(req.headers["x-author-key"]) ? req.headers["x-author-key"] : typeof req.body.authorKey === "string" ? req.body.authorKey : "";
    if (!rawAuthorKey) {
      res.status(400).json({ error: "\u09A6\u09C8\u09A8\u09BF\u0995 \u09AA\u09B0\u09BF\u099A\u09AF\u09BC \u0995\u09C0 \u09AA\u09BE\u0993\u09AF\u09BC\u09BE \u09AF\u09BE\u09AF\u09BC\u09A8\u09BF\u0964" });
      return;
    }
    if (req.body.ageConfirmed18Plus !== true) {
      res.status(400).json({ error: "\u09AA\u09CB\u09B8\u09CD\u099F \u0995\u09B0\u09A4\u09C7 \u09E7\u09EE+ \u09A8\u09BF\u09B6\u09CD\u099A\u09BF\u09A4\u0995\u09B0\u09A3 \u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u0964" });
      return;
    }
    const result = signaling.feedStore.createPost({
      authorKey: rawAuthorKey,
      ipHash,
      alias: typeof req.body.alias === "string" ? req.body.alias : "\u09AC\u09C7\u09A8\u09BE\u09AE\u09C0",
      mood: typeof req.body.mood === "string" ? req.body.mood : "",
      text: req.body.text,
      imageDataUrl: typeof req.body.imageDataUrl === "string" ? req.body.imageDataUrl : void 0,
      isDailyAnswer: req.body.isDailyAnswer === true,
      dailyQuestionText: typeof req.body.dailyQuestionText === "string" ? req.body.dailyQuestionText : void 0,
      allowDirectChat: req.body.allowDirectChat !== false
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    durgo.recordPowTripAction(ipHash, "post");
    res.status(201).json({ post: result.post });
  });
  app.post("/api/feed/posts/:id/shunlam", (req, res) => {
    const ipHash = getHashedIp(req);
    const schemaCheck = validateStrictObject(req.body ?? {}, EMPTY_OBJECT_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    if (!durgo.checkRateLimit(`shunlam:${ipHash}`, 40, 6e4)) {
      res.status(429).json({ error: "\u098F\u0995\u099F\u09C1 \u09A7\u09C0\u09B0\u09C7 \u099A\u09C7\u09B7\u09CD\u099F\u09BE \u0995\u09B0\u09CB\u0964" });
      return;
    }
    const rawAuthorKey = typeof req.headers["x-author-key"] === "string" && /^[a-zA-Z0-9_-]{12,64}$/.test(req.headers["x-author-key"]) ? req.headers["x-author-key"] : "";
    const reactorRef = rawAuthorKey ? signaling.feedStore.deriveAuthorRef(rawAuthorKey) : ipHash;
    const result = signaling.feedStore.toggleShunlam(req.params.id, reactorRef);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ active: result.active });
  });
  app.post("/api/feed/posts/:id/report", (req, res) => {
    const ipHash = getHashedIp(req);
    const schemaCheck = validateStrictObject(req.body, FEED_REPORT_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    if (!durgo.checkRateLimit(`feed_report:${ipHash}`, 10, 10 * 6e4)) {
      res.status(429).json({ error: "\u0985\u09A8\u09C7\u0995 \u09B0\u09BF\u09AA\u09CB\u09B0\u09CD\u099F \u09AA\u09BE\u09A0\u09BE\u09A8\u09CB \u09B9\u09AF\u09BC\u09C7\u099B\u09C7\u0964 \u098F\u0995\u099F\u09C1 \u09AA\u09B0\u09C7 \u099A\u09C7\u09B7\u09CD\u099F\u09BE \u0995\u09B0\u09CB\u0964" });
      return;
    }
    if (durgo.shouldRequirePow(ipHash, "report")) {
      const okPow = durgo.verifyPowSolution(req.body.powChallengeId, req.body.powSolution, "report");
      if (!okPow) {
        const challenge = durgo.createPowChallenge("report");
        res.status(428).json({ error: "Verification required.", powChallenge: challenge });
        return;
      }
    }
    const result = signaling.feedStore.reportPost(
      req.params.id,
      ipHash,
      req.body.reason,
      req.body.details || ""
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    durgo.recordPowTripAction(ipHash, "report");
    res.status(201).json({
      reportId: result.reportId,
      autoHidden: result.autoHidden,
      expiresAt: Date.now() + 864e5
    });
  });
  app.get("/api/feed/authors/:authorRef", async (req, res) => {
    const startMs = Date.now();
    const ref = typeof req.params.authorRef === "string" ? req.params.authorRef.trim() : "";
    if (!/^[a-f0-9]{12,32}$/.test(ref)) {
      await sendUniformAdminNotFound(res, startMs);
      return;
    }
    const onlineInfo = signaling.getOnlineAuthorInfo(ref);
    const card = signaling.feedStore.getPublicAliasCard(ref, onlineInfo);
    if (!card) {
      await sendUniformAdminNotFound(res, startMs);
      return;
    }
    res.json({ card });
  });
  app.post("/api/admin/session", async (req, res) => {
    const startMs = Date.now();
    const ipHash = getHashedIp(req);
    const schemaCheck = validateStrictObject(req.body, ADMIN_SESSION_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      await sendUniformAdminNotFound(res, startMs, 120);
      return;
    }
    const auth = durgo.authenticateAdminRequest({
      authHeader: `Bearer ${req.body.token}`,
      cookieHeader: void 0,
      configuredToken: process.env.ADMIN_TOKEN,
      ipHash
    });
    if (!auth.ok) {
      await sendUniformAdminNotFound(res, startMs, auth.backoffMs);
      return;
    }
    const session = durgo.createAdminSession(ipHash);
    const secureFlag = config.isProduction || isHttpsReq(req) ? "; Secure" : "";
    res.setHeader(
      "Set-Cookie",
      `${ADMIN_COOKIE_NAME}=${encodeURIComponent(session.id)}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${Math.floor(ADMIN_SESSION_TTL_MS / 1e3)}${secureFlag}`
    );
    res.json({ ok: true, expiresAt: session.expiresAt });
  });
  app.post("/api/admin/logout", (req, res) => {
    const cookieId = parseCookieValue(req.headers.cookie, ADMIN_COOKIE_NAME);
    durgo.revokeAdminSession(cookieId);
    res.setHeader(
      "Set-Cookie",
      `${ADMIN_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=0`
    );
    res.json({ ok: true });
  });
  app.get("/api/admin/moderation", async (req, res) => {
    const startMs = Date.now();
    const ipHash = getHashedIp(req);
    const auth = durgo.authenticateAdminRequest({
      authHeader: req.headers.authorization,
      cookieHeader: req.headers.cookie,
      configuredToken: process.env.ADMIN_TOKEN,
      ipHash
    });
    if (!auth.ok) {
      await sendUniformAdminNotFound(res, startMs, auth.backoffMs);
      return;
    }
    res.json({
      posts: signaling.feedStore.listForAdmin(),
      aggregates: signaling.feedStore.getAggregateStats(),
      security: durgo.getSecurityCounters()
    });
  });
  app.post("/api/admin/posts/:id/action", async (req, res) => {
    const startMs = Date.now();
    const ipHash = getHashedIp(req);
    const auth = durgo.authenticateAdminRequest({
      authHeader: req.headers.authorization,
      cookieHeader: req.headers.cookie,
      configuredToken: process.env.ADMIN_TOKEN,
      ipHash
    });
    if (!auth.ok) {
      await sendUniformAdminNotFound(res, startMs, auth.backoffMs);
      return;
    }
    const schemaCheck = validateStrictObject(req.body, ADMIN_ACTION_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    const result = signaling.feedStore.applyAdminAction(req.params.id, req.body.action);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, action: req.body.action });
  });
  app.all("/api/admin/*", async (_req, res) => {
    await sendUniformAdminNotFound(res, Date.now());
  });
  app.post("/api/translate", async (req, res) => {
    const ipHash = getHashedIp(req);
    const schemaCheck = validateStrictObject(req.body, TRANSLATE_SCHEMA);
    if (!schemaCheck.ok) {
      durgo.recordBlockedPayload();
      res.status(400).json({ error: schemaCheck.error });
      return;
    }
    if (!durgo.checkRateLimit(`translate:${ipHash}`, 20, 6e4)) {
      res.status(429).json({ error: "Too many translation requests." });
      return;
    }
    const text = req.body.text.trim().slice(0, 600);
    const requestedLang = typeof req.body.targetLang === "string" ? req.body.targetLang.trim() : "English";
    const targetLang = ALLOWED_TRANSLATION_TARGETS.has(requestedLang) ? requestedLang : "English";
    if (req.body.explicitConsent !== true) {
      res.status(400).json({ error: "Explicit user consent is required before external translation." });
      return;
    }
    if (!text) {
      res.status(400).json({ error: "Text is required." });
      return;
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      res.status(503).json({
        error: "Cloud translation API key is not configured. Use on-device phrase translation instead."
      });
      return;
    }
    try {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Translate the following short chat message into ${targetLang}. If it is Banglish (Bengali written in Latin script), interpret and translate naturally. Output only the translated text with no extra commentary.

Message: ${text}`
      });
      res.json({ translated: (response.text || "").trim() });
    } catch {
      res.status(502).json({ error: "Translation service unavailable. Use local phrase helper." });
    }
  });
  const server = http.createServer(app);
  signaling.attach(server);
  if (!config.isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = resolveStaticDistDir(__dirname);
    const assetsDir = path2.join(distDir, "assets");
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path2.basename(filePath);
          if (filePath.endsWith(".html") || base === "sw.js" || base === "registerSW.js" || base === "manifest.webmanifest") {
            res.setHeader("Cache-Control", "no-store");
          } else if (filePath.startsWith(assetsDir)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          } else {
            res.setHeader("Cache-Control", "public, max-age=86400");
          }
        }
      })
    );
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.sendFile(path2.join(distDir, "index.html"));
    });
  }
  return { app, server, signaling, config };
}
var isMain = process.argv[1] && path2.resolve(process.argv[1]) === path2.resolve(__filename);
if (isMain) {
  createAppServer().then(({ server, signaling, config }) => {
    const httpServer = server.listen(config.port, "0.0.0.0", () => {
      console.log(
        `STRANGER//LINK (${config.nodeEnv}) listening on http://0.0.0.0:${config.port}`
      );
    });
    let shuttingDown = false;
    const shutdown = (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`STRANGER//LINK received ${signal}, notifying clients and closing ephemeral sessions cleanly...`);
      const notified = signaling.broadcastServerRestarting(5);
      const finalize = () => {
        signaling.stop();
        if (typeof httpServer.closeIdleConnections === "function") {
          httpServer.closeIdleConnections();
        }
        httpServer.close(() => {
          process.exit(0);
        });
        setTimeout(() => {
          if (typeof httpServer.closeAllConnections === "function") {
            httpServer.closeAllConnections();
          }
          process.exit(0);
        }, 5e3).unref();
      };
      if (notified > 0) {
        setTimeout(finalize, 350).unref();
      } else {
        finalize();
      }
    };
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  }).catch((err) => {
    const message = err instanceof Error ? err.message : "Fatal startup error.";
    console.error(`[STRANGER//LINK] Startup aborted:
${message}`);
    process.exit(1);
  });
}
export {
  createAppServer
};
