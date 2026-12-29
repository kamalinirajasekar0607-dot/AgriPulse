const MULTILINGUAL_CROP_ALIASES: Array<{ canonical: string; aliases: string[] }> = [
  { canonical: 'Tomato', aliases: ['tomato', 'tomatoes', 'தக்காளி', 'టమాటో', 'టమోటా', 'തക്കാളി', 'टमाटर'] },
  { canonical: 'Strawberry', aliases: ['strawberry', 'strawberries', 'ஸ்ட்ராபெரி', 'స్ట్రాబెర్రీ', 'സ്ട്രോബെറി', 'स्ट्रॉबेरी'] },
  { canonical: 'Spinach', aliases: ['spinach', 'கீரை', 'பசலை', 'పాలకూర', 'ചീര', 'पालक'] },
  { canonical: 'Mango', aliases: ['mango', 'mangoes', 'மாம்பழம்', 'మామిడి', 'മാമ്പഴം', 'आम'] },
  { canonical: 'Banana', aliases: ['banana', 'bananas', 'வாழைப்பழம்', 'வாழை', 'అరటి', 'అరటిపండు', 'വാഴപ്പഴം', 'केला'] },
  { canonical: 'Okra', aliases: ['okra', 'ladyfinger', 'வெண்டைக்காய்', 'బెండకాయ', 'വെണ്ടയ്ക്ക', 'भिंडी'] },
  { canonical: 'Bell Pepper', aliases: ['bell pepper', 'capsicum', 'குடைமிளகாய்', 'క్యాప్సికం', 'ക്യാപ്സിക്കം', 'शिमला मिर्च'] },
  { canonical: 'Cauliflower', aliases: ['cauliflower', 'காலிஃப்ளவர்', 'కాలిఫ్లవర్', 'കോളിഫ്ലവർ', 'फूलगोभी'] },
  { canonical: 'Grapes', aliases: ['grapes', 'grape', 'திராட்சை', 'ద్రాక్ష', 'മുന്തിരി', 'अंगूर'] },
  { canonical: 'Apple', aliases: ['apple', 'apples', 'ஆப்பிள்', 'ఆపిల్', 'ആപ്പിൾ', 'सेब'] },
  { canonical: 'Potato', aliases: ['potato', 'potatoes', 'உருளைக்கிழங்கு', 'బంగాళాదుంప', 'ഉരുളക്കിഴങ്ങ്', 'आलू'] },
  { canonical: 'Onion', aliases: ['onion', 'onions', 'வெங்காயம்', 'ఉల్లిపాయ', 'ഉള്ളി', 'प्याज'] },
];

export function extractCropFromSpeech(spoken: string): string {
  const lower = spoken.trim().toLowerCase();
  for (const item of MULTILINGUAL_CROP_ALIASES) {
    if (item.aliases.some((alias) => lower.includes(alias.toLowerCase()))) {
      return item.canonical;
    }
  }
  return spoken.trim();
}

export function extractNumberFromSpeech(spoken: string): number | null {
  // Normalize Devanagari/Tamil/Telugu/Malayalam digits if present, plus ASCII digits
  const digitMap: Record<string, string> = {
    '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
    '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
    '௦': '0', '௧': '1', '௨': '2', '௩': '3', '௪': '4',
    '௫': '5', '௬': '6', '௭': '7', '௮': '8', '௯': '9',
    '౦': '0', '౧': '1', '౨': '2', '౩': '3', '౪': '4',
    '౫': '5', '౬': '6', '౭': '7', '౮': '8', '౯': '9',
    '൦': '0', '൧': '1', '൨': '2', '൩': '3', '൪': '4',
    '൫': '5', '൬': '6', '൭': '7', '൮': '8', '൯': '9',
  };

  const normalized = spoken
    .split('')
    .map((ch) => digitMap[ch] ?? ch)
    .join('');

  const match = normalized.match(/\d+(\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

function toIsoDate(date: Date): string {
  return date.toISOString().split('T')[0];
}

export function extractDateFromSpeech(spoken: string): string | null {
  const lower = spoken.trim().toLowerCase();
  const today = new Date();

  if (
    lower.includes('today') ||
    lower.includes('இன்று') ||
    lower.includes('ఈరోజు') ||
    lower.includes('ఈ రోజు') ||
    lower.includes('ഇന്ന്') ||
    lower.includes('आज')
  ) {
    return toIsoDate(today);
  }

  if (
    lower.includes('yesterday') ||
    lower.includes('நேற்று') ||
    lower.includes('నిన్న') ||
    lower.includes('ഇന്നലെ') ||
    lower.includes('कल')
  ) {
    const d = new Date(today.getTime() - 24 * 60 * 60 * 1000);
    return toIsoDate(d);
  }

  const daysAgo = extractNumberFromSpeech(lower);
  if (
    daysAgo !== null &&
    daysAgo <= 30 &&
    (lower.includes('day') ||
      lower.includes('நாள்') ||
      lower.includes('రోజు') ||
      lower.includes('ദിവസ') ||
      lower.includes('दिन'))
  ) {
    const d = new Date(today.getTime() - daysAgo * 24 * 60 * 60 * 1000);
    return toIsoDate(d);
  }

  const isoMatch = lower.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const candidate = `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    if (!Number.isNaN(Date.parse(candidate))) return candidate;
  }

  const dmyMatch = lower.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmyMatch) {
    const candidate = `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
    if (!Number.isNaN(Date.parse(candidate))) return candidate;
  }

  return null;
}
