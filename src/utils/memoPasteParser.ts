export interface ParsedMemoRow {
  name: string;
  qty: string;
  price: string;
  checked: boolean;
}

export interface ParsedBazarPasteResult {
  items: ParsedMemoRow[];
  suggestedTitle?: string;
}

const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function bnToEnDigits(str: string): string {
  return str.replace(/[০-৯]/g, (ch) => BN_DIGIT_MAP[ch] ?? ch);
}

const UNIT_PATTERN =
  '(?:kgs?|kilos?|gms?|grams?|mg|ltrs?|liters?|litres?|l|ml|pcs?|pieces?|pkts?|packs?|packets?|box(?:es)?|bottles?|btls?|jars?|cans?|bags?|sacks?|dozens?|doz|dz|bunches?|bundle|hali|pao|kg|g|কেজি|কিলো|গ্রাম|গ্রা\\.?|মিলি|লিটার|লি\\.?|পিস|টি|টা|প্যাকেট|প্যা\\.?|বক্স|বোতল|জার|ব্যাগ|বস্তা|ডজন|হালি|পোয়া|পোয়া|ছটাক|আটি|আঁটি|মুঠা|ছড়া|ছড়া|ভাগ|বোতল|কৌটা)';

const NUM_OR_WORD =
  '(?:আধা|হাফ|হাপ|দেড়|দেড়|আড়াই|আড়াই|সোয়া|সোয়া|পৌনে|এক|দুই|তিন|চার|পাঁচ|ছয়|ছয়|সাত|আট|নয়|নয়|দশ|half|quarter|one|two|three|four|five|[0-9০-৯]+(?:[.,/][0-9০-৯]+)?)';

const QTY_CORE_REGEX_STR = `(?:${NUM_OR_WORD}\\s*${UNIT_PATTERN})`;
const LEADING_QTY_REGEX = new RegExp(`^(${QTY_CORE_REGEX_STR})(?:\\s+|\\s*[-–:]\\s*)(.+)$`, 'i');
const TRAILING_QTY_REGEX = new RegExp(`^(.+?)(?:\\s*[-–:]\\s*|\\s+)(${QTY_CORE_REGEX_STR})$`, 'i');
const PAREN_QTY_REGEX = /^(.+?)\s*\(([^()]{1,36})\)\s*$/;
const SEP_QTY_REGEX = new RegExp(
  `^(.+?)\\s*[-–—:]\\s*(${QTY_CORE_REGEX_STR}|(?:[0-9০-৯]+(?:[.,/][0-9০-৯]+)?\\s*(?:${UNIT_PATTERN})?))$`,
  'i'
);

const LEADING_BULLET_REGEX =
  /^(?:[-*+•◦▪▫●○➤➢➣►▸✔✓✅☑☐□■🔸🔹🔺🔻📌📍👉🛒🧺🥦🥕🍅🥚🍚]|\[\s*[xX✓✔]?\s*\]|(?:[0-9০-৯]{1,2}\uFE0F?\u20E3)|(?:\(?[0-9০-৯]{1,3}[.)\-:]\s*))\s*/;

const HEADER_LINE_REGEX =
  /^(?:today(?:'s)?\s*)?(?:bazar|bazaar|grocery|groceries|shopping|market|memo)\s*(?:list|memo)?\s*[:ঃ\-–]?$|^(?:আজকের\s*)?(?:বাজারের?\s*(?:তালিকা|লিস্ট|মেমো)|বাজার|লিস্ট|তালিকা)\s*[:ঃ\-–]?$/i;

const ORTHOGRO_FOOTER_REGEX = /^[—\-–]+\s*orthogro\s*$/i;

function stripListPrefix(line: string): string {
  let out = line.trim();
  for (let i = 0; i < 4; i += 1) {
    const next = out.replace(LEADING_BULLET_REGEX, '').trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

function cleanNumericPrice(raw: string): string {
  const normalized = bnToEnDigits(raw).replace(/,/g, '').trim();
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return '';
  return String(Math.round(parsed * 100) / 100);
}

function parseSingleSegment(rawSegment: string): ParsedMemoRow | null {
  let text = stripListPrefix(rawSegment);
  if (!text || ORTHOGRO_FOOTER_REGEX.test(text)) return null;

  let price = '';

  // 1a. Explicit currency marker at end: "Potato 2kg ৳100", "Oil - 350 টাকা", "Milk 120tk", "Egg 50/-", "Sugar = 140"
  const explicitPricePatterns: RegExp[] = [
    new RegExp(
      `^(.+?)\\s*(?:[-–—:=]\\s*)?[৳$€£₹]\\s*([0-9০-৯][0-9০-৯,]*(?:\\.[0-9০-৯]+)?)\\s*(?:/-)?\\s*$`
    ),
    new RegExp(
      `^(.+?)\\s*(?:[-–—:=]\\s*)?([0-9০-৯][0-9০-৯,]*(?:\\.[0-9০-৯]+)?)\\s*(?:৳|\\$|€|£|₹|টাকা|taka|tk\\.?|bdt|/-)\\s*$`,
      'i'
    ),
    new RegExp(
      `^(.+?)\\s*(?::|=)\\s*([0-9০-৯][0-9০-৯,]*(?:\\.[0-9০-৯]+)?)\\s*$`
    ),
  ];

  for (const pat of explicitPricePatterns) {
    const m = text.match(pat);
    if (m && m[1]?.trim() && m[2]) {
      const p = cleanNumericPrice(m[2]);
      if (p) {
        text = m[1].trim();
        price = p;
        break;
      }
    }
  }

  // 1b. If no explicit currency marker yet, check trailing bare number ONLY when a separator or qty already precedes it
  if (!price) {
    const sepBarePrice = text.match(
      new RegExp(`^(.+\\S)\\s+(?:[-–—]\\s+)([0-9০-৯][0-9০-৯,]*(?:\\.[0-9০-৯]+)?)\\s*$`)
    );
    if (sepBarePrice && sepBarePrice[1] && sepBarePrice[2]) {
      const candidateLeft = sepBarePrice[1].trim();
      const candidateQtyMatch =
        candidateLeft.match(TRAILING_QTY_REGEX) || candidateLeft.match(PAREN_QTY_REGEX);
      if (candidateQtyMatch) {
        const p = cleanNumericPrice(sepBarePrice[2]);
        if (p) {
          text = candidateLeft;
          price = p;
        }
      }
    }
  }

  if (!price) {
    const qtyThenBarePrice = text.match(
      new RegExp(
        `^(.+?\\s+${QTY_CORE_REGEX_STR})\\s+([0-9০-৯][0-9০-৯,]*(?:\\.[0-9০-৯]+)?)\\s*$`,
        'i'
      )
    );
    if (qtyThenBarePrice && qtyThenBarePrice[1] && qtyThenBarePrice[2]) {
      const p = cleanNumericPrice(qtyThenBarePrice[2]);
      if (p) {
        text = qtyThenBarePrice[1].trim();
        price = p;
      }
    }
  }

  text = text.replace(/[\s\-–—:,;]+$/, '').trim();
  if (!text) return null;

  // 2. Extract quantity cleanly
  let name = text;
  let qty = '';

  const parenMatch = text.match(PAREN_QTY_REGEX);
  if (parenMatch && parenMatch[1]?.trim() && parenMatch[2]?.trim()) {
    name = parenMatch[1].trim();
    qty = parenMatch[2].trim();
  } else {
    const sepQtyMatch = text.match(SEP_QTY_REGEX);
    if (sepQtyMatch && sepQtyMatch[1]?.trim() && sepQtyMatch[2]?.trim()) {
      name = sepQtyMatch[1].trim();
      qty = sepQtyMatch[2].trim();
    } else {
      const trailingQtyMatch = text.match(TRAILING_QTY_REGEX);
      if (trailingQtyMatch && trailingQtyMatch[1]?.trim() && trailingQtyMatch[2]?.trim()) {
        name = trailingQtyMatch[1].trim();
        qty = trailingQtyMatch[2].trim();
      } else {
        const leadingQtyMatch = text.match(LEADING_QTY_REGEX);
        if (leadingQtyMatch && leadingQtyMatch[1]?.trim() && leadingQtyMatch[2]?.trim()) {
          qty = leadingQtyMatch[1].trim();
          name = leadingQtyMatch[2].trim();
        }
      }
    }
  }

  name = name.replace(/^[\s\-–—:]+|[\s\-–—:,;]+$/g, '').trim().slice(0, 120);
  qty = qty.replace(/^[\s\-–—:]+|[\s\-–—:,;]+$/g, '').trim().slice(0, 40);

  if (!name) return null;

  return {
    name,
    qty,
    price,
    checked: false,
  };
}

function splitLineSegments(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];

  // Handle inline numbered lists on a single line: "1. Rice 2. Oil 3. Sugar"
  const inlineNumberMatches = trimmed.match(/(?:^|\s)[0-9০-৯]{1,2}[.)]\s+/g);
  if (inlineNumberMatches && inlineNumberMatches.length >= 2) {
    const parts = trimmed
      .split(/(?:^|\s)(?=[0-9০-৯]{1,2}[.)]\s+)/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) return parts;
  }

  // Handle inline bullets: "• Rice • Oil • Potato" or "Rice | Oil | Potato"
  if (/[•◦▪|]/.test(trimmed)) {
    const bulletParts = trimmed
      .split(/\s*[•◦▪|]+\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (bulletParts.length >= 2) return bulletParts;
  }

  // Handle comma / semicolon / Bangla dari separated items without breaking "1,200"
  const commaParts = trimmed
    .split(/(?<!\d)(?<!\d[.,])\s*[,;।]\s*(?![0-9০-৯]{3}\b)/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (commaParts.length >= 2) {
    return commaParts;
  }

  return [trimmed];
}

export function parseBazarPasteText(rawText: string): ParsedBazarPasteResult {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return { items: [] };

  const rawLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !ORTHOGRO_FOOTER_REGEX.test(l));

  if (rawLines.length === 0) return { items: [] };

  let suggestedTitle: string | undefined;
  const workingLines = [...rawLines];

  // Detect optional heading line (e.g. "আজকের বাজার:", "Weekly Groceries:") when followed by other lines
  if (workingLines.length >= 2) {
    const first = workingLines[0];
    const endsWithColon = /[:ঃ]\s*$/.test(first) && !new RegExp(UNIT_PATTERN, 'i').test(first);
    if (HEADER_LINE_REGEX.test(first) || (endsWithColon && first.length <= 60)) {
      suggestedTitle = first.replace(/[:ঃ\-–\s]+$/, '').trim().slice(0, 120);
      workingLines.shift();
    }
  }

  const items: ParsedMemoRow[] = [];

  for (const line of workingLines) {
    const segments = splitLineSegments(line);
    for (const seg of segments) {
      const parsed = parseSingleSegment(seg);
      if (parsed) {
        items.push(parsed);
        if (items.length >= 200) break;
      }
    }
    if (items.length >= 200) break;
  }

  return {
    items,
    ...(suggestedTitle ? { suggestedTitle } : {}),
  };
}
