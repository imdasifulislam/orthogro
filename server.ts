import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
  type Session,
} from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const PRIMARY_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_GEMINI_MODEL = 'gemini-4-hydrogen';
const LIVE_GEMINI_MODEL = 'gemini-4-live';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim() || '';

// Dedicated module-scope clients (Live API requires v1beta)
const textAi = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      httpOptions: {
        timeout: 12_000,
        headers: { 'User-Agent': 'aistudio-build' },
      },
    })
  : null;

const liveAi = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    })
  : null;

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/x-m4a',
  'audio/aac',
]);

const MAX_TEXT_CHARS = 8000;
const MAX_IMAGE_BASE64_CHARS = 11_000_000; // ~8MB raw image
const MAX_AUDIO_BASE64_CHARS = 8_500_000; // ~6MB raw audio
const MAX_LIVE_AUDIO_FRAME_CHARS = 131_072; // ~96KB PCM frame
const LIVE_SESSION_MAX_MS = 180_000; // 3 minutes
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 40;

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const existing = rateBuckets.get(ip);
  if (!existing || now >= existing.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    if (rateBuckets.size > 500) {
      for (const [k, v] of rateBuckets.entries()) {
        if (now >= v.resetAt) rateBuckets.delete(k);
      }
    }
    return false;
  }
  existing.count += 1;
  return existing.count > RATE_LIMIT_MAX_REQUESTS;
}

function sanitizeStringArray(value: unknown, maxItems = 60, maxLen = 60): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      const cleaned = item.trim().slice(0, maxLen);
      if (cleaned) out.push(cleaned);
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeNumberMap(value: unknown, maxEntries = 60): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  let count = 0;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const key = k.trim().slice(0, 60);
    if (key && typeof v === 'number' && Number.isFinite(v)) {
      out[key] = Math.round(v * 100) / 100;
      count += 1;
      if (count >= maxEntries) break;
    }
  }
  return out;
}

function sanitizeSubCategories(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string[]> = {};
  let count = 0;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const key = k.trim().slice(0, 60);
    if (!key) continue;
    const subs = sanitizeStringArray(v, 25, 50);
    if (subs.length > 0) {
      out[key] = subs;
      count += 1;
      if (count >= 40) break;
    }
  }
  return out;
}

function isValidBase64(data: string): boolean {
  return data.length > 0 && /^[A-Za-z0-9+/=\r\n]+$/.test(data);
}

function isValidISODate(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[,\s৳$€£₹]/g, '').trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function matchFromList(candidate: unknown, list: string[], fallback: string): string {
  if (typeof candidate !== 'string' || !candidate.trim()) return fallback;
  const trimmed = candidate.trim();
  const exact = list.find((item) => item === trimmed);
  if (exact) return exact;
  const ci = list.find((item) => item.toLowerCase() === trimmed.toLowerCase());
  if (ci) return ci;
  const partial = list.find(
    (item) =>
      item.toLowerCase().includes(trimmed.toLowerCase()) ||
      trimmed.toLowerCase().includes(item.toLowerCase())
  );
  return partial || fallback;
}

interface SanitizedContext {
  wallets: string[];
  savingsList: string[];
  allAccounts: string[];
  expenseCategories: string[];
  incomeCategories: string[];
  expenseSubCategories: Record<string, string[]>;
  walletBalances: Record<string, number>;
  currency: string;
  defaultWallet: string;
  defaultExpCat: string;
  defaultIncCat: string;
  cleanStats: {
    netWorth: number;
    thisMonthExpense: number;
    thisMonthIncome: number;
    openLentTotal: number;
    openBorrowTotal: number;
    thisMonthExpenseByCategory: Record<string, number>;
    openDuesByPerson: Record<string, number>;
  };
}

function sanitizeContext(rawCtx: unknown): SanitizedContext {
  const ctxObj =
    rawCtx && typeof rawCtx === 'object' ? (rawCtx as Record<string, unknown>) : {};

  const wallets = sanitizeStringArray(ctxObj.wallets, 40);
  const savingsList = sanitizeStringArray(ctxObj.savingsList, 40);
  const allAccounts = Array.from(new Set([...wallets, ...savingsList]));
  const expenseCategories = sanitizeStringArray(ctxObj.expenseCategories, 50);
  const incomeCategories = sanitizeStringArray(ctxObj.incomeCategories, 50);
  const expenseSubCategories = sanitizeSubCategories(ctxObj.expenseSubCategories);
  const walletBalances = sanitizeNumberMap(ctxObj.walletBalances, 60);
  const currency = typeof ctxObj.currency === 'string' ? ctxObj.currency.slice(0, 8) : '৳';
  const defaultWallet =
    typeof ctxObj.defaultWallet === 'string' && allAccounts.includes(ctxObj.defaultWallet)
      ? ctxObj.defaultWallet
      : wallets[0] || allAccounts[0] || 'Cash';
  const defaultExpCat =
    typeof ctxObj.defaultExpenseCategory === 'string' &&
    expenseCategories.includes(ctxObj.defaultExpenseCategory)
      ? ctxObj.defaultExpenseCategory
      : expenseCategories[0] || 'Personal';
  const defaultIncCat =
    typeof ctxObj.defaultIncomeCategory === 'string' &&
    incomeCategories.includes(ctxObj.defaultIncomeCategory)
      ? ctxObj.defaultIncomeCategory
      : incomeCategories[0] || 'Others';

  const statsSummary =
    ctxObj.statsSummary && typeof ctxObj.statsSummary === 'object'
      ? (ctxObj.statsSummary as Record<string, unknown>)
      : {};

  return {
    wallets,
    savingsList,
    allAccounts,
    expenseCategories,
    incomeCategories,
    expenseSubCategories,
    walletBalances,
    currency,
    defaultWallet,
    defaultExpCat,
    defaultIncCat,
    cleanStats: {
      netWorth:
        typeof statsSummary.netWorth === 'number' && Number.isFinite(statsSummary.netWorth)
          ? Math.round(statsSummary.netWorth * 100) / 100
          : 0,
      thisMonthExpense:
        typeof statsSummary.thisMonthExpense === 'number' &&
        Number.isFinite(statsSummary.thisMonthExpense)
          ? Math.round(statsSummary.thisMonthExpense * 100) / 100
          : 0,
      thisMonthIncome:
        typeof statsSummary.thisMonthIncome === 'number' &&
        Number.isFinite(statsSummary.thisMonthIncome)
          ? Math.round(statsSummary.thisMonthIncome * 100) / 100
          : 0,
      openLentTotal:
        typeof statsSummary.openLentTotal === 'number' &&
        Number.isFinite(statsSummary.openLentTotal)
          ? Math.round(statsSummary.openLentTotal * 100) / 100
          : 0,
      openBorrowTotal:
        typeof statsSummary.openBorrowTotal === 'number' &&
        Number.isFinite(statsSummary.openBorrowTotal)
          ? Math.round(statsSummary.openBorrowTotal * 100) / 100
          : 0,
      thisMonthExpenseByCategory: sanitizeNumberMap(statsSummary.thisMonthExpenseByCategory, 30),
      openDuesByPerson: sanitizeNumberMap(statsSummary.openDuesByPerson, 30),
    },
  };
}

function normalizeTransactionDrafts(
  rawList: unknown,
  ctx: SanitizedContext,
  todayISO: string
) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, 20)
    .map((item) => {
      const rawType = typeof item.type === 'string' ? item.type.toLowerCase().trim() : 'expense';
      const type: 'expense' | 'income' | 'transfer' | 'lend' | 'borrow' =
        rawType === 'income' ||
        rawType === 'transfer' ||
        rawType === 'lend' ||
        rawType === 'borrow'
          ? rawType
          : 'expense';

      const parsedAmt = toFiniteNumber(item.amount);
      const amountNum = parsedAmt !== null && parsedAmt > 0 ? Math.round(parsedAmt * 100) / 100 : 0;
      const parsedCharge = toFiniteNumber(item.charge);
      const chargeNum =
        parsedCharge !== null && parsedCharge > 0 ? Math.round(parsedCharge * 100) / 100 : 0;

      const category =
        type === 'income'
          ? matchFromList(item.category, ctx.incomeCategories, ctx.defaultIncCat)
          : type === 'expense'
          ? matchFromList(item.category, ctx.expenseCategories, ctx.defaultExpCat)
          : '';

      const availableSubs = category ? ctx.expenseSubCategories[category] || [] : [];
      const subCategory =
        type === 'expense' &&
        availableSubs.length > 0 &&
        typeof item.subCategory === 'string' &&
        item.subCategory.trim()
          ? matchFromList(item.subCategory, availableSubs, '')
          : '';

      const wallet = matchFromList(item.wallet, ctx.allAccounts, ctx.defaultWallet);
      const fallbackTo =
        ctx.savingsList[0] ||
        ctx.allAccounts.find((a) => a !== ctx.defaultWallet) ||
        ctx.defaultWallet;
      const fromWallet = matchFromList(
        item.fromWallet || item.wallet,
        ctx.allAccounts,
        ctx.defaultWallet
      );
      let toWallet = matchFromList(item.toWallet, ctx.allAccounts, fallbackTo);
      if (type === 'transfer' && toWallet === fromWallet && ctx.allAccounts.length > 1) {
        toWallet = ctx.allAccounts.find((a) => a !== fromWallet) || toWallet;
      }

      const title =
        typeof item.title === 'string' && item.title.trim()
          ? item.title.trim().slice(0, 120)
          : type === 'transfer'
          ? `${fromWallet} → ${toWallet}`
          : category || 'Transaction';

      return {
        id: null,
        type,
        title,
        amount: amountNum > 0 ? String(amountNum) : '',
        category,
        subCategory,
        wallet,
        fromWallet,
        toWallet,
        useCharge: chargeNum > 0,
        charge: chargeNum > 0 ? String(chargeNum) : '',
        date: isValidISODate(item.date) ? item.date : todayISO,
        note: typeof item.note === 'string' ? item.note.trim().slice(0, 500) : '',
      };
    })
    .filter((d) => d.amount !== '' || d.title.trim() !== '');
}

function normalizeMemoDraft(rawMemo: unknown, ctx: SanitizedContext, todayISO: string) {
  if (!rawMemo || typeof rawMemo !== 'object') return null;
  const m = rawMemo as Record<string, unknown>;
  const rawItems = Array.isArray(m.items) ? m.items : [];
  const items = rawItems
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .slice(0, 60)
    .map((it) => {
      const name = typeof it.name === 'string' ? it.name.trim().slice(0, 100) : '';
      const parsedPrice = toFiniteNumber(it.price);
      const priceNum =
        parsedPrice !== null && parsedPrice > 0 ? Math.round(parsedPrice * 100) / 100 : 0;
      return { name, price: priceNum > 0 ? String(priceNum) : '' };
    })
    .filter((it) => it.name !== '');

  if (items.length === 0) return null;

  return {
    date: isValidISODate(m.date) ? m.date : todayISO,
    category: matchFromList(m.category, ctx.expenseCategories, ctx.defaultExpCat),
    wallet: matchFromList(m.wallet, ctx.allAccounts, ctx.defaultWallet),
    note: typeof m.note === 'string' ? m.note.trim().slice(0, 200) : '',
    items,
  };
}

function normalizeNoteDraft(rawNote: unknown, lang: 'en' | 'bn', todayISO: string) {
  if (!rawNote || typeof rawNote !== 'object') return null;
  const n = rawNote as Record<string, unknown>;
  const content = typeof n.content === 'string' ? n.content.trim().slice(0, 4000) : '';
  const title = typeof n.title === 'string' ? n.title.trim().slice(0, 120) : '';
  if (!content && !title) return null;
  return {
    title: title || (lang === 'bn' ? 'ব্যক্তিগত নোট' : 'Quick Note'),
    content,
    date: isValidISODate(n.date) ? n.date : todayISO,
  };
}

function buildContextPromptSection(ctx: SanitizedContext, lang: 'en' | 'bn', todayISO: string): string {
  return `Today: ${todayISO}. UI language: ${lang === 'bn' ? 'Bangla (bn)' : 'English (en)'}. Currency: ${ctx.currency}.

USER ACCOUNTS & CATEGORIES (pick exact names from these lists):
- Wallets: ${JSON.stringify(ctx.wallets)}
- Savings / Deposit / Invest accounts: ${JSON.stringify(ctx.savingsList)}
- Expense Categories: ${JSON.stringify(ctx.expenseCategories)}
- Expense Sub-Categories: ${JSON.stringify(ctx.expenseSubCategories)}
- Income Categories: ${JSON.stringify(ctx.incomeCategories)}
- Defaults (use ONLY for receipt/SMS extraction when omitted, NOT when interactive details are missing): wallet=${JSON.stringify(ctx.defaultWallet)}, expCat=${JSON.stringify(ctx.defaultExpCat)}, incCat=${JSON.stringify(ctx.defaultIncCat)}

USER LIVE SNAPSHOT (use exact figures; never invent numbers):
- Balances: ${JSON.stringify(ctx.walletBalances)}
- Stats: ${JSON.stringify(ctx.cleanStats)}

ORTHOGRO APP FEATURES (for "how-to" questions):
- Home Dashboard: Net Worth breakdown, Wallets & Savings, Income vs Expense, Lend/Borrow tracker, Budget Goals (incl. 50/30/20 rule), Saving Goals, Charts, Recent Transactions.
- Transactions (+ button or Assistant): Expense (category & sub-category), Income, Transfer (including Savings/DPS/Invest deposits + optional Fee), Lend, Borrow (supports partial payments).
- Memo & Notepad Tab: Bazar Memo (itemized grocery lists + Cash Count mode + 1-tap Convert to Expense) & Personal Notes (checklists/lists/share).
- Calculator Tab & Settings: Accounts/Categories, Recurring Bills, Financial/Tax PDF/CSV Reports, Family/Partner Sharing, PIN Lock, EN/BN & Light/Dark Theme, Offline Local Assistant + Online AI / Live Voice / Receipt & SMS Scanner.`;
}

function parseModelJson(raw: string): Record<string, unknown> | null {
  let cleaned = raw.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  try {
    const obj = JSON.parse(cleaned) as unknown;
    return obj && typeof obj === 'object' && !Array.isArray(obj)
      ? (obj as Record<string, unknown>)
      : null;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        const sliced = cleaned.slice(firstBrace, lastBrace + 1);
        const obj = JSON.parse(sliced) as unknown;
        return obj && typeof obj === 'object' && !Array.isArray(obj)
          ? (obj as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : 0;
      const retryable = status === 429 || (status >= 500 && status < 600);
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }
  throw lastError;
}

// Live API Function Declarations
const PROPOSE_TRANSACTIONS_TOOL: FunctionDeclaration = {
  name: 'propose_transactions',
  description:
    'Opens the editable Transaction Preview Card in OrthoGro once ALL required details for 1 or more transactions are known (amount + purpose/category + wallet for expense/income; amount + fromWallet + toWallet for transfer/deposit; amount + person title + wallet for lend/borrow). Do NOT call until missing details are clarified with the user.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      transactions: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            type: {
              type: Type.STRING,
              description: 'One of: expense, income, transfer, lend, borrow',
            },
            title: { type: Type.STRING, description: 'Short descriptive title or person name' },
            amount: { type: Type.NUMBER, description: 'Positive numeric amount' },
            category: { type: Type.STRING, description: 'Exact category from user list' },
            subCategory: { type: Type.STRING, description: 'Matching sub-category if any' },
            wallet: { type: Type.STRING, description: 'Exact wallet/account name' },
            fromWallet: { type: Type.STRING, description: 'Source account for transfer/deposit' },
            toWallet: { type: Type.STRING, description: 'Destination account for transfer/deposit' },
            charge: { type: Type.NUMBER, description: 'Transfer/cash-out fee if any' },
            date: { type: Type.STRING, description: 'YYYY-MM-DD' },
            note: { type: Type.STRING, description: 'Optional extra note' },
          },
          required: ['type', 'title', 'amount'],
        },
      },
    },
    required: ['transactions'],
  },
};

const PROPOSE_MEMO_TOOL: FunctionDeclaration = {
  name: 'propose_memo',
  description: 'Opens an editable Bazar Memo (shopping list) preview card.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      date: { type: Type.STRING, description: 'YYYY-MM-DD' },
      category: { type: Type.STRING },
      wallet: { type: Type.STRING },
      note: { type: Type.STRING },
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            price: { type: Type.NUMBER },
          },
          required: ['name'],
        },
      },
    },
    required: ['items'],
  },
};

const PROPOSE_NOTE_TOOL: FunctionDeclaration = {
  name: 'propose_note',
  description: 'Opens an editable Personal Note preview card.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING },
      content: { type: Type.STRING },
      date: { type: Type.STRING, description: 'YYYY-MM-DD' },
    },
    required: ['content'],
  },
};

const CONFIRM_SAVE_PREVIEW_TOOL: FunctionDeclaration = {
  name: 'confirm_save_preview',
  description:
    'Saves the preview card currently open on screen. Call ONLY when a preview card was already created AND the user explicitly asks to save/confirm it now (e.g. "হ্যাঁ সেভ করো", "save it", "done save").',
  parameters: {
    type: Type.OBJECT,
    properties: {
      confirm: { type: Type.BOOLEAN },
    },
  },
};

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '14mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, aiConfigured: Boolean(GEMINI_API_KEY) });
  });

  app.post('/api/assistant/parse', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(clientIp)) {
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    if (!textAi) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Please check Settings > Secrets.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.', code: 'BAD_REQUEST' });
      return;
    }

    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    if (rawText.length > MAX_TEXT_CHARS) {
      res.status(400).json({ error: 'Input text is too long.', code: 'TEXT_TOO_LONG' });
      return;
    }

    const rawImage =
      body.image && typeof body.image === 'object'
        ? (body.image as Record<string, unknown>)
        : null;
    const rawAudio =
      body.audio && typeof body.audio === 'object'
        ? (body.audio as Record<string, unknown>)
        : null;

    let imageBlock: { type: 'image'; mime_type: string; data: string } | null = null;
    if (rawImage) {
      const mimeType =
        typeof rawImage.mimeType === 'string' ? rawImage.mimeType.toLowerCase().trim() : '';
      const data = typeof rawImage.data === 'string' ? rawImage.data.trim() : '';
      if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
        res.status(400).json({
          error: 'Unsupported image format. Please use JPG, PNG, or WebP.',
          code: 'INVALID_IMAGE',
        });
        return;
      }
      if (data.length > MAX_IMAGE_BASE64_CHARS || !isValidBase64(data)) {
        res.status(400).json({ error: 'Image is too large or invalid.', code: 'INVALID_IMAGE' });
        return;
      }
      imageBlock = { type: 'image', mime_type: mimeType, data };
    }

    let audioBlock: { type: 'audio'; mime_type: string; data: string } | null = null;
    if (rawAudio) {
      const baseMime =
        typeof rawAudio.mimeType === 'string'
          ? rawAudio.mimeType.toLowerCase().split(';')[0].trim()
          : '';
      const data = typeof rawAudio.data === 'string' ? rawAudio.data.trim() : '';
      if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
        res.status(400).json({ error: 'Unsupported audio format.', code: 'INVALID_AUDIO' });
        return;
      }
      if (data.length > MAX_AUDIO_BASE64_CHARS || !isValidBase64(data)) {
        res.status(400).json({
          error: 'Audio recording is too large or invalid.',
          code: 'INVALID_AUDIO',
        });
        return;
      }
      audioBlock = { type: 'audio', mime_type: baseMime, data };
    }

    if (!rawText && !imageBlock && !audioBlock) {
      res.status(400).json({
        error: 'Please provide text, voice audio, or an invoice image.',
        code: 'EMPTY_INPUT',
      });
      return;
    }

    const lang = body.lang === 'bn' ? 'bn' : 'en';
    const todayISO = isValidISODate(body.todayISO)
      ? body.todayISO
      : new Date().toISOString().slice(0, 10);

    const ctx = sanitizeContext(body.context);

    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const cleanHistory: Array<{ role: 'user' | 'assistant'; text: string }> = [];
    for (const item of rawHistory.slice(-8)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const role = obj.role === 'assistant' ? 'assistant' : obj.role === 'user' ? 'user' : null;
      const text = typeof obj.text === 'string' ? obj.text.trim().slice(0, 600) : '';
      if (role && text) {
        cleanHistory.push({ role, text });
      }
    }

    const historySection =
      cleanHistory.length > 0
        ? `\nRECENT CHAT HISTORY (combine answers across turns when finishing a transaction):\n${cleanHistory
            .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.text}`)
            .join('\n')}\n`
        : '';

    const systemInstruction = `You are OrthoGro's fast personal finance assistant (Bangla & English). Return ONLY valid raw JSON (no markdown fences).

${buildContextPromptSection(ctx, lang, todayISO)}
${historySection}
OUTPUT JSON SHAPES (pick ONE "kind" and include only relevant keys):
1) Transaction: {"kind":"transaction","transcript"?:string,"transactions":[{"type":"expense"|"income"|"transfer"|"lend"|"borrow","title":string,"amount":number,"category"?:string,"subCategory"?:string,"wallet"?:string,"fromWallet"?:string,"toWallet"?:string,"charge"?:number,"date"?:string,"note"?:string}]}
2) Bazar Memo (only when asked for bazar memo/shopping list): {"kind":"memo","transcript"?:string,"memo":{"date"?:string,"category"?:string,"wallet"?:string,"note"?:string,"items":[{"name":string,"price"?:number}]}}
3) Note: {"kind":"note","transcript"?:string,"note":{"title"?:string,"content":string,"date"?:string}}
4) Calculation / Single Balance Lookup: {"kind":"calculation","transcript"?:string,"calculation":{"expression":string,"answerText":string,"numericValue"?:number,"subtitle"?:string}}
5) Chat / Tips / App Guide / Missing-Detail Follow-up: {"kind":"chat","transcript"?:string,"chat":{"title"?:string,"reply":string,"followUps"?:string[]}}
6) Unknown (only gibberish/blank): {"kind":"unknown","transcript"?:string,"replyMessage":string}

CRITICAL SLOT-FILLING RULE (interactive accuracy):
- For Receipt/Invoice images, SMS screenshots, OR copied Bank/MFS SMS text (containing TrxID, A/C, Fee, Tk/BDT alert phrasing): extract immediately into "transaction" using exact merchant/TrxID/fee details.
- For natural typed/spoken transaction commands (NOT images or formal SMS alerts): check whether essential fields are present across the current message + RECENT CHAT HISTORY:
  * expense/income MUST specify BOTH: purpose/item/category AND wallet/account (e.g. Bkash, Cash, Bank).
  * transfer/deposit MUST specify: amount AND source/destination accounts (when ambiguous, e.g. just "ডিপোজিট ৫০০০" without from/to account).
  * lend/borrow MUST specify: person name AND wallet.
- If ANY essential field is missing (example: "আজ ১০০৳ খরচ করেছি" or "spent 500 today" without saying what for or which account), DO NOT guess or invent details! Return kind="chat" asking briefly (1-2 friendly sentences in user's language) for the missing details, and give 2 short tap-ready "followUps" combining real expense categories & user wallets (e.g. ["খাবার, বিকাশ থেকে", "বাজার, ক্যাশ থেকে"]).
- Once the user supplies the missing fields in a follow-up (using RECENT CHAT HISTORY), combine all details and immediately return kind="transaction"!

PARSING RULES:
- Transfers/Deposits (e.g. DPS/Savings deposit, bKash Cash Out to Cash, Bank Add Money): type="transfer", set fromWallet, toWallet, and charge if mentioned.
- Multiple SMS/items in one prompt -> extract all into "transactions".
- Dates: "আজ/today"->${todayISO}, "গতকাল/yesterday"->-1d, "পরশু"->-2d.
- Chat replies: plain clean text (NO "**" markdown), warm & concise (2-4 short lines or "- " bullets), matching user's language.`;

    const inputParts: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'audio'; mime_type: string; data: string }
    > = [];

    if (imageBlock) inputParts.push(imageBlock);
    if (audioBlock) inputParts.push(audioBlock);
    if (rawText) {
      inputParts.push({ type: 'text', text: rawText });
    } else if (imageBlock && !audioBlock) {
      inputParts.push({
        type: 'text',
        text: 'Extract all transaction details from this receipt, invoice, or payment/SMS screenshot into JSON.',
      });
    } else if (audioBlock && !imageBlock) {
      inputParts.push({
        type: 'text',
        text: 'Transcribe speech into "transcript" and return the appropriate JSON response.',
      });
    }

    try {
      const modelInput:
        | string
        | Array<
            | { type: 'text'; text: string }
            | { type: 'image'; mime_type: string; data: string }
            | { type: 'audio'; mime_type: string; data: string }
          > = !imageBlock && !audioBlock && rawText ? rawText : inputParts;

      const runModel = (modelName: string) =>
        textAi.interactions.create({
          model: modelName,
          input: modelInput,
          system_instruction: systemInstruction,
          ...(modelName === FALLBACK_GEMINI_MODEL
            ? { generation_config: { thinking_level: 'low' as const } }
            : {}),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
          },
          store: false,
        });

      let interaction;
      try {
        interaction = await withRetry(() => runModel(PRIMARY_GEMINI_MODEL), 2);
      } catch (primaryErr) {
        const pStatus =
          typeof primaryErr === 'object' && primaryErr !== null && 'status' in primaryErr
            ? Number((primaryErr as { status?: unknown }).status)
            : 0;
        const pMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        const shouldFailover =
          pStatus === 429 ||
          pStatus >= 500 ||
          pStatus === 0 ||
          /timeout|timed out|abort|high demand|UNAVAILABLE|503/i.test(pMsg);
        if (!shouldFailover) {
          throw primaryErr;
        }
        console.warn(
          '[Assistant AI] Primary model busy, failing over to fallback model:',
          pStatus || pMsg
        );
        interaction = await runModel(FALLBACK_GEMINI_MODEL);
      }

      const outputStr = interaction.output_text?.trim();
      if (!outputStr) {
        res.status(502).json({
          error: 'AI returned an empty response. Please try again.',
          code: 'EMPTY_AI_RESPONSE',
        });
        return;
      }

      const parsed = parseModelJson(outputStr);
      if (!parsed) {
        res.status(502).json({
          error: 'Could not read AI response format. Please try again.',
          code: 'INVALID_AI_JSON',
        });
        return;
      }

      const kind = typeof parsed.kind === 'string' ? parsed.kind : 'unknown';
      const transcript =
        typeof parsed.transcript === 'string' ? parsed.transcript.trim().slice(0, 1000) : undefined;
      const replyMessage =
        typeof parsed.replyMessage === 'string'
          ? parsed.replyMessage.replace(/\*\*/g, '').trim().slice(0, 300)
          : undefined;

      if (kind === 'transaction' && Array.isArray(parsed.transactions)) {
        const drafts = normalizeTransactionDrafts(parsed.transactions, ctx, todayISO);
        if (drafts.length > 0) {
          res.json({ kind: 'transaction', drafts, transcript });
          return;
        }
      }

      if (kind === 'memo') {
        const memo = normalizeMemoDraft(parsed.memo, ctx, todayISO);
        if (memo) {
          res.json({ kind: 'memo', memo, transcript });
          return;
        }
      }

      if (kind === 'note') {
        const note = normalizeNoteDraft(parsed.note, lang, todayISO);
        if (note) {
          res.json({ kind: 'note', note, transcript });
          return;
        }
      }

      if (kind === 'calculation' && parsed.calculation && typeof parsed.calculation === 'object') {
        const c = parsed.calculation as Record<string, unknown>;
        const answerText =
          typeof c.answerText === 'string' ? c.answerText.trim().slice(0, 240) : '';
        const expression =
          typeof c.expression === 'string'
            ? c.expression.trim().slice(0, 240)
            : rawText.slice(0, 240);
        const numericVal = toFiniteNumber(c.numericValue);
        if (answerText) {
          res.json({
            kind: 'calculation',
            calc: {
              expression,
              answerText,
              numericValue: numericVal !== null ? numericVal : undefined,
              subtitle: typeof c.subtitle === 'string' ? c.subtitle.trim().slice(0, 160) : undefined,
            },
            transcript,
          });
          return;
        }
      }

      if (kind === 'chat' && parsed.chat && typeof parsed.chat === 'object') {
        const ch = parsed.chat as Record<string, unknown>;
        const reply =
          typeof ch.reply === 'string'
            ? ch.reply.replace(/\*\*/g, '').trim().slice(0, 2400)
            : '';
        const title =
          typeof ch.title === 'string' ? ch.title.replace(/\*\*/g, '').trim().slice(0, 80) : undefined;
        const followUps = sanitizeStringArray(ch.followUps, 3, 90);
        if (reply) {
          res.json({
            kind: 'chat',
            chat: {
              title,
              reply,
              followUps: followUps.length > 0 ? followUps : undefined,
            },
            transcript,
          });
          return;
        }
      }

      res.json({ kind: 'unknown', replyMessage, transcript });
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : 500;
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('[Assistant AI] Gemini call failed:', status, errMsg);

      if (status === 400 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(errMsg)) {
        res.status(status === 403 ? 403 : 400).json({
          error:
            lang === 'bn'
              ? 'AI সার্ভিসে সংযোগ হয়নি। Settings > Secrets থেকে API key যাচাই করুন।'
              : 'AI request was rejected. Please verify your API key in Settings > Secrets.',
          code: 'API_KEY_ERROR',
        });
        return;
      }

      if (status === 429 || /RESOURCE_EXHAUSTED/i.test(errMsg)) {
        res.status(429).json({
          error:
            lang === 'bn'
              ? 'AI কোটা সাময়িকভাবে পূর্ণ। একটু পর আবার চেষ্টা করুন।'
              : 'AI rate limit reached. Please try again shortly.',
          code: 'QUOTA_EXCEEDED',
        });
        return;
      }

      res.status(502).json({
        error:
          lang === 'bn'
            ? 'AI বিশ্লেষণ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।'
            : 'AI analysis failed. Please try again.',
        code: 'AI_UPSTREAM_ERROR',
      });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  if (!IS_PROD) {
    if (process.env.DISABLE_HMR !== 'false') {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.on('upgrade', (request, socket, head) => {
    let pathname = '';
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      pathname = url.pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname === '/api/live-voice') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
      return;
    }

    const wsProtocol = request.headers['sec-websocket-protocol'];
    if (!IS_PROD && (wsProtocol === 'vite-hmr' || wsProtocol === 'vite-ping')) {
      return;
    }

    socket.destroy();
  });

  wss.on('connection', (clientWs: WebSocket, req: http.IncomingMessage) => {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
      req.socket.remoteAddress ||
      'unknown';

    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // Ignore write failures on closing socket
        }
      }
    };

    if (isRateLimited(clientIp)) {
      sendToClient({ type: 'error', message: 'Too many requests. Please wait a moment.' });
      clientWs.close(1008, 'Rate limited');
      return;
    }

    if (!liveAi) {
      sendToClient({
        type: 'error',
        message: 'Gemini API key is not configured on the server.',
      });
      clientWs.close(1011, 'API key missing');
      return;
    }

    let liveSession: Session | null = null;
    let isInitialized = false;
    let isClosed = false;
    let initTimer: NodeJS.Timeout | null = null;
    let maxSessionTimer: NodeJS.Timeout | null = null;

    const cleanup = () => {
      if (isClosed) return;
      isClosed = true;
      if (initTimer) {
        clearTimeout(initTimer);
        initTimer = null;
      }
      if (maxSessionTimer) {
        clearTimeout(maxSessionTimer);
        maxSessionTimer = null;
      }
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
    };

    initTimer = setTimeout(() => {
      if (!isInitialized && !isClosed) {
        sendToClient({ type: 'error', message: 'Voice session initialization timed out.' });
        clientWs.close(1008, 'Init timeout');
        cleanup();
      }
    }, 10_000);

    maxSessionTimer = setTimeout(() => {
      if (!isClosed) {
        sendToClient({ type: 'session_ended', reason: 'timeout' });
        clientWs.close(1000, 'Session time limit');
        cleanup();
      }
    }, LIVE_SESSION_MAX_MS);

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);

    clientWs.on('message', async (rawData) => {
      if (isClosed) return;
      let msg: Record<string, unknown>;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        const parsed = JSON.parse(text) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const msgType = typeof msg.type === 'string' ? msg.type : '';

      if (!isInitialized) {
        if (msgType !== 'init') return;
        isInitialized = true;
        if (initTimer) {
          clearTimeout(initTimer);
          initTimer = null;
        }

        const lang: 'en' | 'bn' = msg.lang === 'bn' ? 'bn' : 'en';
        const todayISO = isValidISODate(msg.todayISO)
          ? msg.todayISO
          : new Date().toISOString().slice(0, 10);
        const ctx = sanitizeContext(msg.context);

        const liveInstruction = `You are OrthoGro's warm, real-time voice personal finance assistant.
Speak clearly, naturally, and concisely (1-2 crisp spoken sentences per turn — fast interactive voice dialogue).
Default to ${lang === 'bn' ? 'natural everyday Bangla (বাংলা)' : 'natural English'}, or seamlessly match whichever language the user speaks.

${buildContextPromptSection(ctx, lang, todayISO)}

REAL-TIME INTERACTIVE SLOT-FILLING RULES:
1. When the user wants to add a transaction:
   - Check ALL required fields before calling "propose_transactions":
     * Expense / Income: needs (1) amount, (2) clear purpose/title & category, AND (3) wallet/account (e.g., Cash, Bkash, Bank).
     * Transfer / Deposit: needs (1) amount, (2) fromWallet, AND (3) toWallet (or savings account).
     * Lend / Borrow: needs (1) amount, (2) person name in title, AND (3) wallet.
   - If ANY required detail is missing (for instance user says "আজ ১০০ টাকা খরচ করেছি" or "Spent 500"), DO NOT call any tool yet and DO NOT guess a category or wallet! Instead ask concisely aloud for only the missing details (e.g., "১০০ টাকা কোন খাতে খরচ করেছেন আর কোন অ্যাকাউন্ট থেকে—যেমন ক্যাশ, বিকাশ নাকি ব্যাংক?").
   - Once the user answers (e.g., "খাবারে, বিকাশ থেকে"), immediately call "propose_transactions" combining everything from the conversation and tell the user in 1 short sentence that the preview card is ready on screen to check or save.
2. If the user asks to save/confirm after a preview card has already been shown ("হ্যাঁ সেভ করো", "save it"), call "confirm_save_preview" and immediately confirm aloud in 1 warm, clear sentence that the transaction has been added (e.g., "ট্রানজেকশন এড করা হয়েছে।" in Bangla or "Transaction has been added!" in English).
3. Support Bazar Memos ("propose_memo"), Notes ("propose_note"), Balance/Spending lookups (answer directly from USER LIVE SNAPSHOT), App Feature help, and Money Management tips.`;

        try {
          liveSession = await liveAi.live.connect({
            model: LIVE_GEMINI_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [
                {
                  functionDeclarations: [
                    PROPOSE_TRANSACTIONS_TOOL,
                    PROPOSE_MEMO_TOOL,
                    PROPOSE_NOTE_TOOL,
                    CONFIRM_SAVE_PREVIEW_TOOL,
                  ],
                },
              ],
              systemInstruction: liveInstruction,
            },
            callbacks: {
              onopen: () => {
                // Ready signal is sent right after liveSession resolves below
              },
              onmessage: (message: LiveServerMessage) => {
                if (isClosed) return;

                if (message.serverContent?.interrupted) {
                  sendToClient({ type: 'interrupted' });
                }

                const inText = message.serverContent?.inputTranscription?.text;
                if (typeof inText === 'string' && inText) {
                  sendToClient({ type: 'input_transcript', text: inText });
                }

                const outText = message.serverContent?.outputTranscription?.text;
                if (typeof outText === 'string' && outText) {
                  sendToClient({ type: 'output_transcript', text: outText });
                }

                const parts = message.serverContent?.modelTurn?.parts;
                if (Array.isArray(parts)) {
                  for (const part of parts) {
                    if (
                      part.inlineData?.data &&
                      typeof part.inlineData.mimeType === 'string' &&
                      part.inlineData.mimeType.startsWith('audio/pcm')
                    ) {
                      sendToClient({
                        type: 'audio',
                        data: part.inlineData.data,
                        mimeType: part.inlineData.mimeType,
                      });
                    }
                  }
                }

                if (message.serverContent?.turnComplete) {
                  sendToClient({ type: 'turn_complete' });
                }

                const calls = message.toolCall?.functionCalls;
                if (Array.isArray(calls) && calls.length > 0 && liveSession) {
                  const responses: Array<{
                    id?: string;
                    name?: string;
                    response: Record<string, unknown>;
                  }> = [];

                  for (const fc of calls) {
                    const args =
                      fc.args && typeof fc.args === 'object'
                        ? (fc.args as Record<string, unknown>)
                        : {};

                    if (fc.name === 'propose_transactions') {
                      const drafts = normalizeTransactionDrafts(args.transactions, ctx, todayISO);
                      if (drafts.length > 0) {
                        sendToClient({
                          type: 'preview',
                          preview: { kind: 'transaction', drafts },
                        });
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: { ok: true, count: drafts.length, drafts },
                        });
                      } else {
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: {
                            ok: false,
                            error: 'Need valid amount, category/purpose, and wallet.',
                          },
                        });
                      }
                    } else if (fc.name === 'propose_memo') {
                      const memo = normalizeMemoDraft(args, ctx, todayISO);
                      if (memo) {
                        sendToClient({
                          type: 'preview',
                          preview: { kind: 'memo', memo },
                        });
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: { ok: true, itemCount: memo.items.length },
                        });
                      } else {
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: { ok: false, error: 'Need at least one item for memo.' },
                        });
                      }
                    } else if (fc.name === 'propose_note') {
                      const note = normalizeNoteDraft(args, lang, todayISO);
                      if (note) {
                        sendToClient({
                          type: 'preview',
                          preview: { kind: 'note', note },
                        });
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: { ok: true },
                        });
                      } else {
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: { ok: false, error: 'Need note content.' },
                        });
                      }
                    } else if (fc.name === 'confirm_save_preview') {
                      sendToClient({ type: 'confirm_save' });
                      responses.push({
                        id: fc.id,
                        name: fc.name,
                        response: { ok: true },
                      });
                    }
                  }

                  if (responses.length > 0) {
                    try {
                      liveSession.sendToolResponse({ functionResponses: responses });
                    } catch {
                      // Ignore if session already closed
                    }
                  }
                }
              },
              onerror: (err: unknown) => {
                if (isClosed) return;
                const message =
                  err instanceof Error
                    ? err.message
                    : typeof err === 'object' && err !== null && 'message' in err
                    ? String((err as { message?: unknown }).message)
                    : 'Live voice connection error';
                console.error('[Live Voice] Gemini Live error:', message);
                sendToClient({
                  type: 'error',
                  message:
                    lang === 'bn'
                      ? 'লাইভ ভয়েস সংযোগে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
                      : 'Live voice connection interrupted. Please try again.',
                });
              },
              onclose: () => {
                if (!isClosed) {
                  sendToClient({ type: 'session_ended', reason: 'closed' });
                  clientWs.close(1000, 'Live closed');
                  cleanup();
                }
              },
            },
          });
          if (isClosed) {
            try {
              liveSession.close();
            } catch {
              // Ignore close errors
            }
            liveSession = null;
          } else {
            sendToClient({ type: 'ready' });
            const greetingText =
              lang === 'bn'
                ? 'হ্যালো! আমি আপনার অর্থগ্রো অ্যাসিস্ট্যান্ট। আজ আপনার হিসাব ও অর্থ ব্যবস্থাপনায় কীভাবে সাহায্য করতে পারি?'
                : "Hello! I'm your OrthoGro assistant. How can I help you manage your finances today?";
            try {
              liveSession.sendClientContent({
                turns: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: `Say this exact greeting warmly aloud right now and nothing else: "${greetingText}"`,
                      },
                    ],
                  },
                ],
                turnComplete: true,
              });
            } catch {
              // Ignore if live session closed immediately
            }
          }
        } catch (err) {
          console.error('[Live Voice] Failed to open Gemini Live session:', err);
          sendToClient({
            type: 'error',
            message:
              lang === 'bn'
                ? 'লাইভ ভয়েস চালু করা যায়নি। আবার চেষ্টা করুন।'
                : 'Could not start live voice session. Please try again.',
          });
          clientWs.close(1011, 'Gemini live failed');
          cleanup();
        }
        return;
      }

      if (!liveSession) return;

      if (msgType === 'audio') {
        const data = typeof msg.data === 'string' ? msg.data : '';
        if (data && data.length <= MAX_LIVE_AUDIO_FRAME_CHARS && isValidBase64(data)) {
          try {
            liveSession.sendRealtimeInput({
              audio: {
                data,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } catch {
            // Ignore transient closed-session writes
          }
        }
      } else if (msgType === 'text') {
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 2000) : '';
        if (text) {
          try {
            liveSession.sendClientContent({
              turns: [{ role: 'user', parts: [{ text }] }],
              turnComplete: true,
            });
          } catch {
            // Ignore transient closed-session writes
          }
        }
      } else if (msgType === 'stop') {
        clientWs.close(1000, 'Stopped by user');
        cleanup();
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`OrthoGro server running on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
