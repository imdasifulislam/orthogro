import type {
  AppLanguage,
  CurrencySymbol,
  Transaction,
  TransactionDraft,
} from '../types';
import { getTodayISO } from './format';
import type {
  AssistantCalculationResult,
  AssistantMemoDraft,
  AssistantNoteDraft,
} from './localAssistant';

export interface AssistantChatReply {
  title?: string;
  reply: string;
  followUps?: string[];
}

export interface AssistantChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export type AIAssistantResult =
  | { kind: 'transaction'; drafts: TransactionDraft[]; transcript?: string }
  | { kind: 'memo'; memo: AssistantMemoDraft; transcript?: string }
  | { kind: 'note'; note: AssistantNoteDraft; transcript?: string }
  | { kind: 'calculation'; calc: AssistantCalculationResult; transcript?: string }
  | { kind: 'chat'; chat: AssistantChatReply; transcript?: string }
  | { kind: 'unknown'; replyMessage?: string; transcript?: string }
  | { kind: 'api_error'; message: string; code?: string }
  | { kind: 'api_unavailable'; message: string }
  | { kind: 'network_offline' };

export interface PreparedImagePayload {
  mimeType: string;
  data: string; // raw base64 without data: prefix
  previewUrl: string;
  fileName: string;
}

const MAX_IMAGE_DIMENSION = 1280;
const JPEG_QUALITY = 0.82;

/**
 * Resizes and compresses a picked receipt/invoice photo onto a canvas so uploads
 * stay fast and crisp on mobile networks while fitting server payload limits.
 */
export async function prepareInvoiceImage(file: File): Promise<PreparedImagePayload> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image'));
      el.src = objectUrl;
    });

    let { naturalWidth: width, naturalHeight: height } = img;
    if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
      const scale = Math.min(MAX_IMAGE_DIMENSION / width, MAX_IMAGE_DIMENSION / height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas unavailable');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

    return {
      mimeType: 'image/jpeg',
      data: base64,
      previewUrl: dataUrl,
      fileName: file.name || 'invoice.jpg',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio recording'));
    reader.readAsDataURL(blob);
  });
}

function buildCompactStatsSummary(transactions: Transaction[], netWorth: number) {
  const todayISO = getTodayISO();
  const monthPrefix = todayISO.slice(0, 7);

  let thisMonthExpense = 0;
  let thisMonthIncome = 0;
  let openLentTotal = 0;
  let openBorrowTotal = 0;
  const thisMonthExpenseByCategory: Record<string, number> = {};
  const openDuesByPerson: Record<string, number> = {};

  for (const tx of transactions) {
    const amt = Number(tx.amount) || 0;
    const txDate = tx.rawDate || '';
    const inThisMonth = txDate.startsWith(monthPrefix);

    if (tx.type === 'expense' && inThisMonth) {
      thisMonthExpense += amt;
      const cat = tx.category || 'Others';
      thisMonthExpenseByCategory[cat] = (thisMonthExpenseByCategory[cat] || 0) + amt;
    } else if (tx.type === 'income' && inThisMonth) {
      thisMonthIncome += amt;
    } else if ((tx.type === 'lend' || tx.type === 'borrow') && !tx.resolved) {
      const rem =
        typeof tx.remainingBalance === 'number' && Number.isFinite(tx.remainingBalance)
          ? tx.remainingBalance
          : amt;
      if (rem > 0) {
        if (tx.type === 'lend') {
          openLentTotal += rem;
          const key = `${tx.title} (lent)`;
          openDuesByPerson[key] = (openDuesByPerson[key] || 0) + rem;
        } else {
          openBorrowTotal += rem;
          const key = `${tx.title} (borrow)`;
          openDuesByPerson[key] = (openDuesByPerson[key] || 0) + rem;
        }
      }
    }
  }

  return {
    netWorth,
    thisMonthExpense,
    thisMonthIncome,
    openLentTotal,
    openBorrowTotal,
    thisMonthExpenseByCategory,
    openDuesByPerson,
  };
}

export function buildAssistantContextPayload(params: {
  transactions: Transaction[];
  wallets: string[];
  savingsList: string[];
  walletBalances: Record<string, number>;
  netWorth: number;
  expenseCategories: string[];
  incomeCategories: string[];
  expenseSubCategories?: Record<string, string[]>;
  defaultEntry: TransactionDraft;
  currency: CurrencySymbol;
}) {
  const statsSummary = buildCompactStatsSummary(params.transactions, params.netWorth);
  return {
    wallets: params.wallets,
    savingsList: params.savingsList,
    expenseCategories: params.expenseCategories,
    incomeCategories: params.incomeCategories,
    expenseSubCategories: params.expenseSubCategories || {},
    walletBalances: params.walletBalances,
    currency: params.currency,
    defaultWallet: params.defaultEntry.wallet,
    defaultExpenseCategory: params.defaultEntry.category,
    defaultIncomeCategory: params.incomeCategories[0] || 'Others',
    statsSummary,
  };
}

export async function parseWithAIAssistant(params: {
  text?: string;
  image?: { mimeType: string; data: string };
  audio?: { mimeType: string; data: string };
  history?: AssistantChatTurn[];
  lang: AppLanguage;
  transactions: Transaction[];
  wallets: string[];
  savingsList: string[];
  walletBalances: Record<string, number>;
  netWorth: number;
  expenseCategories: string[];
  incomeCategories: string[];
  expenseSubCategories?: Record<string, string[]>;
  defaultEntry: TransactionDraft;
  currency: CurrencySymbol;
  signal?: AbortSignal;
}): Promise<AIAssistantResult> {
  const contextPayload = buildAssistantContextPayload(params);

  const timeoutController = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutController.abort(), 35_000);

  const handleExternalAbort = () => timeoutController.abort();
  params.signal?.addEventListener('abort', handleExternalAbort);

  try {
    const response = await fetch('/api/assistant/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: timeoutController.signal,
      body: JSON.stringify({
        text: params.text || '',
        image: params.image,
        audio: params.audio,
        history: params.history?.slice(-8),
        lang: params.lang,
        todayISO: getTodayISO(),
        context: contextPayload,
      }),
    });

    if (!response.ok) {
      let errMsg =
        params.lang === 'bn'
          ? 'AI বিশ্লেষণ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
          : 'AI could not process this request. Please try again.';
      let errCode = '';
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          const errData = (await response.json()) as { error?: string; code?: string };
          if (errData?.error) errMsg = errData.error;
          if (typeof errData?.code === 'string') errCode = errData.code;
        } catch {
          // Ignore malformed JSON error body
        }
      }

      if (
        response.status === 404 ||
        response.status === 405 ||
        (!errCode && !contentType.includes('application/json'))
      ) {
        return { kind: 'api_unavailable', message: errMsg };
      }

      return { kind: 'api_error', message: errMsg, code: errCode || undefined };
    }

    const data = (await response.json()) as {
      kind?: string;
      drafts?: TransactionDraft[];
      memo?: AssistantMemoDraft;
      note?: AssistantNoteDraft;
      calc?: AssistantCalculationResult;
      chat?: AssistantChatReply;
      replyMessage?: string;
      transcript?: string;
    };

    if (data.kind === 'transaction' && Array.isArray(data.drafts) && data.drafts.length > 0) {
      return {
        kind: 'transaction',
        drafts: data.drafts,
        transcript: data.transcript,
      };
    }
    if (data.kind === 'memo' && data.memo) {
      return {
        kind: 'memo',
        memo: data.memo,
        transcript: data.transcript,
      };
    }
    if (data.kind === 'note' && data.note) {
      return {
        kind: 'note',
        note: data.note,
        transcript: data.transcript,
      };
    }
    if (data.kind === 'calculation' && data.calc) {
      return {
        kind: 'calculation',
        calc: data.calc,
        transcript: data.transcript,
      };
    }
    if (data.kind === 'chat' && data.chat?.reply) {
      return {
        kind: 'chat',
        chat: data.chat,
        transcript: data.transcript,
      };
    }
    return {
      kind: 'unknown',
      replyMessage: data.replyMessage,
      transcript: data.transcript,
    };
  } catch (err) {
    if (params.signal?.aborted) {
      return { kind: 'unknown' };
    }
    // Network unreachable or device dropped offline
    if (err instanceof TypeError || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return { kind: 'network_offline' };
    }
    return {
      kind: 'api_error',
      message:
        params.lang === 'bn'
          ? 'AI রেসপন্স সময় শেষ হয়েছে। আবার চেষ্টা করুন।'
          : 'AI request timed out. Please try again.',
    };
  } finally {
    window.clearTimeout(timeoutId);
    params.signal?.removeEventListener('abort', handleExternalAbort);
  }
}
