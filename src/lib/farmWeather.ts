import type { Lang } from '../i18n/translations.ts';
import type { WeatherForecastResponse, WeatherLocation } from '../types/farm.ts';

export const BD_DISTRICT_PRESETS: WeatherLocation[] = [
  { name: 'Dhaka, Bangladesh', latitude: 23.8103, longitude: 90.4125 },
  { name: 'Chattogram, Bangladesh', latitude: 22.3569, longitude: 91.7832 },
  { name: 'Rajshahi, Bangladesh', latitude: 24.3745, longitude: 88.6042 },
  { name: 'Khulna, Bangladesh', latitude: 22.8456, longitude: 89.5403 },
  { name: 'Sylhet, Bangladesh', latitude: 24.8949, longitude: 91.8687 },
  { name: 'Rangpur, Bangladesh', latitude: 25.7439, longitude: 89.2752 },
  { name: 'Barishal, Bangladesh', latitude: 22.701, longitude: 90.3535 },
  { name: 'Mymensingh, Bangladesh', latitude: 24.7471, longitude: 90.4203 },
  { name: 'Cumilla, Bangladesh', latitude: 23.4607, longitude: 91.1809 },
  { name: 'Bogura, Bangladesh', latitude: 24.8465, longitude: 89.3776 },
];

export type WeatherAlertSeverity =
  | 'heat_danger'
  | 'heat_warn'
  | 'cold_danger'
  | 'cold_warn'
  | 'rain_warn'
  | 'optimal';

export interface WeatherThresholds {
  heatWarnAt: number;
  coldWarnAt: number;
}

export const DEFAULT_WEATHER_THRESHOLDS: WeatherThresholds = {
  heatWarnAt: 31,
  coldWarnAt: 18,
};

export interface FarmWeatherContext {
  hasBrooderFlocks: boolean;
  hasChickens: boolean;
  hasDucks: boolean;
  activeIncubatorEggs: number;
}

export interface ShedWeatherAlert {
  severity: WeatherAlertSeverity;
  title: string;
  subtitle: string;
  actions: string[];
  farmTips: string[];
  peakWindowNote: string | null;
  comfortPct: number;
  thiValue: number;
}

export function describeWeatherCode(code: number, lang: Lang): string {
  if (code === 0) return lang === 'bn' ? 'পরিষ্কার আকাশ' : 'Clear sky';
  if (code === 1 || code === 2) return lang === 'bn' ? 'আংশিক মেঘলা' : 'Partly cloudy';
  if (code === 3) return lang === 'bn' ? 'মেঘলা আকাশ' : 'Overcast';
  if (code === 45 || code === 48) return lang === 'bn' ? 'কুয়াশাচ্ছন্ন' : 'Foggy';
  if (code >= 51 && code <= 57) return lang === 'bn' ? 'গুঁড়ি গুঁড়ি বৃষ্টি' : 'Drizzle';
  if (code >= 61 && code <= 65) return lang === 'bn' ? 'বৃষ্টি হচ্ছে' : 'Rain';
  if (code === 66 || code === 67) return lang === 'bn' ? 'শীতল বৃষ্টি' : 'Freezing rain';
  if (code >= 80 && code <= 82) return lang === 'bn' ? 'ভারী বর্ষণ' : 'Rain showers';
  if (code >= 95) return lang === 'bn' ? 'বজ্রসহ ঝড়বৃষ্টি' : 'Thunderstorm';
  return lang === 'bn' ? 'স্বাভাবিক আবহাওয়া' : 'Fair weather';
}

export function formatHourShort(isoTime: string, lang: Lang): string {
  const hourPart = Number(isoTime.slice(11, 13));
  if (!Number.isFinite(hourPart)) return isoTime.slice(11, 16);

  if (lang === 'bn') {
    if (hourPart === 0) return 'রাত ১২টা';
    if (hourPart < 5) return `রাত ${hourPart}টা`;
    if (hourPart < 12) return `সকাল ${hourPart}টা`;
    if (hourPart === 12) return 'দুপুর ১২টা';
    if (hourPart < 16) return `দুপুর ${hourPart - 12}টা`;
    if (hourPart < 19) return `বিকাল ${hourPart - 12}টা`;
    return `রাত ${hourPart - 12}টা`;
  }

  const suffix = hourPart >= 12 ? 'PM' : 'AM';
  const h12 = hourPart % 12 === 0 ? 12 : hourPart % 12;
  return `${h12} ${suffix}`;
}

export function getComfortGaugePercent(tempC: number): number {
  const clamped = Math.max(10, Math.min(40, tempC));
  return Math.round(((clamped - 10) / 30) * 100);
}

export function computePoultryTHI(tempC: number, humidityPct: number): number {
  const val = 0.8 * tempC + (humidityPct / 100) * (tempC - 14.3) + 46.3;
  return Math.round(val * 10) / 10;
}

export function evaluateShedAlert(
  weather: WeatherForecastResponse,
  context: FarmWeatherContext,
  lang: Lang,
  thresholds: WeatherThresholds = DEFAULT_WEATHER_THRESHOLDS
): ShedWeatherAlert {
  const { temperatureC, apparentTempC, humidityPct, windKmh, weatherCode } = weather.current;
  const hourly = Array.isArray(weather.hourly) ? weather.hourly : [];
  const todayMinC = weather.daily[0]?.tempMinC ?? temperatureC;
  const todayMaxC = weather.daily[0]?.tempMaxC ?? temperatureC;
  const todayRainProb = weather.daily[0]?.precipitationProbPct ?? 0;
  const isStormyCode = weatherCode >= 63 || weatherCode >= 80;

  const heatWarnAt = thresholds.heatWarnAt;
  const heatDangerAt = heatWarnAt + 4;
  const coldWarnAt = thresholds.coldWarnAt;
  const coldDangerAt = coldWarnAt - 5;

  const comfortPct = getComfortGaugePercent(temperatureC);
  const thiValue = computePoultryTHI(temperatureC, humidityPct);

  // Peak heat / chill window from upcoming 24h forecast
  let peakWindowNote: string | null = null;
  if (hourly.length > 0) {
    let maxSlot = hourly[0];
    let minSlot = hourly[0];
    for (const slot of hourly) {
      if (slot.temperatureC > maxSlot.temperatureC) maxSlot = slot;
      if (slot.temperatureC < minSlot.temperatureC) minSlot = slot;
    }
    if (maxSlot.temperatureC >= heatWarnAt) {
      peakWindowNote =
        lang === 'bn'
          ? `আগামী ২৪ ঘণ্টায় সর্বোচ্চ গরম: ${maxSlot.temperatureC}°C (${formatHourShort(maxSlot.time, lang)})`
          : `Next 24h peak heat: ${maxSlot.temperatureC}°C around ${formatHourShort(maxSlot.time, lang)}`;
    } else if (minSlot.temperatureC <= coldWarnAt) {
      peakWindowNote =
        lang === 'bn'
          ? `আগামী ২৪ ঘণ্টায় সবচেয়ে বেশি ঠান্ডা: ${minSlot.temperatureC}°C (${formatHourShort(minSlot.time, lang)})`
          : `Next 24h coldest window: ${minSlot.temperatureC}°C around ${formatHourShort(minSlot.time, lang)}`;
    }
  }

  // Farm-specific dynamic tips (Brooder, 188-Incubator, Ducks/Chickens)
  const farmTips: string[] = [];
  if (context.hasBrooderFlocks) {
    if (temperatureC < 24 || todayMinC < 20) {
      farmTips.push(
        lang === 'bn'
          ? 'ব্রুডার ফ্লক: রাতে ছোট বাচ্চার ঘরে ৩২°C–৩৪°C তাপমাত্রা ধরে রাখতে হিটার/বাল্ব চেক করুন।'
          : 'Brooder chicks: Check brooder lamps before nightfall to hold 32°C–34°C.'
      );
    } else if (temperatureC >= heatWarnAt) {
      farmTips.push(
        lang === 'bn'
          ? 'ব্রুডার ফ্লক: দুপুরে অতিরিক্ত গরমে ব্রুডারের তাপমাত্রা কমিয়ে হালকা বাতাস চলাচল রাখুন।'
          : 'Brooder chicks: Reduce hover heat during hot midday hours and keep gentle airflow.'
      );
    }
  }
  if (context.activeIncubatorEggs > 0) {
    if (temperatureC >= heatDangerAt) {
      farmTips.push(
        lang === 'bn'
          ? `১৮৮ ইনকিউবেটর (${context.activeIncubatorEggs} ডিম): ঘর গরম হলে ইনকিউবেটরের তাপমাত্রা ৩৭.৭°C-এর বেশি উঠে যেতে পারে — ঘরে ফ্যান চালান।`
          : `188 Incubator (${context.activeIncubatorEggs} eggs): Hot room air can push incubator temp above 37.7°C — ventilate the incubator room.`
      );
    } else if (temperatureC <= coldDangerAt) {
      farmTips.push(
        lang === 'bn'
          ? `১৮৮ ইনকিউবেটর (${context.activeIncubatorEggs} ডিম): বেশি ঠান্ডায় ইনকিউবেটরের ঘরের দরজা-জানালা বন্ধ রাখুন যাতে তাপ কম না নামে।`
          : `188 Incubator (${context.activeIncubatorEggs} eggs): Keep the incubator room draft-free so cold air does not drop hatch temp.`
      );
    } else if (humidityPct >= 85) {
      farmTips.push(
        lang === 'bn'
          ? `১৮৮ ইনকিউবেটর (${context.activeIncubatorEggs} ডিম): বাইরের আর্দ্রতা ${humidityPct}% — ইনকিউবেটরের আর্দ্রতা ৬০% ছাড়ালে পানির ট্রে কমিয়ে দিন।`
          : `188 Incubator (${context.activeIncubatorEggs} eggs): Outdoor humidity is ${humidityPct}% — trim water tray surface if incubator RH stays too high.`
      );
    }
  }
  if (context.hasDucks && (temperatureC <= coldWarnAt || todayRainProb >= 70)) {
    farmTips.push(
      lang === 'bn'
        ? 'হাঁসের ফ্লক: বৃষ্টি বা ঠান্ডায় হাঁসকে সন্ধ্যার পর জলাশয়ে না রেখে শুকনো ঘরে তুলুন।'
        : 'Duck flocks: Move ducks out of water into dry sheltered bedding before evening chill.'
    );
  }

  // 1. Severe Heatwave / Heat-Stroke Danger
  if (
    temperatureC >= heatDangerAt ||
    apparentTempC >= heatDangerAt + 3 ||
    (temperatureC >= heatWarnAt + 1 && humidityPct >= 70) ||
    todayMaxC >= heatDangerAt + 1
  ) {
    return {
      severity: 'heat_danger',
      title:
        lang === 'bn'
          ? 'উচ্চ তাপপ্রবাহ ও হিট-স্ট্রোক ঝুঁকি'
          : 'High Heatwave & Heat-Stroke Danger',
      subtitle:
        lang === 'bn'
          ? `তাপমাত্রা ${temperatureC}°C, আর্দ্রতা ${humidityPct}% (হিট ইনডেক্স ${thiValue}) — শেডে পাখির হিট-স্ট্রোকের মারাত্মক ঝুঁকি।`
          : `${temperatureC}°C with ${humidityPct}% humidity (THI ${thiValue}) — severe heat-stroke danger inside sheds.`,
      actions:
        lang === 'bn'
          ? [
              'শেডের ফ্যান পুরোদমে চালান; রোদের দিকের পর্দায় ভেজা চটের বস্তা ঝোলান বা চালে পানি ছিটিয়ে দিন।',
              'দুপুর ১১টা থেকে বিকেল ৪টা পর্যন্ত দানাদার খাবার বন্ধ রেখে ঠান্ডা পানিতে ভিটামিন-সি, স্যালাইন বা ইলেকট্রোমিন মিশিয়ে দিন।',
              'বড় ও ভারী পাখি হাঁপাচ্ছে কি না নজরে রাখুন; ঘনত্ব কমিয়ে পর্যাপ্ত পানির পাত্র বাড়ান।',
            ]
          : [
              'Run shed fans at full speed, hang wet gunny sacks on sunny sides, or sprinkle water on the roof.',
              'Pause dry feed during peak midday (11 AM – 4 PM) and serve cool water with Vitamin C or electrolytes.',
              'Reduce crowding, add extra drinkers, and watch heavy birds closely for panting.',
            ],
      farmTips,
      peakWindowNote,
      comfortPct,
      thiValue,
    };
  }

  // 2. Heat Caution
  if (
    temperatureC >= heatWarnAt ||
    apparentTempC >= heatWarnAt + 2 ||
    (temperatureC >= heatWarnAt - 2 && humidityPct >= 75)
  ) {
    return {
      severity: 'heat_warn',
      title: lang === 'bn' ? 'গরম ও গুমোট আবহাওয়ার সতর্কতা' : 'Heat & Humidity Stress Caution',
      subtitle:
        lang === 'bn'
          ? `অনুভূত তাপমাত্রা ${apparentTempC}°C (THI ${thiValue}) — দুপুরের দিকে পাখির গরমে ধকল হতে পারে।`
          : `Feels like ${apparentTempC}°C (THI ${thiValue}) — birds may face midday heat stress.`,
      actions:
        lang === 'bn'
          ? [
              'শেডের সব দিকের পর্দা খুলে পর্যাপ্ত ক্রস-ভেন্টিলেশন বা বাতাস চলাচলের ব্যবস্থা করুন।',
              'প্রতি ২–৩ ঘণ্টা পরপর ট্যাংকের গরম পানি ফেলে ঠান্ডা ও পরিষ্কার পানি দিন।',
              'তীব্র গরমের সময় টিকা দেওয়া বা পাখি ধরা/স্থানান্তর করা থেকে বিরত থাকুন।',
            ]
          : [
              'Open side curtains for cross-ventilation and keep airflow unobstructed.',
              'Flush warm pipe/drinker water every 2–3 hours with cool fresh water.',
              'Avoid handling, transporting, or vaccinating birds during midday heat.',
            ],
      farmTips,
      peakWindowNote,
      comfortPct,
      thiValue,
    };
  }

  // 3. Severe Cold Wave / Chilling Danger
  if (
    temperatureC <= coldDangerAt ||
    (temperatureC <= coldDangerAt + 3 && (humidityPct >= 85 || windKmh >= 18)) ||
    todayMinC <= coldDangerAt - 2
  ) {
    return {
      severity: 'cold_danger',
      title:
        lang === 'bn'
          ? 'তীব্র শৈত্যপ্রবাহ ও ঠান্ডাজনিত ঝুঁকি'
          : 'Cold Wave & Chilling Danger',
      subtitle:
        lang === 'bn'
          ? `তাপমাত্রা ${temperatureC}°C (সর্বনিম্ন ${todayMinC}°C) — ঠান্ডা লেগে শ্বাসকষ্ট ও বাচ্চা জমে যাওয়ার ঝুঁকি রয়েছে।`
          : `Temp is ${temperatureC}°C (low ${todayMinC}°C) — high risk of chilling and respiratory stress.`,
      actions:
        lang === 'bn'
          ? [
              'শেডের চারপাশের ত্রিপল/পলিথিন পর্দা নামিয়ে ঠান্ডা বাতাস আটকান, তবে গ্যাস বের হতে ওপরে সামান্য ফাঁকা রাখুন।',
              'ব্রুডার ও ছোট বাচ্চার ঘরে হিটার/বাল্ব বাড়ান এবং মেঝেতে শুকনো তুষের পুরু লিটার দিন।',
              'খুব সকালে হালকা কুসুম গরম পানি পান করতে দিন এবং ভেজা লিটার সাথে সাথে সরিয়ে ফেলুন।',
            ]
          : [
              'Drop side curtains tightly to block cold drafts while leaving a small top gap for ammonia exhaust.',
              'Increase brooder heat bulbs/lamps and keep deep, dry rice-husk litter on the floor.',
              'Serve slightly lukewarm drinking water early morning and remove damp litter immediately.',
            ],
      farmTips,
      peakWindowNote,
      comfortPct,
      thiValue,
    };
  }

  // 4. Cool / Night Chill Warning
  if (temperatureC <= coldWarnAt || todayMinC <= coldWarnAt - 3) {
    return {
      severity: 'cold_warn',
      title:
        lang === 'bn'
          ? 'ঠান্ডা ও রাতের হিমেল আবহাওয়া সতর্কতা'
          : 'Cool Weather & Night Chill Caution',
      subtitle:
        lang === 'bn'
          ? `আজ সর্বনিম্ন তাপমাত্রা ${todayMinC}°C পর্যন্ত নামতে পারে — সন্ধ্যা ও রাতে বাড়তি সতর্কতা দরকার।`
          : `Temperatures may drop to ${todayMinC}°C — prepare shed curtains before nightfall.`,
      actions:
        lang === 'bn'
          ? [
              'সূর্য ডোবার আগেই শেডের বাতাস ঢোকার দিকের পর্দা নামিয়ে দিন।',
              'ছোট বাচ্চা বা হাঁসের ছানা এক কোণে জড়ো হয়ে কাঁপছে কি না রাতে একবার পরীক্ষা করুন।',
              'মেঝে শুকনো রাখুন যাতে ঠান্ডা ও আর্দ্রতা একসাথে বেড়ে নিউমোনিয়া বা CRD না হয়।',
            ]
          : [
              'Lower windward shed curtains before sunset to prevent sudden night chill.',
              'Check young birds at night for huddling in corners and adjust warmth if needed.',
              'Keep bedding completely dry to prevent damp chill and respiratory infections.',
            ],
      farmTips,
      peakWindowNote,
      comfortPct,
      thiValue,
    };
  }

  // 5. Heavy Rain / Storm Warning
  if (isStormyCode || todayRainProb >= 70 || windKmh >= 28) {
    return {
      severity: 'rain_warn',
      title: lang === 'bn' ? 'বৃষ্টি ও ঝোড়ো হাওয়ার সতর্কতা' : 'Rain & Strong Wind Advisory',
      subtitle:
        lang === 'bn'
          ? `বৃষ্টির সম্ভাবনা ${todayRainProb}% ও বাতাস ${windKmh} কি.মি./ঘ. — শেড ভেজা ও লিটার স্যাঁতসেঁতে হতে পারে।`
          : `${todayRainProb}% rain chance with ${windKmh} km/h wind — watch for leaks and damp litter.`,
      actions:
        lang === 'bn'
          ? [
              'বৃষ্টির ছাঁট যেন ভেতরে না ঢোকে সেজন্য শেডের পর্দা ও টিনের চালের ছিদ্র পরীক্ষা করুন।',
              'ফিডের বস্তা মাটি থেকে উঁচু কাঠের পাটাতনের ওপর রাখুন যাতে ড্যাম্প না ধরে।',
              'বৃষ্টির সময় আর্দ্রতা বাড়ায় মেঝেতে চুন বা শুকনো তুষ ছিটিয়ে লিটার ঝরঝরে রাখুন।',
            ]
          : [
              'Check roof sheets and side curtains so rain spray cannot wet the flock.',
              'Keep feed sacks elevated on dry pallets away from damp walls or floor.',
              'Turn litter or sprinkle dry husk/lime if indoor humidity rises during rain.',
            ],
      farmTips,
      peakWindowNote,
      comfortPct,
      thiValue,
    };
  }

  // 6. Optimal Conditions
  return {
    severity: 'optimal',
    title:
      lang === 'bn'
        ? 'খামারের জন্য অনুকূল ও আরামদায়ক আবহাওয়া'
        : 'Optimal Shed Weather Conditions',
    subtitle:
      lang === 'bn'
        ? `তাপমাত্রা ${temperatureC}°C ও আর্দ্রতা ${humidityPct}% — পাখির বৃদ্ধি ও ডিম উৎপাদনের জন্য চমৎকার পরিবেশ।`
        : `${temperatureC}°C and ${humidityPct}% humidity — comfortable thermal range for growth and egg laying.`,
    actions:
      lang === 'bn'
        ? [
            'তাজা বাতাস চলাচলের জন্য পর্দা খোলা রাখুন এবং নিয়মিত সময় অনুযায়ী খাবার ও পানি দিন।',
            'আর্দ্রতা স্বাভাবিক রাখতে পানির পাত্রের নিচে পানি ছিটকে পড়া জায়গা পরিষ্কার রাখুন।',
            'ডিম উৎপাদন ও খাদ্য গ্রহণের স্বাভাবিক হার ঠিক আছে কি না তা খেয়াল রাখুন।',
          ]
        : [
            'Keep side curtains open for fresh airflow and maintain regular feeding schedules.',
            'Keep drinker areas clean and dry to hold shed humidity in the healthy zone.',
            'Great window for routine flock inspection, weighing, or scheduled vaccinations.',
          ],
    farmTips,
    peakWindowNote,
    comfortPct,
    thiValue,
  };
}
