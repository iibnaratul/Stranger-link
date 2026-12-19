/**
 * "একই আকাশ" (Same Sky) — city-level, opt-in sky/weather catalog.
 * Uses strictly fixed city-center coordinates on the server proxy — NEVER user GPS or exact location.
 */

export interface SkyCityOption {
  id: string;
  cityBn: string;
  cityInBn: string; // Locative form e.g. "ঢাকায়"
  cityEn: string;
  lat: number;
  lon: number;
}

export const SAME_SKY_CITIES: readonly SkyCityOption[] = [
  { id: 'dhaka', cityBn: 'ঢাকা', cityInBn: 'ঢাকায়', cityEn: 'Dhaka', lat: 23.8103, lon: 90.4125 },
  { id: 'chattogram', cityBn: 'চট্টগ্রাম', cityInBn: 'চট্টগ্রামে', cityEn: 'Chattogram', lat: 22.3569, lon: 91.7832 },
  { id: 'sylhet', cityBn: 'সিলেট', cityInBn: 'সিলেটে', cityEn: 'Sylhet', lat: 24.8949, lon: 91.8687 },
  { id: 'rajshahi', cityBn: 'রাজশাহী', cityInBn: 'রাজশাহীতে', cityEn: 'Rajshahi', lat: 24.3745, lon: 88.6042 },
  { id: 'khulna', cityBn: 'খুলনা', cityInBn: 'খুলনায়', cityEn: 'Khulna', lat: 22.8456, lon: 89.5403 },
  { id: 'barishal', cityBn: 'বরিশাল', cityInBn: 'বরিশালে', cityEn: 'Barishal', lat: 22.701, lon: 90.3535 },
  { id: 'rangpur', cityBn: 'রংপুর', cityInBn: 'রংপুরে', cityEn: 'Rangpur', lat: 25.7439, lon: 89.2752 },
  { id: 'mymensingh', cityBn: 'ময়মনসিংহ', cityInBn: 'ময়মনসিংহে', cityEn: 'Mymensingh', lat: 24.7471, lon: 90.4203 },
  { id: 'kolkata', cityBn: 'কলকাতা', cityInBn: 'কলকাতায়', cityEn: 'Kolkata', lat: 22.5726, lon: 88.3639 },
  { id: 'london', cityBn: 'লন্ডন', cityInBn: 'লন্ডনে', cityEn: 'London', lat: 51.5072, lon: -0.1276 },
  { id: 'new_york', cityBn: 'নিউ ইয়র্ক', cityInBn: 'নিউ ইয়র্কে', cityEn: 'New York', lat: 40.7128, lon: -74.006 },
  { id: 'dubai', cityBn: 'দুবাই', cityInBn: 'দুবাইয়ে', cityEn: 'Dubai', lat: 25.2048, lon: 55.2708 },
];

export function findSkyCityById(cityId: string): SkyCityOption | null {
  return SAME_SKY_CITIES.find((c) => c.id === cityId) ?? null;
}

export interface SkyCondition {
  labelBn: string;
  labelEn: string;
  emoji: string;
}

export function describeSkyFromWmo(code: number, isDay: boolean): SkyCondition {
  if (code === 0 || code === 1) {
    return isDay
      ? { labelBn: 'রোদেলা আকাশ', labelEn: 'Clear sun', emoji: '☀️' }
      : { labelBn: 'চাঁদ আর তারা', labelEn: 'Clear night', emoji: '🌙' };
  }
  if (code === 2 || code === 3) {
    return isDay
      ? { labelBn: 'মেঘলা আকাশ', labelEn: 'Cloudy sky', emoji: '⛅' }
      : { labelBn: 'মেঘলা রাত', labelEn: 'Cloudy night', emoji: '☁️' };
  }
  if (code === 45 || code === 48) {
    return { labelBn: 'কুয়াশা', labelEn: 'Foggy sky', emoji: '🌫️' };
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { labelBn: 'বৃষ্টি', labelEn: 'Rain', emoji: '🌧️' };
  }
  if (code >= 71 && code <= 77) {
    return { labelBn: 'তুষার', labelEn: 'Snow', emoji: '❄️' };
  }
  if (code >= 95 && code <= 99) {
    return { labelBn: 'ঝড়-বৃষ্টি', labelEn: 'Storm', emoji: '⛈️' };
  }
  return isDay
    ? { labelBn: 'শান্ত আকাশ', labelEn: 'Calm sky', emoji: '🌤️' }
    : { labelBn: 'শান্ত রাত', labelEn: 'Quiet night', emoji: '🌌' };
}

export interface SameSkyPayload {
  cityId: string;
  cityBn: string;
  cityInBn: string;
  cityEn: string;
  labelBn: string;
  labelEn: string;
  emoji: string;
  shared: boolean;
}

export function buildDeclinedSkyPayload(): SameSkyPayload {
  return {
    cityId: 'none',
    cityBn: '',
    cityInBn: '',
    cityEn: '',
    labelBn: 'আকাশের খবর শেয়ার করা হয়নি',
    labelEn: 'Sky not shared',
    emoji: '🌌',
    shared: false,
  };
}

export function buildOfflineSkyPayload(city: SkyCityOption, nowHourUtc = new Date().getUTCHours()): SameSkyPayload {
  const approxLocalHour = (nowHourUtc + Math.round(city.lon / 15) + 24) % 24;
  const isDay = approxLocalHour >= 6 && approxLocalHour < 18;
  const cond = isDay
    ? { labelBn: 'শান্ত আকাশ', labelEn: 'Calm sky', emoji: '🌤️' }
    : { labelBn: 'রাতের আকাশ', labelEn: 'Night sky', emoji: '🌙' };
  return {
    cityId: city.id,
    cityBn: city.cityBn,
    cityInBn: city.cityInBn,
    cityEn: city.cityEn,
    ...cond,
    shared: true,
  };
}

export function formatSameSkyLine(
  selfSky: SameSkyPayload | null,
  peerSky: SameSkyPayload | null,
  locale: 'bn' | 'banglish' | 'en' = 'bn',
): string {
  const formatOne = (sky: SameSkyPayload): string => {
    if (!sky.shared) {
      return locale === 'en' ? 'Sky not shared' : 'আকাশ শেয়ার করা হয়নি';
    }
    if (locale === 'en') {
      return `${sky.labelEn} in ${sky.cityEn} ${sky.emoji}`;
    }
    return `${sky.cityInBn} ${sky.labelBn} ${sky.emoji}`;
  };

  if (selfSky && peerSky) {
    if (!selfSky.shared && !peerSky.shared) {
      return locale === 'en' ? 'Both kept their sky private 🌌' : 'দুজনেই আকাশ গোপন রেখেছো 🌌';
    }
    return `${formatOne(selfSky)} · ${formatOne(peerSky)}`;
  }
  if (selfSky) return formatOne(selfSky);
  if (peerSky) return formatOne(peerSky);
  return '';
}
