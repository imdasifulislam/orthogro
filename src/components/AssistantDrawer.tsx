import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Calculator,
  Camera,
  Check,
  ChevronDown,
  FileText,
  HelpCircle,
  Loader2,
  MessageSquareText,
  Mic,
  PhoneOff,
  Plus,
  Send,
  ShoppingBasket,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { getTranslations, useTranslation } from '../i18n';
import type {
  AppLanguage,
  BazarMemo,
  CategoryStyle,
  CurrencySymbol,
  Transaction,
  TransactionDraft,
} from '../types';
import {
  blobToBase64,
  buildAssistantContextPayload,
  parseWithAIAssistant,
  prepareInvoiceImage,
  type AssistantChatTurn,
  type PreparedImagePayload,
} from '../utils/aiAssistantClient';
import {
  isLiveVoiceSupported,
  LiveVoiceClient,
  type LiveVoiceStatus,
} from '../utils/liveVoiceClient';
import {
  CategoryIconBadge,
  getCategoryStyle,
  getExpenseOrSubCategoryStyle,
} from '../utils/categoryVisuals';
import { formatMoney } from '../utils/format';
import {
  type AssistantCalculationResult,
  type AssistantMemoDraft,
  type AssistantNoteDraft,
  interpretAssistantCommand,
} from '../utils/localAssistant';
import {
  type AddableItemKind,
  TransactionPickerDrawer,
  type TransactionPickerMode,
} from './TransactionPickerDrawer';

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: BrowserSpeechRecognitionResult;
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

const AI_FAB_POS_STORAGE_KEY = 'orthogro_ai_fab_pos_v1';
const AI_FAB_SIZE = 52;
const AI_FAB_MARGIN = 12;
const FALLBACK_VOICE_MAX_MS = 180_000; // 3 minutes

function cancelBrowserSpeech() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore synthesis cancel errors
  }
}

function pickBestSpeechVoice(lang: AppLanguage): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;
    if (lang === 'bn') {
      return (
        voices.find((v) => v.lang.toLowerCase().startsWith('bn-bd')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('bn')) ||
        null
      );
    }
    return (
      voices.find((v) => v.lang.toLowerCase() === 'en-us') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
      null
    );
  } catch {
    return null;
  }
}

interface AiFabRatioPos {
  xRatio: number;
  yRatio: number;
}

function getAiFabBounds() {
  if (typeof window === 'undefined') {
    return { minX: AI_FAB_MARGIN, maxX: 300, minY: 16, maxY: 600, vw: 375, vh: 740 };
  }
  const vw = Math.max(240, window.innerWidth);
  const vh = Math.max(320, window.innerHeight);
  const minX = AI_FAB_MARGIN;
  const maxX = Math.max(minX, vw - AI_FAB_SIZE - AI_FAB_MARGIN);
  const minY = 16;
  const maxY = Math.max(minY, vh - AI_FAB_SIZE - 16);
  return { minX, maxX, minY, maxY, vw, vh };
}

function clampAiFabPx(x: number, y: number): { x: number; y: number } {
  const { minX, maxX, minY, maxY } = getAiFabBounds();
  return {
    x: Math.round(Math.min(maxX, Math.max(minX, x))),
    y: Math.round(Math.min(maxY, Math.max(minY, y))),
  };
}

function getDefaultAiFabPx(): { x: number; y: number } {
  const { vw, vh } = getAiFabBounds();
  const isDesktop = vw >= 1024;
  return clampAiFabPx(
    vw - AI_FAB_SIZE - (isDesktop ? 24 : 16),
    vh - AI_FAB_SIZE - (isDesktop ? 24 : 80)
  );
}

function pxToAiFabRatio(pos: { x: number; y: number }): AiFabRatioPos {
  const { minX, maxX, minY, maxY } = getAiFabBounds();
  const clamped = clampAiFabPx(pos.x, pos.y);
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  return {
    xRatio: spanX > 0 ? (clamped.x - minX) / spanX : 1,
    yRatio: spanY > 0 ? (clamped.y - minY) / spanY : 1,
  };
}

function ratioToAiFabPx(ratio: AiFabRatioPos): { x: number; y: number } {
  const { minX, maxX, minY, maxY } = getAiFabBounds();
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  return clampAiFabPx(
    minX + Math.min(1, Math.max(0, ratio.xRatio)) * spanX,
    minY + Math.min(1, Math.max(0, ratio.yRatio)) * spanY
  );
}

function readSavedAiFabRatio(): AiFabRatioPos | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(AI_FAB_POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AiFabRatioPos> | null;
    if (
      parsed &&
      typeof parsed.xRatio === 'number' &&
      Number.isFinite(parsed.xRatio) &&
      typeof parsed.yRatio === 'number' &&
      Number.isFinite(parsed.yRatio)
    ) {
      return {
        xRatio: Math.min(1, Math.max(0, parsed.xRatio)),
        yRatio: Math.min(1, Math.max(0, parsed.yRatio)),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

interface AssistantDrawerProps {
  showButton: boolean;
  isReadOnlyPartner: boolean;
  transactions: Transaction[];
  wallets: string[];
  savingsList: string[];
  allAccountOptions?: string[];
  walletBalances: Record<string, number>;
  netWorth: number;
  expenseCategories: string[];
  incomeCategories: string[];
  expenseSubCategories?: Record<string, string[]>;
  categoryStyles?: Record<string, CategoryStyle>;
  defaultEntry: TransactionDraft;
  currency: CurrencySymbol;
  onAddListItem?: (
    type: 'wallet' | 'savings' | 'exp_cat' | 'inc_cat',
    name: string,
    style?: CategoryStyle
  ) => Promise<boolean>;
  onAddSubCategory?: (
    parentCat: string,
    subName: string,
    style?: CategoryStyle
  ) => Promise<boolean>;
  onSaveTransactions: (drafts: TransactionDraft[]) => Promise<boolean>;
  onOpenTransactionsInForm: (drafts: TransactionDraft[]) => void;
  onSaveMemo: (
    memo: Omit<BazarMemo, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onAddMemoAsExpense: (payload: {
    title: string;
    amount: number;
    category: string;
    wallet: string;
    rawDate: string;
    note: string;
  }) => Promise<void>;
  onSaveNote: (note: { title: string; content: string; date: string }) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onNavigateAfterSave?: (
    target: 'recent_transactions' | 'saved_memos' | 'saved_notes'
  ) => void;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  title?: string;
  followUps?: string[];
}

type ActivePreview =
  | { kind: 'transaction'; drafts: TransactionDraft[] }
  | { kind: 'memo'; memo: AssistantMemoDraft }
  | { kind: 'note'; note: AssistantNoteDraft }
  | { kind: 'calculation'; calc: AssistantCalculationResult }
  | { kind: 'unknown'; replyMessage?: string };

type AssistantPickerState =
  | {
      target: 'transaction';
      draftIndex: number;
      field: 'category' | 'subCategory' | 'wallet' | 'fromWallet' | 'toWallet';
    }
  | {
      target: 'memo';
      field: 'category' | 'wallet';
    };

export const AssistantDrawer: React.FC<AssistantDrawerProps> = ({
  showButton,
  isReadOnlyPartner,
  transactions,
  wallets,
  savingsList,
  allAccountOptions,
  walletBalances,
  netWorth,
  expenseCategories,
  incomeCategories,
  expenseSubCategories,
  categoryStyles,
  defaultEntry,
  currency,
  onAddListItem,
  onAddSubCategory,
  onSaveTransactions,
  onOpenTransactionsInForm,
  onSaveMemo,
  onAddMemoAsExpense,
  onSaveNote,
  onNotify,
  onNavigateAfterSave,
  isOpen: controlledIsOpen,
  onOpenChange,
}) => {
  const { lang } = useTranslation();
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const isOpen = controlledIsOpen !== undefined ? controlledIsOpen : internalIsOpen;
  const setIsOpen = (next: boolean) => {
    if (controlledIsOpen === undefined) {
      setInternalIsOpen(next);
    }
    onOpenChange?.(next);
  };
  const [showHelp, setShowHelp] = useState(false);
  const [inputText, setInputText] = useState('');
  const [assistantLang, setAssistantLang] = useState<AppLanguage>(lang);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [isListening, setIsListening] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [isAnalyzingAI, setIsAnalyzingAI] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [aiTranscript, setAiTranscript] = useState<string | null>(null);
  const [attachedImage, setAttachedImage] = useState<PreparedImagePayload | null>(null);
  const [scanningImageUrl, setScanningImageUrl] = useState<string | null>(null);
  const [preview, setPreview] = useState<ActivePreview | null>(null);
  const [chatMessages, setChatMessages] = useState<AssistantChatMessage[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activePicker, setActivePicker] = useState<AssistantPickerState | null>(null);
  const [liveVoiceStatus, setLiveVoiceStatus] = useState<LiveVoiceStatus>('idle');
  const [fabPos, setFabPos] = useState<{ x: number; y: number }>(() => {
    const saved = readSavedAiFabRatio();
    return saved ? ratioToAiFabPx(saved) : getDefaultAiFabPx();
  });
  const [isFabFaded, setIsFabFaded] = useState(false);
  const [isFabDragging, setIsFabDragging] = useState(false);
  const [welcomeStage, setWelcomeStage] = useState<'typing' | 'streaming' | 'done'>('done');
  const [welcomeCharCount, setWelcomeCharCount] = useState<number>(0);

  const assistantT = getTranslations(assistantLang);
  const welcomeGreetingText = isOnline
    ? assistantT.assistant.emptyPromptAi
    : assistantT.assistant.emptyPromptOffline;

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const liveVoiceRef = useRef<LiveVoiceClient | null>(null);
  const activeVoiceUserMsgIdRef = useRef<string | null>(null);
  const activeVoiceAiMsgIdRef = useRef<string | null>(null);
  const previewRef = useRef<ActivePreview | null>(null);
  previewRef.current = preview;
  const aiAbortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const fabFadeTimerRef = useRef<number | null>(null);
  const fabSuppressClickRef = useRef(false);
  const fabDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
    lastX: number;
    lastY: number;
  } | null>(null);
  const liveVoiceStatusRef = useRef<LiveVoiceStatus>('idle');
  liveVoiceStatusRef.current = liveVoiceStatus;
  const pendingPostSaveNavRef = useRef<'recent_transactions' | 'saved_memos' | 'saved_notes' | null>(
    null
  );
  const pendingPostSaveTimerRef = useRef<number | null>(null);
  const liveSaveTrackingRef = useRef(false);
  const liveSaveSawSpeakingRef = useRef(false);
  const liveSaveSawTurnCompleteRef = useRef(false);
  const fallbackVoiceActiveRef = useRef(false);
  const fallbackVoiceTimerRef = useRef<number | null>(null);
  const fallbackSpeechWatchdogRef = useRef<number | null>(null);
  const startFallbackListenRef = useRef<() => void>(() => {});
  const serverLiveVoiceRef = useRef<boolean | null>(null);

  const scheduleFabFade = () => {
    if (typeof window === 'undefined') return;
    if (fabFadeTimerRef.current !== null) {
      window.clearTimeout(fabFadeTimerRef.current);
    }
    setIsFabFaded(false);
    fabFadeTimerRef.current = window.setTimeout(() => {
      setIsFabFaded(true);
      fabFadeTimerRef.current = null;
    }, 4000);
  };

  useEffect(() => {
    if (!showButton || isOpen) {
      if (fabFadeTimerRef.current !== null) {
        window.clearTimeout(fabFadeTimerRef.current);
        fabFadeTimerRef.current = null;
      }
      setIsFabFaded(false);
      setIsFabDragging(false);
      fabDragRef.current = null;
      return;
    }
    scheduleFabFade();
    return () => {
      if (fabFadeTimerRef.current !== null) {
        window.clearTimeout(fabFadeTimerRef.current);
        fabFadeTimerRef.current = null;
      }
    };
  }, [showButton, isOpen]);

  useEffect(() => {
    const handleResize = () => {
      const saved = readSavedAiFabRatio();
      setFabPos((prev) => (saved ? ratioToAiFabPx(saved) : clampAiFabPx(prev.x, prev.y)));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setWelcomeStage('done');
      setWelcomeCharCount(0);
      return;
    }
    if (chatMessages.length > 0 || preview || showHelp) {
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      setWelcomeStage('done');
      setWelcomeCharCount(welcomeGreetingText.length);
      return;
    }

    setWelcomeStage('typing');
    setWelcomeCharCount(0);

    let streamTimer: number | null = null;
    const typingTimer = window.setTimeout(() => {
      setWelcomeStage('streaming');
      let count = 0;
      const total = welcomeGreetingText.length;
      streamTimer = window.setInterval(() => {
        count = Math.min(total, count + 2);
        setWelcomeCharCount(count);
        if (count >= total) {
          if (streamTimer !== null) {
            window.clearInterval(streamTimer);
            streamTimer = null;
          }
          setWelcomeStage('done');
        }
      }, 18);
    }, 220);

    return () => {
      window.clearTimeout(typingTimer);
      if (streamTimer !== null) {
        window.clearInterval(streamTimer);
      }
    };
  }, [isOpen, welcomeGreetingText, chatMessages.length, preview, showHelp]);

  const speechSupported = Boolean(getSpeechRecognitionCtor());
  const liveVoiceSupported = isLiveVoiceSupported();
  const mediaRecorderSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';
  const voiceAvailable =
    (isOnline && liveVoiceSupported) || speechSupported || (isOnline && mediaRecorderSupported);

  const allAccounts = allAccountOptions?.length ? allAccountOptions : [...wallets, ...savingsList];
  const getAccountStyle = (accountName: string) =>
    getCategoryStyle(
      categoryStyles,
      savingsList.includes(accountName) ? 'sav' : 'wal',
      accountName
    );

  useEffect(() => {
    setAssistantLang(lang);
  }, [lang]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const stopAudioStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  };

  const abortPendingAI = () => {
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    setIsAnalyzingAI(false);
    setScanningImageUrl(null);
  };

  const stopFallbackVoice = () => {
    fallbackVoiceActiveRef.current = false;
    if (fallbackVoiceTimerRef.current !== null) {
      window.clearTimeout(fallbackVoiceTimerRef.current);
      fallbackVoiceTimerRef.current = null;
    }
    if (fallbackSpeechWatchdogRef.current !== null) {
      window.clearTimeout(fallbackSpeechWatchdogRef.current);
      fallbackSpeechWatchdogRef.current = null;
    }
    cancelBrowserSpeech();
  };

  const stopLiveVoice = () => {
    stopFallbackVoice();
    if (liveVoiceRef.current) {
      liveVoiceRef.current.disconnect();
      liveVoiceRef.current = null;
    }
    activeVoiceUserMsgIdRef.current = null;
    activeVoiceAiMsgIdRef.current = null;
    setLiveVoiceStatus('idle');
  };

  useEffect(() => {
    return () => {
      stopFallbackVoice();
      if (liveVoiceRef.current) {
        liveVoiceRef.current.disconnect();
        liveVoiceRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors
        }
      }
      stopAudioStream();
      if (aiAbortRef.current) {
        aiAbortRef.current.abort();
        aiAbortRef.current = null;
      }
      if (pendingPostSaveTimerRef.current !== null) {
        window.clearTimeout(pendingPostSaveTimerRef.current);
        pendingPostSaveTimerRef.current = null;
      }
    };
  }, []);

  const stopListening = (discardAudio = false) => {
    stopLiveVoice();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      if (discardAudio) {
        mediaRecorderRef.current.onstop = null;
        audioChunksRef.current = [];
      }
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      if (discardAudio) {
        stopAudioStream();
      }
    }
    setIsListening(false);
    setIsRecordingAudio(false);
  };

  const clearPendingPostSave = () => {
    pendingPostSaveNavRef.current = null;
    liveSaveTrackingRef.current = false;
    liveSaveSawSpeakingRef.current = false;
    liveSaveSawTurnCompleteRef.current = false;
    if (pendingPostSaveTimerRef.current !== null) {
      window.clearTimeout(pendingPostSaveTimerRef.current);
      pendingPostSaveTimerRef.current = null;
    }
  };

  const finishPendingPostSaveNavigation = () => {
    const target = pendingPostSaveNavRef.current;
    clearPendingPostSave();
    if (!target) return;
    stopListening(true);
    abortPendingAI();
    setIsOpen(false);
    onNavigateAfterSave?.(target);
  };

  useEffect(() => {
    if (!pendingPostSaveNavRef.current || !liveSaveTrackingRef.current) return;
    if (liveVoiceStatus === 'speaking') {
      liveSaveSawSpeakingRef.current = true;
      return;
    }
    if (liveSaveSawTurnCompleteRef.current) {
      if (pendingPostSaveTimerRef.current !== null) {
        window.clearTimeout(pendingPostSaveTimerRef.current);
      }
      pendingPostSaveTimerRef.current = window.setTimeout(() => {
        finishPendingPostSaveNavigation();
      }, 450);
    }
  }, [liveVoiceStatus]);

  // Always restart fresh whenever the assistant is closed, and pre-warm backend when opened
  useEffect(() => {
    if (!isOpen) {
      clearPendingPostSave();
      stopListening(true);
      abortPendingAI();
      setInputText('');
      setAttachedImage(null);
      setScanningImageUrl(null);
      setPreview(null);
      setChatMessages([]);
      setShowHelp(false);
      setVoiceError(null);
      setStatusNote(null);
      setAiTranscript(null);
      setIsSubmitting(false);
      setActivePicker(null);
      setAssistantLang(lang);
      return;
    }

    if (typeof navigator === 'undefined' || navigator.onLine) {
      fetch('/api/health')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { liveVoice?: unknown } | null) => {
          if (data && typeof data.liveVoice === 'boolean') {
            serverLiveVoiceRef.current = data.liveVoice;
          }
        })
        .catch(() => {
          // Ignore pre-warm errors
        });
    }
  }, [isOpen, lang]);

  // Smoothly scroll chat thread to newest message
  useEffect(() => {
    if (!bodyScrollRef.current || (chatMessages.length === 0 && !isAnalyzingAI && liveVoiceStatus === 'idle')) return;
    bodyScrollRef.current.scrollTo({
      top: bodyScrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [chatMessages, isAnalyzingAI, liveVoiceStatus]);

  // Auto-resize textarea height neatly as user types or pastes multi-line SMS
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [inputText, isOpen]);

  const handleClose = () => {
    clearPendingPostSave();
    stopListening(true);
    abortPendingAI();
    setIsOpen(false);
  };

  const speakFallbackTurn = (
    text: string,
    speakLang: AppLanguage,
    options?: { resumeListen?: boolean; onDone?: () => void }
  ) => {
    const clean = text.trim();
    if (fallbackSpeechWatchdogRef.current !== null) {
      window.clearTimeout(fallbackSpeechWatchdogRef.current);
      fallbackSpeechWatchdogRef.current = null;
    }
    cancelBrowserSpeech();

    const finish = () => {
      if (fallbackSpeechWatchdogRef.current !== null) {
        window.clearTimeout(fallbackSpeechWatchdogRef.current);
        fallbackSpeechWatchdogRef.current = null;
      }
      if (options?.onDone) {
        options.onDone();
        return;
      }
      if (fallbackVoiceActiveRef.current) {
        setLiveVoiceStatus('listening');
        if (options?.resumeListen) {
          startFallbackListenRef.current();
        }
      } else {
        setLiveVoiceStatus('idle');
      }
    };

    if (
      !clean ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      finish();
      return;
    }

    setLiveVoiceStatus('speaking');
    let settled = false;
    let started = false;
    let startGuard: number | null = null;
    const settleOnce = () => {
      if (settled) return;
      settled = true;
      if (startGuard !== null) {
        window.clearTimeout(startGuard);
        startGuard = null;
      }
      finish();
    };

    try {
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = speakLang === 'bn' ? 'bn-BD' : 'en-US';
      const voice = pickBestSpeechVoice(speakLang);
      if (voice) utter.voice = voice;
      utter.rate = 1.06;
      utter.onstart = () => {
        started = true;
        if (startGuard !== null) {
          window.clearTimeout(startGuard);
          startGuard = null;
        }
      };
      utter.onend = settleOnce;
      utter.onerror = settleOnce;

      // If Android/browser TTS doesn't begin speaking within 550ms, start mic immediately instead of stalling
      startGuard = window.setTimeout(() => {
        startGuard = null;
        if (!started && !settled) {
          cancelBrowserSpeech();
          settleOnce();
        }
      }, 550);

      const maxWait = Math.min(12_000, Math.max(2000, clean.length * 80));
      fallbackSpeechWatchdogRef.current = window.setTimeout(() => {
        settleOnce();
      }, maxWait);

      window.speechSynthesis.speak(utter);
    } catch {
      settleOnce();
    }
  };

  const runOfflineCommand = (cleaned: string, effectiveLang: AppLanguage) => {
    const effectiveT = getTranslations(effectiveLang);
    const intent = interpretAssistantCommand(cleaned, {
      lang: effectiveLang,
      transactions,
      wallets,
      savingsList,
      walletBalances,
      netWorth,
      expenseCategories,
      incomeCategories,
      expenseSubCategories,
      defaultEntry,
      currency,
      t: effectiveT,
    });
    if (intent.kind === 'chat') {
      setPreview(null);
      setInputText('');
      setChatMessages((prev) => {
        const last = prev[prev.length - 1];
        const hasSameUser = last?.role === 'user' && last.text === cleaned;
        return [
          ...prev,
          ...(hasSameUser ? [] : [{ id: `u_${Date.now()}`, role: 'user' as const, text: cleaned }]),
          {
            id: `a_${Date.now() + 1}`,
            role: 'assistant' as const,
            title: intent.chat.title,
            text: intent.chat.reply,
            followUps: intent.chat.followUps,
          },
        ];
      });
      return intent;
    }
    setPreview(intent);
    return intent;
  };

  const runCommand = async (
    rawCommand: string,
    options?: {
      overrideLang?: AppLanguage;
      imageOverride?: PreparedImagePayload | null;
      audioPayload?: { mimeType: string; data: string };
    }
  ) => {
    const cleaned = rawCommand.trim();
    const imageToUse = options?.imageOverride !== undefined ? options.imageOverride : attachedImage;
    const audioToUse = options?.audioPayload;

    if (!cleaned && !imageToUse && !audioToUse) return;

    const effectiveLang = options?.overrideLang ?? assistantLang;
    const effectiveT = getTranslations(effectiveLang);
    setVoiceError(null);
    setStatusNote(null);
    setAiTranscript(null);
    setShowHelp(false);

    const currentlyOnline = typeof navigator === 'undefined' ? isOnline : navigator.onLine;
    setIsOnline(currentlyOnline);

    // Offline mode -> instant local rule-based assistant (exact previous offline mode)
    if (!currentlyOnline) {
      if (imageToUse && !cleaned) {
        setVoiceError(effectiveT.assistant.imageOfflineHint);
        return;
      }
      if (cleaned) {
        runOfflineCommand(cleaned, effectiveLang);
      }
      return;
    }

    // If live voice is currently active and user sent text/chip, forward directly into the live session!
    if (currentlyOnline && liveVoiceRef.current && liveVoiceStatus !== 'idle' && cleaned && !imageToUse && !audioToUse) {
      setInputText('');
      setPreview(null);
      activeVoiceUserMsgIdRef.current = null;
      activeVoiceAiMsgIdRef.current = null;
      setChatMessages((prev) => [
        ...prev,
        { id: `u_${Date.now()}`, role: 'user', text: cleaned },
      ]);
      liveVoiceRef.current.sendTextTurn(cleaned);
      return;
    }

    // Online mode -> fast Gemini server-side AI parser
    abortPendingAI();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setIsAnalyzingAI(true);
    setScanningImageUrl(imageToUse ? imageToUse.previewUrl : null);

    const historyPayload: AssistantChatTurn[] = chatMessages.slice(-8).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    const appendedOptimisticUser = Boolean(cleaned && !imageToUse && !audioToUse);
    if (appendedOptimisticUser) {
      setInputText('');
      setPreview(null);
      setChatMessages((prev) => [
        ...prev,
        { id: `u_${Date.now()}`, role: 'user', text: cleaned },
      ]);
    }

    try {
      const result = await parseWithAIAssistant({
        text: cleaned,
        image: imageToUse ? { mimeType: imageToUse.mimeType, data: imageToUse.data } : undefined,
        audio: audioToUse,
        history: historyPayload,
        lang: effectiveLang,
        transactions,
        wallets,
        savingsList,
        walletBalances,
        netWorth,
        expenseCategories,
        incomeCategories,
        expenseSubCategories,
        defaultEntry,
        currency,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      if (result.kind === 'network_offline') {
        setIsOnline(false);
        if (cleaned) {
          setStatusNote(effectiveT.assistant.offlineFallbackNote);
          runOfflineCommand(cleaned, effectiveLang);
        } else {
          setVoiceError(effectiveT.assistant.imageOfflineHint);
        }
        return;
      }

      if (result.kind === 'api_unavailable') {
        if (cleaned) {
          setStatusNote(effectiveT.assistant.localFallbackNote);
          const intent = runOfflineCommand(cleaned, effectiveLang);
          if (fallbackVoiceActiveRef.current) {
            if (intent.kind === 'chat') {
              speakFallbackTurn(intent.chat.reply, effectiveLang, { resumeListen: true });
            } else if (intent.kind === 'transaction' || intent.kind === 'memo' || intent.kind === 'note') {
              speakFallbackTurn(
                effectiveLang === 'bn'
                  ? 'প্রিভিউ কার্ড তৈরি হয়েছে। যাচাই করে সেভ করুন।'
                  : 'Preview card is ready. Please check and tap save.',
                effectiveLang,
                { resumeListen: false }
              );
            } else if (intent.kind === 'calculation') {
              speakFallbackTurn(intent.calc.answerText, effectiveLang, { resumeListen: true });
            }
          }
        } else {
          setVoiceError(result.message);
        }
        return;
      }

      if (result.kind === 'api_error') {
        setVoiceError(result.message);
        if (fallbackVoiceActiveRef.current) {
          stopFallbackVoice();
          setLiveVoiceStatus('idle');
        }
        return;
      }

      if (result.transcript) {
        setAiTranscript(result.transcript);
        if (!cleaned && result.kind !== 'chat') {
          setInputText(result.transcript);
        }
      }

      if (imageToUse) {
        setAttachedImage(null);
      }

      if (result.kind === 'chat') {
        const userDisplayText = !appendedOptimisticUser ? cleaned || result.transcript || '' : '';
        setPreview(null);
        setInputText('');
        setChatMessages((prev) => [
          ...prev,
          ...(userDisplayText
            ? [
                {
                  id: `u_${Date.now()}`,
                  role: 'user' as const,
                  text: userDisplayText,
                },
              ]
            : []),
          {
            id: `a_${Date.now() + 1}`,
            role: 'assistant' as const,
            title: result.chat.title,
            text: result.chat.reply,
            followUps: result.chat.followUps,
          },
        ]);
        if (fallbackVoiceActiveRef.current) {
          speakFallbackTurn(result.chat.reply, effectiveLang, { resumeListen: true });
        }
      } else if (result.kind === 'transaction') {
        setPreview({ kind: 'transaction', drafts: result.drafts });
        if (fallbackVoiceActiveRef.current) {
          speakFallbackTurn(
            effectiveLang === 'bn'
              ? 'প্রিভিউ কার্ড তৈরি হয়েছে। যাচাই করে সেভ বাটনে ট্যাপ করুন।'
              : 'Your preview card is ready on screen. Review it and tap save.',
            effectiveLang,
            { resumeListen: false }
          );
        }
      } else if (result.kind === 'memo') {
        setPreview({ kind: 'memo', memo: result.memo });
      } else if (result.kind === 'note') {
        setPreview({ kind: 'note', note: result.note });
      } else if (result.kind === 'calculation') {
        setPreview({ kind: 'calculation', calc: result.calc });
        if (fallbackVoiceActiveRef.current) {
          speakFallbackTurn(result.calc.answerText, effectiveLang, { resumeListen: true });
        }
      } else {
        setPreview({ kind: 'unknown', replyMessage: result.replyMessage });
        if (fallbackVoiceActiveRef.current && result.replyMessage) {
          speakFallbackTurn(result.replyMessage, effectiveLang, { resumeListen: true });
        }
      }
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setIsAnalyzingAI(false);
        setScanningImageUrl(null);
      }
    }
  };

  const handleSwitchAssistantLang = (nextLang: AppLanguage) => {
    if (isListening || isRecordingAudio || liveVoiceStatus !== 'idle') stopListening(true);
    setVoiceError(null);
    setAssistantLang(nextLang);
    if (preview && (preview.kind === 'calculation' || preview.kind === 'unknown') && inputText.trim()) {
      void runCommand(inputText, { overrideLang: nextLang });
    }
  };

  const runCommandRef = useRef(runCommand);
  runCommandRef.current = runCommand;

  const appendLiveTranscript = (role: 'user' | 'assistant', chunk: string) => {
    if (!chunk) return;
    if (role === 'user') {
      activeVoiceAiMsgIdRef.current = null;
      const existingId = activeVoiceUserMsgIdRef.current;
      if (existingId) {
        setChatMessages((prev) =>
          prev.map((m) => (m.id === existingId ? { ...m, text: m.text + chunk } : m))
        );
      } else {
        const nextId = `vu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        activeVoiceUserMsgIdRef.current = nextId;
        setChatMessages((prev) => [...prev, { id: nextId, role: 'user', text: chunk.trimStart() }]);
      }
    } else {
      activeVoiceUserMsgIdRef.current = null;
      const existingId = activeVoiceAiMsgIdRef.current;
      if (existingId) {
        setChatMessages((prev) =>
          prev.map((m) => (m.id === existingId ? { ...m, text: m.text + chunk } : m))
        );
      } else {
        const nextId = `va_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        activeVoiceAiMsgIdRef.current = nextId;
        setChatMessages((prev) => [
          ...prev,
          { id: nextId, role: 'assistant', text: chunk.trimStart() },
        ]);
      }
    }
  };

  const triggerLiveConfirmSaveRef = useRef<() => void>(() => {});

  const startLiveVoiceSession = async () => {
    if (liveVoiceStatus !== 'idle') {
      stopLiveVoice();
      return;
    }

    stopListening(true);
    abortPendingAI();
    setVoiceError(null);
    setStatusNote(null);
    setAiTranscript(null);
    setShowHelp(false);

    const client = new LiveVoiceClient({
      onStatusChange: (status) => {
        setLiveVoiceStatus(status);
      },
      onInputTranscript: (chunk) => {
        appendLiveTranscript('user', chunk);
      },
      onOutputTranscript: (chunk) => {
        appendLiveTranscript('assistant', chunk);
      },
      onTurnComplete: () => {
        activeVoiceUserMsgIdRef.current = null;
        activeVoiceAiMsgIdRef.current = null;
        if (liveSaveTrackingRef.current) {
          liveSaveSawTurnCompleteRef.current = true;
          if (pendingPostSaveNavRef.current && liveVoiceStatusRef.current !== 'speaking') {
            if (pendingPostSaveTimerRef.current !== null) {
              window.clearTimeout(pendingPostSaveTimerRef.current);
            }
            pendingPostSaveTimerRef.current = window.setTimeout(() => {
              finishPendingPostSaveNavigation();
            }, 450);
          }
        }
      },
      onPreview: (incoming) => {
        if (incoming.kind === 'transaction') {
          setPreview({ kind: 'transaction', drafts: incoming.drafts });
        } else if (incoming.kind === 'memo') {
          setPreview({ kind: 'memo', memo: incoming.memo });
        } else if (incoming.kind === 'note') {
          setPreview({ kind: 'note', note: incoming.note });
        }
      },
      onConfirmSave: () => {
        triggerLiveConfirmSaveRef.current();
      },
      onError: (msg) => {
        liveVoiceRef.current = null;
        setLiveVoiceStatus('idle');
        setVoiceError(msg);
      },
      onUnavailable: () => {
        serverLiveVoiceRef.current = false;
        liveVoiceRef.current = null;
        startFallbackVoiceSession();
      },
      onEnded: (reason) => {
        liveVoiceRef.current = null;
        activeVoiceUserMsgIdRef.current = null;
        activeVoiceAiMsgIdRef.current = null;
        setLiveVoiceStatus('idle');
        if (reason === 'timeout') {
          setStatusNote(getTranslations(assistantLang).assistant.liveSessionTimeoutNote);
        }
      },
    });

    liveVoiceRef.current = client;
    await client.connect({
      lang: assistantLang,
      context: buildAssistantContextPayload({
        transactions,
        wallets,
        savingsList,
        walletBalances,
        netWorth,
        expenseCategories,
        incomeCategories,
        expenseSubCategories,
        defaultEntry,
        currency,
      }),
    });
  };

  const startAudioRecordingForAI = async () => {
    const voiceA = getTranslations(assistantLang).assistant;
    if (!mediaRecorderSupported) {
      setVoiceError(voiceA.voiceUnsupported);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(
        (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        setIsRecordingAudio(false);
        setIsListening(false);
        stopAudioStream();
        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        if (chunks.length === 0) return;

        const mimeType = recorder.mimeType || preferredMime || 'audio/webm';
        const audioBlob = new Blob(chunks, { type: mimeType });
        if (audioBlob.size < 400) {
          setVoiceError(voiceA.voiceNoSpeech);
          return;
        }
        try {
          const base64 = await blobToBase64(audioBlob);
          void runCommandRef.current('', {
            audioPayload: { mimeType: mimeType.split(';')[0] || 'audio/webm', data: base64 },
          });
        } catch {
          setVoiceError(voiceA.voiceError);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingAudio(true);
      setIsListening(true);
    } catch {
      stopAudioStream();
      setIsRecordingAudio(false);
      setIsListening(false);
      setVoiceError(voiceA.voiceMicDenied);
    }
  };

  const startSpeechRecognitionTurn = () => {
    setVoiceError(null);
    const SpeechRecCtor = getSpeechRecognitionCtor();

    if (!SpeechRecCtor) {
      if (isOnline && mediaRecorderSupported) {
        void startAudioRecordingForAI();
      } else {
        stopFallbackVoice();
        setLiveVoiceStatus('idle');
        setVoiceError(getTranslations(assistantLang).assistant.voiceUnsupported);
      }
      return;
    }

    const recognition = new SpeechRecCtor();
    recognition.lang = assistantLang === 'bn' ? 'bn-BD' : 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    let gotFinalResult = false;
    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event) => {
      let fullText = '';
      let hasFinal = false;
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        if (res?.[0]?.transcript) {
          fullText += res[0].transcript;
        }
        if (res?.isFinal) {
          hasFinal = true;
        }
      }
      const trimmed = fullText.trim();
      setInputText(trimmed);
      if (hasFinal && trimmed) {
        gotFinalResult = true;
        void runCommandRef.current(trimmed);
      }
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      const voiceA = getTranslations(assistantLang).assistant;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        stopFallbackVoice();
        setLiveVoiceStatus('idle');
        setVoiceError(voiceA.voicePermissionDenied);
      } else if (event.error === 'no-speech') {
        if (!fallbackVoiceActiveRef.current) {
          setVoiceError(voiceA.voiceNoSpeech);
        }
      } else if (
        isOnline &&
        mediaRecorderSupported &&
        (event.error === 'network' || event.error === 'audio-capture' || event.error === 'language-not-supported')
      ) {
        gotFinalResult = true;
        void startAudioRecordingForAI();
      } else if (event.error !== 'aborted') {
        stopFallbackVoice();
        setLiveVoiceStatus('idle');
        setVoiceError(voiceA.voiceError);
      }
    };

    recognition.onend = () => {
      setIsListening(false);
      recognitionRef.current = null;
      if (fallbackVoiceActiveRef.current && !gotFinalResult) {
        stopFallbackVoice();
        setLiveVoiceStatus('idle');
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setIsListening(false);
      if (isOnline && mediaRecorderSupported) {
        void startAudioRecordingForAI();
      } else {
        stopFallbackVoice();
        setLiveVoiceStatus('idle');
        setVoiceError(getTranslations(assistantLang).assistant.voiceError);
      }
    }
  };

  const startFallbackVoiceSession = () => {
    stopListening(true);
    abortPendingAI();
    setVoiceError(null);
    setStatusNote(null);
    setAiTranscript(null);
    setShowHelp(false);

    fallbackVoiceActiveRef.current = true;
    if (fallbackVoiceTimerRef.current !== null) {
      window.clearTimeout(fallbackVoiceTimerRef.current);
    }
    fallbackVoiceTimerRef.current = window.setTimeout(() => {
      if (!fallbackVoiceActiveRef.current) return;
      stopListening(true);
      setStatusNote(getTranslations(assistantLang).assistant.liveSessionTimeoutNote);
    }, FALLBACK_VOICE_MAX_MS);

    const greetingText =
      assistantLang === 'bn'
        ? 'হ্যালো! আমি আপনার অর্থগ্রো অ্যাসিস্ট্যান্ট। আজ আপনার হিসাব ও অর্থ ব্যবস্থাপনায় কীভাবে সাহায্য করতে পারি?'
        : "Hello! I'm your OrthoGro assistant. How can I help you manage your finances today?";
    const quickSpokenIntro =
      assistantLang === 'bn'
        ? 'হ্যালো! বলুন, কীভাবে সাহায্য করতে পারি?'
        : 'Hi! How can I help today?';

    setChatMessages((prev) => [
      ...prev,
      { id: `va_greet_${Date.now()}`, role: 'assistant', text: greetingText },
    ]);
    speakFallbackTurn(quickSpokenIntro, assistantLang, { resumeListen: true });
  };

  startFallbackListenRef.current = startSpeechRecognitionTurn;

  const startListening = () => {
    if (liveVoiceStatus !== 'idle' || fallbackVoiceActiveRef.current || isListening || isRecordingAudio) {
      stopListening(false);
      return;
    }

    const currentlyOnline = typeof navigator === 'undefined' ? isOnline : navigator.onLine;
    setIsOnline(currentlyOnline);

    // If /api/health already reported liveVoice=false (e.g. Vercel), start interactive voice immediately with zero WS delay!
    if (currentlyOnline && serverLiveVoiceRef.current === false) {
      startFallbackVoiceSession();
      return;
    }

    // Online mode -> Real-Time Interactive Gemini Live two-way voice (auto-falls back if WS blocked)!
    if (currentlyOnline && liveVoiceSupported) {
      void startLiveVoiceSession();
      return;
    }

    startSpeechRecognitionTurn();
  };

  const handleImagePicked = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!isOnline) {
      setVoiceError(assistantT.assistant.imageOfflineHint);
      return;
    }

    setVoiceError(null);
    setStatusNote(null);
    try {
      const prepared = await prepareInvoiceImage(file);
      setAttachedImage(prepared);
      // Immediately scan the receipt if no text is being drafted
      if (!inputText.trim()) {
        void runCommand('', { imageOverride: prepared });
      }
    } catch {
      setVoiceError(assistantT.assistant.imageReadError);
    }
  };

  const handlePasteSmsAction = async () => {
    setVoiceError(null);
    setStatusNote(null);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        const clip = (await navigator.clipboard.readText()).trim();
        if (clip) {
          setInputText(clip);
          void runCommand(clip);
          return;
        }
      } catch {
        // Clipboard permission denied or unavailable; fall through to focusing input
      }
    }
    setStatusNote(assistantT.assistant.clipboardEmptyHint);
    inputRef.current?.focus();
  };

  const handleSaveTxPreview = async (fromVoiceTool = false) => {
    if (preview?.kind !== 'transaction') return;
    if (isReadOnlyPartner) {
      onNotify('info', assistantT.sharing.readOnlyToast);
      return;
    }
    const draftsToSave = preview.drafts;
    const liveClient = liveVoiceRef.current;
    const isVoiceLive = liveClient !== null && liveVoiceStatusRef.current !== 'idle';

    if (isVoiceLive) {
      liveSaveTrackingRef.current = true;
      liveSaveSawSpeakingRef.current = liveVoiceStatusRef.current === 'speaking';
      liveSaveSawTurnCompleteRef.current = false;
    }

    setIsSubmitting(true);
    try {
      const ok = await onSaveTransactions(draftsToSave);
      if (!ok) {
        clearPendingPostSave();
        return;
      }

      setPreview(null);
      setInputText('');

      const isFallbackVoice = fallbackVoiceActiveRef.current;

      if (isVoiceLive && liveClient) {
        pendingPostSaveNavRef.current = 'recent_transactions';
        if (!fromVoiceTool) {
          liveClient.sendTextTurn(
            assistantLang === 'bn'
              ? '[System note: User tapped Save and the transaction has been added. Say warmly aloud in 1 short sentence: "ট্রানজেকশন এড করা হয়েছে।" and nothing else.]'
              : '[System note: User tapped Save and the transaction has been added. Say warmly aloud in 1 short sentence: "Transaction has been added." and nothing else.]'
          );
        }
        if (liveSaveSawTurnCompleteRef.current && liveVoiceStatusRef.current !== 'speaking') {
          if (pendingPostSaveTimerRef.current !== null) {
            window.clearTimeout(pendingPostSaveTimerRef.current);
          }
          pendingPostSaveTimerRef.current = window.setTimeout(() => {
            finishPendingPostSaveNavigation();
          }, 450);
        } else {
          if (pendingPostSaveTimerRef.current !== null) {
            window.clearTimeout(pendingPostSaveTimerRef.current);
          }
          pendingPostSaveTimerRef.current = window.setTimeout(() => {
            finishPendingPostSaveNavigation();
          }, 6500);
        }
      } else if (isFallbackVoice) {
        const addedMsg =
          draftsToSave.length > 1
            ? assistantT.assistant.txAddedMultiChat.replace('{count}', String(draftsToSave.length))
            : assistantT.assistant.txAddedSingleChat;
        const spokenConfirm =
          assistantLang === 'bn' ? 'ট্রানজেকশন এড করা হয়েছে।' : 'Transaction has been added.';
        setChatMessages((prev) => [
          ...prev,
          {
            id: `saved_${Date.now()}`,
            role: 'assistant',
            text: addedMsg,
          },
        ]);
        pendingPostSaveNavRef.current = 'recent_transactions';
        speakFallbackTurn(spokenConfirm, assistantLang, {
          onDone: () => {
            finishPendingPostSaveNavigation();
          },
        });
      } else {
        const addedMsg =
          draftsToSave.length > 1
            ? assistantT.assistant.txAddedMultiChat.replace('{count}', String(draftsToSave.length))
            : assistantT.assistant.txAddedSingleChat;
        setChatMessages((prev) => [
          ...prev,
          {
            id: `saved_${Date.now()}`,
            role: 'assistant',
            text: addedMsg,
          },
        ]);
        pendingPostSaveNavRef.current = 'recent_transactions';
        if (pendingPostSaveTimerRef.current !== null) {
          window.clearTimeout(pendingPostSaveTimerRef.current);
        }
        pendingPostSaveTimerRef.current = window.setTimeout(() => {
          finishPendingPostSaveNavigation();
        }, 1250);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveMemoPreview = async (asExpense: boolean) => {
    if (preview?.kind !== 'memo') return;
    if (isReadOnlyPartner) {
      onNotify('info', assistantT.sharing.readOnlyToast);
      return;
    }
    const validItems = preview.memo.items
      .filter((it) => it.name.trim() !== '')
      .map((it) => {
        const parsed = parseFloat(it.price);
        return {
          name: it.name.trim(),
          price: Number.isFinite(parsed) && parsed > 0 ? parsed : 0,
        };
      });

    if (validItems.length === 0) {
      onNotify('error', assistantT.toasts.needMemoItem);
      return;
    }

    const total = validItems.reduce((s, it) => s + it.price, 0);
    if (asExpense && total <= 0) {
      onNotify('error', assistantT.toasts.needMemoPriceForExpense);
      return;
    }

    setIsSubmitting(true);
    try {
      if (asExpense) {
        const itemsDescription = validItems
          .map((i) => (i.price > 0 ? `${i.name}: ${formatMoney(i.price, currency)}` : i.name))
          .join('\n');
        await onAddMemoAsExpense({
          title:
            preview.memo.note.trim() || `${assistantT.memo.bazarMemoPrefix} (${preview.memo.date})`,
          amount: total,
          category: preview.memo.category,
          wallet: preview.memo.wallet,
          rawDate: preview.memo.date,
          note: itemsDescription,
        });
      } else {
        await onSaveMemo({
          date: preview.memo.date,
          category: preview.memo.category,
          wallet: preview.memo.wallet,
          items: validItems,
          total,
          note: preview.memo.note.trim(),
        });
      }
      setPreview(null);
      setInputText('');
      handleClose();
      onNavigateAfterSave?.(asExpense ? 'recent_transactions' : 'saved_memos');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveNotePreview = async () => {
    if (preview?.kind !== 'note') return;
    if (isReadOnlyPartner) {
      onNotify('info', assistantT.sharing.readOnlyToast);
      return;
    }
    if (!preview.note.title.trim() && !preview.note.content.trim()) {
      onNotify('error', assistantT.toasts.needNoteContent);
      return;
    }
    setIsSubmitting(true);
    try {
      await onSaveNote({
        title: preview.note.title.trim() || assistantT.common.untitled,
        content: preview.note.content.trim(),
        date: preview.note.date,
      });
      setPreview(null);
      setInputText('');
      handleClose();
      onNavigateAfterSave?.('saved_notes');
    } finally {
      setIsSubmitting(false);
    }
  };

  triggerLiveConfirmSaveRef.current = () => {
    const current = previewRef.current;
    if (!current || isSubmitting) return;
    if (current.kind === 'transaction') {
      void handleSaveTxPreview(true);
    } else if (current.kind === 'memo') {
      void handleSaveMemoPreview(false);
    } else if (current.kind === 'note') {
      void handleSaveNotePreview();
    }
  };

  const triggerExample = (example: string) => {
    void runCommand(example);
  };

  if (!showButton && !isOpen) return null;

  return (
    <>
      {/* Draggable Floating Assistant Orb */}
      {showButton && !isOpen && (
        <button
          type="button"
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            scheduleFabFade();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore capture errors on synthetic events
            }
            fabDragRef.current = {
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              originX: fabPos.x,
              originY: fabPos.y,
              moved: false,
              lastX: fabPos.x,
              lastY: fabPos.y,
            };
          }}
          onPointerMove={(e) => {
            const drag = fabDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            const dx = e.clientX - drag.startX;
            const dy = e.clientY - drag.startY;
            if (!drag.moved && Math.hypot(dx, dy) > 6) {
              drag.moved = true;
              setIsFabDragging(true);
            }
            if (drag.moved) {
              const clamped = clampAiFabPx(drag.originX + dx, drag.originY + dy);
              drag.lastX = clamped.x;
              drag.lastY = clamped.y;
              setFabPos(clamped);
            }
          }}
          onPointerUp={(e) => {
            const drag = fabDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {
              // Ignore release errors
            }
            if (drag.moved) {
              const finalPos = clampAiFabPx(drag.lastX, drag.lastY);
              setFabPos(finalPos);
              try {
                localStorage.setItem(
                  AI_FAB_POS_STORAGE_KEY,
                  JSON.stringify(pxToAiFabRatio(finalPos))
                );
              } catch {
                // Ignore storage errors
              }
              fabSuppressClickRef.current = true;
              window.setTimeout(() => {
                fabSuppressClickRef.current = false;
              }, 80);
            }
            fabDragRef.current = null;
            setIsFabDragging(false);
            scheduleFabFade();
          }}
          onPointerCancel={(e) => {
            const drag = fabDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            fabDragRef.current = null;
            setIsFabDragging(false);
            scheduleFabFade();
          }}
          onMouseEnter={scheduleFabFade}
          onFocus={scheduleFabFade}
          onClick={() => {
            if (fabSuppressClickRef.current) {
              fabSuppressClickRef.current = false;
              return;
            }
            setIsOpen(true);
            window.setTimeout(() => inputRef.current?.focus(), 60);
          }}
          style={{ left: `${fabPos.x}px`, top: `${fabPos.y}px` }}
          aria-label={assistantT.assistant.openAria}
          title={assistantT.assistant.title}
          className={`fixed z-[45] flex h-[52px] w-[52px] touch-none select-none items-center justify-center rounded-full bg-gradient-to-br from-[#1B9E6E] via-[#16845B] to-[#0D593D] text-white ring-1 ring-white/35 backdrop-blur-md transition-[opacity,transform,box-shadow] duration-500 ease-out focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] focus-visible:ring-offset-2 dark:from-emerald-500 dark:via-[#16845B] dark:to-emerald-900 dark:ring-emerald-300/30 ${
            isFabDragging
              ? 'scale-105 cursor-grabbing opacity-100 shadow-[0_14px_30px_-4px_rgba(22,132,91,0.7)]'
              : `${
                  isFabFaded ? 'opacity-50 hover:opacity-100' : 'opacity-100'
                } cursor-grab shadow-[0_8px_22px_-4px_rgba(22,132,91,0.52),0_2px_6px_rgba(16,42,67,0.18)] hover:scale-105 active:scale-95 dark:shadow-[0_10px_28px_-4px_rgba(0,0,0,0.65)]`
          }`}
        >
          <Bot className="h-[22px] w-[22px] drop-shadow-xs" />
        </button>
      )}

      {/* Assistant Command Sheet / Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={handleClose}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl dark:border-slate-800 dark:bg-slate-900"
          >
            {/* Header with Help/Info icon + EN/BN toggle + Close */}
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 dark:border-slate-800">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#16845B]/12 text-[#16845B] dark:bg-emerald-500/15 dark:text-emerald-400">
                  {isOnline ? <Sparkles className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-extrabold text-[#102A43] sm:text-base dark:text-slate-100">
                    {assistantT.assistant.title}
                  </h2>
                  <p className="flex items-center gap-1 truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {!isOnline && <WifiOff className="h-3 w-3 shrink-0 text-slate-400" />}
                    <span className="truncate">
                      {isOnline ? assistantT.assistant.subtitleAi : assistantT.assistant.subtitleOffline}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {/* Assistant UI + voice language toggle */}
                <div
                  role="group"
                  aria-label={assistantT.txForm.voiceSpeechLangAria}
                  className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800"
                >
                  <button
                    type="button"
                    aria-pressed={assistantLang === 'en'}
                    onClick={() => handleSwitchAssistantLang('en')}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition-colors ${
                      assistantLang === 'en'
                        ? 'bg-[#16845B] text-white'
                        : 'text-slate-500 hover:text-[#102A43] dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    aria-pressed={assistantLang === 'bn'}
                    onClick={() => handleSwitchAssistantLang('bn')}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition-colors ${
                      assistantLang === 'bn'
                        ? 'bg-[#16845B] text-white'
                        : 'text-slate-500 hover:text-[#102A43] dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    BN
                  </button>
                </div>

                {/* Help / Instructions toggle button */}
                <button
                  type="button"
                  onClick={() => setShowHelp((prev) => !prev)}
                  aria-label={assistantT.assistant.helpBtnAria}
                  title={assistantT.assistant.helpBtnAria}
                  aria-pressed={showHelp}
                  className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                    showHelp
                      ? 'bg-[#16845B] text-white'
                      : 'text-slate-500 hover:bg-slate-100 hover:text-[#102A43] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                  }`}
                >
                  <HelpCircle className="h-4.5 w-4.5" />
                </button>

                <button
                  type="button"
                  onClick={handleClose}
                  aria-label={assistantT.common.close}
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-[#102A43] dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </div>
            </div>

            {/* Scrollable Body: Help Guide OR Active Preview / Chat / Quick Starters */}
            <div ref={bodyScrollRef} className="flex-1 overflow-y-auto p-4 sm:p-5">
              {showHelp ? (
                <div className="space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-[#102A43] dark:text-slate-100">
                      {assistantT.assistant.helpTitle}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {assistantT.assistant.helpIntro}
                    </p>
                  </div>

                  {/* AI Mode Highlights */}
                  <div className="space-y-1.5 rounded-2xl border border-emerald-500/20 bg-emerald-50/50 p-3 dark:border-emerald-500/20 dark:bg-emerald-950/25">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#16845B] dark:text-emerald-400">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      <span>{assistantT.assistant.helpGroupAiSmart}</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {assistantT.assistant.helpAiSmartDesc}
                    </p>
                  </div>

                  {/* Group 1: Transactions */}
                  <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="text-xs font-bold text-[#16845B] dark:text-emerald-400">
                      {assistantT.assistant.helpGroupTx}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        assistantT.assistant.exTx1,
                        assistantT.assistant.exTx2,
                        assistantT.assistant.exDeposit,
                        assistantT.assistant.exTx3,
                        assistantT.assistant.exTx4,
                        ...(isOnline ? [assistantT.assistant.exSmsSample] : []),
                      ].map((ex) => (
                        <button
                          key={ex}
                          type="button"
                          onClick={() => triggerExample(ex)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-medium text-[#102A43] transition-colors hover:border-[#16845B] hover:bg-emerald-50/40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-500"
                        >
                          {ex}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Group 2: Bazar Memo */}
                  <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="text-xs font-bold text-[#16845B] dark:text-emerald-400">
                      {assistantT.assistant.helpGroupMemo}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[assistantT.assistant.exMemo1, assistantT.assistant.exMemo2].map((ex) => (
                        <button
                          key={ex}
                          type="button"
                          onClick={() => triggerExample(ex)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-medium text-[#102A43] transition-colors hover:border-[#16845B] hover:bg-emerald-50/40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-500"
                        >
                          {ex}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Group 3: Personal Notes */}
                  <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="text-xs font-bold text-[#16845B] dark:text-emerald-400">
                      {assistantT.assistant.helpGroupNote}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => triggerExample(assistantT.assistant.exNote1)}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-medium text-[#102A43] transition-colors hover:border-[#16845B] hover:bg-emerald-50/40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-500"
                      >
                        {assistantT.assistant.exNote1}
                      </button>
                    </div>
                  </div>

                  {/* Group 4: Calculations & Queries */}
                  <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="text-xs font-bold text-[#16845B] dark:text-emerald-400">
                      {assistantT.assistant.helpGroupCalc}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        assistantT.assistant.exCalc1,
                        assistantT.assistant.exCalc2,
                        assistantT.assistant.exCalc3,
                      ].map((ex) => (
                        <button
                          key={ex}
                          type="button"
                          onClick={() => triggerExample(ex)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-medium text-[#102A43] transition-colors hover:border-[#16845B] hover:bg-emerald-50/40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-500"
                        >
                          {ex}
                        </button>
                      ))}
                    </div>
                  </div>
                  {/* Group 5: AI Chat & Money Tips */}
                  <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="text-xs font-bold text-[#16845B] dark:text-emerald-400">
                      {assistantT.assistant.helpGroupChat}
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {assistantT.assistant.helpChatDesc}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[assistantT.assistant.exChatTips, assistantT.assistant.exChatApp].map((ex) => (
                        <button
                          key={ex}
                          type="button"
                          onClick={() => triggerExample(ex)}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-medium text-[#102A43] transition-colors hover:border-[#16845B] hover:bg-emerald-50/40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-500"
                        >
                          {ex}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : isAnalyzingAI && scanningImageUrl ? (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-50/40 p-4 text-center dark:border-emerald-500/25 dark:bg-emerald-950/20">
                  <div className="relative w-full max-w-[260px] overflow-hidden rounded-2xl border border-emerald-500/35 bg-slate-950/90 shadow-lg shadow-emerald-950/15">
                    <img
                      src={scanningImageUrl}
                      alt={assistantT.assistant.aiScanningReceipt}
                      className="max-h-[260px] w-full object-contain opacity-90"
                    />
                    {/* Subtle scanner tint & corner viewfinder brackets */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-emerald-950/15"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-2.5 left-2.5 h-5 w-5 rounded-tl-md border-t-2 border-l-2 border-emerald-400"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-2.5 right-2.5 h-5 w-5 rounded-tr-md border-t-2 border-r-2 border-emerald-400"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-2.5 left-2.5 h-5 w-5 rounded-bl-md border-b-2 border-l-2 border-emerald-400"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2.5 bottom-2.5 h-5 w-5 rounded-br-md border-r-2 border-b-2 border-emerald-400"
                    />
                    {/* Animated sweeping laser beam */}
                    <div aria-hidden="true" className="receipt-scan-beam" />
                  </div>

                  <div className="flex items-center gap-2 text-sm font-bold text-[#102A43] dark:text-slate-100">
                    <Loader2 className="h-4 w-4 animate-spin text-[#16845B] dark:text-emerald-400" />
                    <span>{assistantT.assistant.aiScanningReceipt}</span>
                  </div>

                  <button
                    type="button"
                    onClick={abortPendingAI}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {assistantT.assistant.aiCancelBtn}
                  </button>
                </div>
              ) : preview ? (
                /* --- ACTIVE PREVIEW CARD --- */
                <div className="space-y-3">
                  {chatMessages.length > 0 && (
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => setPreview(null)}
                        className="text-xs font-semibold text-slate-500 hover:text-[#16845B] dark:text-slate-400 dark:hover:text-emerald-400"
                      >
                        ← {assistantT.assistant.dismissPreviewBtn}
                      </button>
                    </div>
                  )}
                  {aiTranscript && (
                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-50/50 px-3 py-2 text-xs text-slate-700 dark:border-emerald-500/20 dark:bg-emerald-950/25 dark:text-slate-200">
                      <span className="font-bold text-[#16845B] dark:text-emerald-400">
                        {assistantT.assistant.aiHeardLabel}{' '}
                      </span>
                      <span>{aiTranscript}</span>
                    </div>
                  )}
                  {preview.kind === 'calculation' && (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#16845B] dark:text-emerald-400">
                        <Calculator className="h-4 w-4 shrink-0" />
                        <span>{assistantT.assistant.calcResultTitle}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {preview.calc.subtitle || preview.calc.expression}
                      </p>
                      <div className="font-mono-num mt-2 text-2xl font-extrabold text-[#102A43] dark:text-slate-100">
                        {preview.calc.answerText}
                      </div>

                      {preview.calc.numericValue !== undefined &&
                        preview.calc.numericValue > 0 &&
                        !preview.calc.subtitle && (
                          <button
                            type="button"
                            onClick={() => {
                              onOpenTransactionsInForm([
                                {
                                  ...defaultEntry,
                                  type: 'expense',
                                  amount: String(preview.calc.numericValue),
                                  title: preview.calc.expression,
                                },
                              ]);
                              handleClose();
                            }}
                            className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#102A43] hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                          >
                            <Plus className="h-3.5 w-3.5 text-[#16845B] dark:text-emerald-400" />
                            <span>{assistantT.assistant.calcUseAsExpense}</span>
                          </button>
                        )}
                    </div>
                  )}

                  {preview.kind === 'transaction' && (
                    <div className="space-y-3">
                      <div className="text-xs font-bold text-[#16845B] dark:text-emerald-400">
                        {assistantT.assistant.previewTxTitle} ({preview.drafts.length})
                      </div>

                      {preview.drafts.map((draft, idx) => {
                        const updateDraft = (patch: Partial<TransactionDraft>) => {
                          setPreview((prev) => {
                            if (prev?.kind !== 'transaction') return prev;
                            return {
                              kind: 'transaction',
                              drafts: prev.drafts.map((d, i) =>
                                i === idx ? { ...d, ...patch } : d
                              ),
                            };
                          });
                        };

                        return (
                          <div
                            key={idx}
                            className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                          >
                            {preview.drafts.length > 1 && (
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-[11px] font-bold text-slate-500">
                                  {assistantT.assistant.entryWord} #{idx + 1}
                                </div>
                                <button
                                  type="button"
                                  aria-label={assistantT.assistant.removeEntryAria}
                                  onClick={() =>
                                    setPreview((prev) => {
                                      if (prev?.kind !== 'transaction') return prev;
                                      const remaining = prev.drafts.filter((_, i) => i !== idx);
                                      return remaining.length > 0
                                        ? { kind: 'transaction', drafts: remaining }
                                        : null;
                                    })
                                  }
                                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}

                            <div className="grid grid-cols-2 gap-2">
                              <select
                                value={draft.type}
                                onChange={(e) => {
                                  const nextType = e.target.value as TransactionDraft['type'];
                                  const nextPatch: Partial<TransactionDraft> = {
                                    type: nextType,
                                    subCategory: '',
                                  };
                                  if (nextType === 'income' && !incomeCategories.includes(draft.category)) {
                                    nextPatch.category = incomeCategories[0] || 'Others';
                                  } else if (
                                    nextType === 'expense' &&
                                    !expenseCategories.includes(draft.category)
                                  ) {
                                    nextPatch.category = expenseCategories[0] || 'Personal';
                                  }
                                  updateDraft(nextPatch);
                                }}
                                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-[#102A43] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              >
                                <option value="expense">{assistantT.common.expense}</option>
                                <option value="income">{assistantT.common.income}</option>
                                <option value="transfer">{assistantT.common.transfer}</option>
                                <option value="lend">{assistantT.common.lend}</option>
                                <option value="borrow">{assistantT.common.borrow}</option>
                              </select>

                              <input
                                type="date"
                                value={draft.date}
                                onChange={(e) => updateDraft({ date: e.target.value })}
                                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-[#102A43] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="text"
                                placeholder={assistantT.txForm.titleLabel}
                                value={draft.title}
                                onChange={(e) => updateDraft({ title: e.target.value })}
                                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-[#102A43] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                              <input
                                type="number"
                                step="any"
                                min="0.01"
                                placeholder={`${assistantT.txForm.amountLabel} (${currency})`}
                                value={draft.amount}
                                onChange={(e) => updateDraft({ amount: e.target.value })}
                                className="font-mono-num min-h-[42px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-[#102A43] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </div>

                            {draft.type === 'transfer' ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  aria-label={assistantT.txForm.fromAccount}
                                  onClick={() =>
                                    setActivePicker({
                                      target: 'transaction',
                                      draftIndex: idx,
                                      field: 'fromWallet',
                                    })
                                  }
                                  className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/80"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <CategoryIconBadge
                                      style={getAccountStyle(draft.fromWallet)}
                                      size="sm"
                                    />
                                    <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                      {draft.fromWallet}
                                    </span>
                                  </span>
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                </button>

                                <span
                                  aria-hidden="true"
                                  className="shrink-0 text-xs font-semibold text-slate-400 dark:text-slate-500"
                                >
                                  →
                                </span>

                                <button
                                  type="button"
                                  aria-label={assistantT.txForm.toAccount}
                                  onClick={() =>
                                    setActivePicker({
                                      target: 'transaction',
                                      draftIndex: idx,
                                      field: 'toWallet',
                                    })
                                  }
                                  className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/80"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <CategoryIconBadge
                                      style={getAccountStyle(draft.toWallet)}
                                      size="sm"
                                    />
                                    <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                      {draft.toWallet}
                                    </span>
                                  </span>
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                </button>
                              </div>
                            ) : draft.type === 'expense' ? (
                              <div className="space-y-2">
                                <div className="grid grid-cols-2 gap-2">
                                  <button
                                    type="button"
                                    aria-label={assistantT.common.category}
                                    onClick={() =>
                                      setActivePicker({
                                        target: 'transaction',
                                        draftIndex: idx,
                                        field: 'category',
                                      })
                                    }
                                    className="flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/80"
                                  >
                                    <span className="flex min-w-0 items-center gap-2">
                                      <CategoryIconBadge
                                        style={getCategoryStyle(categoryStyles, 'exp', draft.category)}
                                        size="sm"
                                      />
                                      <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                        {draft.category}
                                      </span>
                                    </span>
                                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  </button>

                                  <button
                                    type="button"
                                    aria-label={assistantT.txForm.subCategoryLabel}
                                    onClick={() =>
                                      setActivePicker({
                                        target: 'transaction',
                                        draftIndex: idx,
                                        field: 'subCategory',
                                      })
                                    }
                                    className="flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/80"
                                  >
                                    <span className="flex min-w-0 items-center gap-2">
                                      <CategoryIconBadge
                                        style={getExpenseOrSubCategoryStyle(
                                          categoryStyles,
                                          draft.category,
                                          draft.subCategory
                                        )}
                                        size="sm"
                                      />
                                      <span
                                        className={`truncate text-xs ${
                                          draft.subCategory
                                            ? 'font-bold text-[#102A43] dark:text-slate-100'
                                            : 'font-semibold text-slate-500 dark:text-slate-400'
                                        }`}
                                      >
                                        {draft.subCategory || assistantT.txForm.subCategoryChipPlaceholder}
                                      </span>
                                    </span>
                                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  aria-label={assistantT.txForm.walletAccount}
                                  onClick={() =>
                                    setActivePicker({
                                      target: 'transaction',
                                      draftIndex: idx,
                                      field: 'wallet',
                                    })
                                  }
                                  className="flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/80"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <CategoryIconBadge
                                      style={getAccountStyle(draft.wallet)}
                                      size="sm"
                                    />
                                    <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                      {draft.wallet}
                                    </span>
                                  </span>
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                </button>
                              </div>
                            ) : draft.type === 'income' ? (
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  aria-label={assistantT.common.category}
                                  onClick={() =>
                                    setActivePicker({
                                      target: 'transaction',
                                      draftIndex: idx,
                                      field: 'category',
                                    })
                                  }
                                  className="flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/80"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <CategoryIconBadge
                                      style={getCategoryStyle(categoryStyles, 'inc', draft.category)}
                                      size="sm"
                                    />
                                    <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                      {draft.category}
                                    </span>
                                  </span>
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                </button>

                                <button
                                  type="button"
                                  aria-label={assistantT.txForm.walletAccount}
                                  onClick={() =>
                                    setActivePicker({
                                      target: 'transaction',
                                      draftIndex: idx,
                                      field: 'wallet',
                                    })
                                  }
                                  className="flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/80"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <CategoryIconBadge
                                      style={getAccountStyle(draft.wallet)}
                                      size="sm"
                                    />
                                    <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                      {draft.wallet}
                                    </span>
                                  </span>
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                aria-label={assistantT.txForm.walletAccount}
                                onClick={() =>
                                  setActivePicker({
                                    target: 'transaction',
                                    draftIndex: idx,
                                    field: 'wallet',
                                  })
                                }
                                className="flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/80"
                              >
                                <span className="flex min-w-0 items-center gap-2">
                                  <CategoryIconBadge
                                    style={getAccountStyle(draft.wallet)}
                                    size="sm"
                                  />
                                  <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                    {draft.wallet}
                                  </span>
                                </span>
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              </button>
                            )}

                            {(draft.useCharge || draft.charge || draft.note) && (
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {(draft.useCharge || draft.charge) && (
                                  <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900">
                                    <span className="shrink-0 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                      {assistantT.assistant.chargeLabel}
                                    </span>
                                    <input
                                      type="number"
                                      step="any"
                                      min="0"
                                      value={draft.charge}
                                      onChange={(e) =>
                                        updateDraft({
                                          charge: e.target.value,
                                          useCharge: parseFloat(e.target.value) > 0,
                                        })
                                      }
                                      className="font-mono-num min-w-0 flex-1 bg-transparent text-right text-xs font-bold text-[#102A43] focus:outline-none dark:text-slate-100"
                                    />
                                  </div>
                                )}
                                {draft.note && (
                                  <input
                                    type="text"
                                    placeholder={assistantT.assistant.noteLabel}
                                    value={draft.note}
                                    onChange={(e) => updateDraft({ note: e.target.value })}
                                    className={`min-h-[36px] rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 ${
                                      draft.useCharge || draft.charge ? '' : 'sm:col-span-2'
                                    }`}
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => void handleSaveTxPreview(false)}
                          className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#16845B] px-3 py-2 text-xs font-bold text-white hover:bg-[#126B4A] disabled:opacity-60"
                        >
                          <Check className="h-4 w-4 shrink-0" />
                          <span className="truncate">{assistantT.assistant.previewTxSave}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onOpenTransactionsInForm(preview.drafts);
                            handleClose();
                          }}
                          className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-[#102A43] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                        >
                          {assistantT.assistant.previewTxOpenForm}
                        </button>
                      </div>
                    </div>
                  )}

                  {preview.kind === 'memo' && (
                    <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-[#16845B] dark:text-emerald-400">
                          <ShoppingBasket className="h-4 w-4 shrink-0" />
                          <span>{assistantT.assistant.previewMemoTitle}</span>
                        </div>
                        <span className="font-mono-num text-xs font-bold text-[#102A43] dark:text-slate-100">
                          {(() => {
                            const sum = preview.memo.items.reduce(
                              (s, it) => s + (parseFloat(it.price) || 0),
                              0
                            );
                            return sum > 0
                              ? `${assistantT.common.total}: ${formatMoney(sum, currency)}`
                              : assistantT.memo.plannedNoPrice;
                          })()}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          aria-label={assistantT.common.category}
                          onClick={() => setActivePicker({ target: 'memo', field: 'category' })}
                          className="flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/80"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <CategoryIconBadge
                              style={getCategoryStyle(categoryStyles, 'exp', preview.memo.category)}
                              size="sm"
                            />
                            <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                              {preview.memo.category}
                            </span>
                          </span>
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        </button>

                        <button
                          type="button"
                          aria-label={assistantT.txForm.walletAccount}
                          onClick={() => setActivePicker({ target: 'memo', field: 'wallet' })}
                          className="flex min-h-[44px] min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/80"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <CategoryIconBadge
                              style={getAccountStyle(preview.memo.wallet)}
                              size="sm"
                            />
                            <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                              {preview.memo.wallet}
                            </span>
                          </span>
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {preview.memo.items.map((item, idx) => (
                          <div key={idx} className="flex items-center gap-1.5">
                            <input
                              type="text"
                              placeholder={`${assistantT.memo.itemPlaceholder} ${idx + 1}`}
                              value={item.name}
                              onChange={(e) =>
                                setPreview((prev) => {
                                  if (prev?.kind !== 'memo') return prev;
                                  const nextItems = prev.memo.items.map((it, i) =>
                                    i === idx ? { ...it, name: e.target.value } : it
                                  );
                                  return { ...prev, memo: { ...prev.memo, items: nextItems } };
                                })
                              }
                              className="min-w-0 flex-[2] rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#102A43] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="number"
                              step="any"
                              min="0"
                              placeholder={assistantT.memo.pricePlaceholder}
                              value={item.price}
                              onChange={(e) =>
                                setPreview((prev) => {
                                  if (prev?.kind !== 'memo') return prev;
                                  const nextItems = prev.memo.items.map((it, i) =>
                                    i === idx ? { ...it, price: e.target.value } : it
                                  );
                                  return { ...prev, memo: { ...prev.memo, items: nextItems } };
                                })
                              }
                              className="font-mono-num min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-[#102A43] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                            {preview.memo.items.length > 1 && (
                              <button
                                type="button"
                                aria-label={assistantT.common.remove}
                                onClick={() =>
                                  setPreview((prev) => {
                                    if (prev?.kind !== 'memo') return prev;
                                    return {
                                      ...prev,
                                      memo: {
                                        ...prev.memo,
                                        items: prev.memo.items.filter((_, i) => i !== idx),
                                      },
                                    };
                                  })
                                }
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setPreview((prev) =>
                            prev?.kind === 'memo'
                              ? {
                                  ...prev,
                                  memo: {
                                    ...prev.memo,
                                    items: [...prev.memo.items, { name: '', price: '' }],
                                  },
                                }
                              : prev
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#16845B] hover:underline dark:text-emerald-400"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{assistantT.memo.addRow}</span>
                      </button>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleSaveMemoPreview(false)}
                          className="min-h-[42px] rounded-xl bg-[#16845B] px-3 py-2 text-xs font-bold text-white hover:bg-[#126B4A] disabled:opacity-60"
                        >
                          {assistantT.assistant.previewMemoSave}
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => handleSaveMemoPreview(true)}
                          className="min-h-[42px] rounded-xl bg-[#102A43] px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-700 dark:hover:bg-sky-600"
                        >
                          {assistantT.assistant.previewMemoSaveExpense}
                        </button>
                      </div>
                    </div>
                  )}

                  {preview.kind === 'note' && (
                    <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#16845B] dark:text-emerald-400">
                        <FileText className="h-4 w-4 shrink-0" />
                        <span>{assistantT.assistant.previewNoteTitle}</span>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                          {assistantT.assistant.noteTitleLabel}
                        </label>
                        <input
                          type="text"
                          value={preview.note.title}
                          onChange={(e) =>
                            setPreview((prev) =>
                              prev?.kind === 'note'
                                ? { ...prev, note: { ...prev.note, title: e.target.value } }
                                : prev
                            )
                          }
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#102A43] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                          {assistantT.assistant.noteContentLabel}
                        </label>
                        <textarea
                          rows={3}
                          value={preview.note.content}
                          onChange={(e) =>
                            setPreview((prev) =>
                              prev?.kind === 'note'
                                ? { ...prev, note: { ...prev.note, content: e.target.value } }
                                : prev
                            )
                          }
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-[#102A43] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={handleSaveNotePreview}
                        className="min-h-[42px] w-full rounded-xl bg-[#16845B] px-4 py-2 text-xs font-bold text-white hover:bg-[#126B4A] disabled:opacity-60"
                      >
                        {assistantT.assistant.previewNoteSave}
                      </button>
                    </div>
                  )}

                  {preview.kind === 'unknown' && (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
                      <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                        {assistantT.assistant.unknownTitle}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-amber-800 dark:text-amber-300">
                        {preview.replyMessage || assistantT.assistant.unknownDesc}
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowHelp(true)}
                        className="mt-2.5 inline-flex items-center gap-1 text-xs font-bold text-[#16845B] hover:underline dark:text-emerald-400"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        <span>{assistantT.assistant.openGuideBtn}</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : chatMessages.length > 0 ? (
                /* --- CONVERSATIONAL AI CHAT THREAD --- */
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#16845B] dark:text-emerald-400">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{assistantT.assistant.helpGroupChat}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        abortPendingAI();
                        setChatMessages([]);
                        setVoiceError(null);
                      }}
                      className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {assistantT.assistant.chatClearBtn}
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {chatMessages.map((msg, msgIdx) => {
                      const isLatestAssistant =
                        msg.role === 'assistant' && msgIdx === chatMessages.length - 1;
                      if (msg.role === 'user') {
                        return (
                          <div key={msg.id} className="flex justify-end">
                            <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[#16845B] px-3.5 py-2.5 text-xs leading-relaxed font-medium text-white">
                              {msg.text}
                            </div>
                          </div>
                        );
                      }
                      const lines = msg.text
                        .split('\n')
                        .map((l) => l.trim())
                        .filter(Boolean);
                      return (
                        <div key={msg.id} className="space-y-2">
                          <div className="max-w-[95%] rounded-2xl rounded-bl-md border border-slate-200 bg-slate-50/90 px-3.5 py-3 text-xs leading-relaxed text-[#102A43] dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100">
                            {msg.title && (
                              <p className="mb-1.5 text-xs font-extrabold text-[#14532d] dark:text-emerald-300">
                                {msg.title}
                              </p>
                            )}
                            <div className="space-y-1.5">
                              {lines.map((line, i) =>
                                line.startsWith('- ') || line.startsWith('• ') ? (
                                  <div key={i} className="flex items-start gap-1.5">
                                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#16845B] dark:bg-emerald-400" />
                                    <span>{line.slice(2)}</span>
                                  </div>
                                ) : (
                                  <p key={i}>{line}</p>
                                )
                              )}
                            </div>
                          </div>

                          {isLatestAssistant &&
                            !isAnalyzingAI &&
                            msg.followUps &&
                            msg.followUps.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {msg.followUps.map((f) => (
                                  <button
                                    key={f}
                                    type="button"
                                    onClick={() => void runCommand(f)}
                                    className="rounded-xl border border-emerald-500/25 bg-emerald-50/50 px-3 py-1.5 text-left text-[11px] font-semibold text-[#14532d] transition-colors hover:bg-emerald-100/70 dark:border-emerald-500/25 dark:bg-emerald-950/35 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                                  >
                                    {f}
                                  </button>
                                ))}
                              </div>
                            )}
                        </div>
                      );
                    })}

                    {isAnalyzingAI && (
                      <div className="flex items-center justify-between gap-2 rounded-2xl rounded-bl-md border border-slate-200 bg-slate-50/90 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/70">
                        <div className="flex items-center gap-1.5" aria-label={assistantT.assistant.aiThinking}>
                          <span className="h-2 w-2 animate-bounce rounded-full bg-[#16845B] [animation-delay:-0.3s] dark:bg-emerald-400" />
                          <span className="h-2 w-2 animate-bounce rounded-full bg-[#16845B] [animation-delay:-0.15s] dark:bg-emerald-400" />
                          <span className="h-2 w-2 animate-bounce rounded-full bg-[#16845B] dark:bg-emerald-400" />
                        </div>
                        <button
                          type="button"
                          onClick={abortPendingAI}
                          className="text-[11px] font-semibold text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
                        >
                          {assistantT.assistant.aiCancelBtn}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* --- CHAT-STYLE INCOMING WELCOME MESSAGE --- */
                <div className="space-y-3 py-1">
                  {welcomeStage === 'typing' ? (
                    <div
                      className="animate-chat-msg-in inline-flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-slate-200 bg-slate-50/90 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-950/70"
                      aria-label={assistantT.assistant.aiThinking}
                    >
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#16845B] [animation-delay:-0.3s] dark:bg-emerald-400" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#16845B] [animation-delay:-0.15s] dark:bg-emerald-400" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#16845B] dark:bg-emerald-400" />
                    </div>
                  ) : (
                    <div className="animate-chat-msg-in flex justify-start">
                      <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-slate-200 bg-slate-50/90 px-3.5 py-2.5 text-xs leading-relaxed font-medium text-[#102A43] shadow-2xs dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100">
                        {welcomeStage === 'streaming'
                          ? welcomeGreetingText.slice(0, welcomeCharCount)
                          : welcomeGreetingText}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Swipeable Quick Row + Input + Receipt Camera + Mic Bar */}
            <div className="border-t border-slate-200 bg-slate-50/70 px-3.5 pt-2.5 pb-3.5 sm:px-5 dark:border-slate-800 dark:bg-slate-950/50">
              {!showHelp && !isAnalyzingAI && !preview && chatMessages.length === 0 && liveVoiceStatus === 'idle' && (
                <div className="no-scrollbar -mx-1 mb-2.5 flex touch-pan-x items-center gap-1.5 overflow-x-auto px-1">
                  {isOnline && (
                    <button
                      type="button"
                      onClick={() => void handlePasteSmsAction()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-50/70 px-3 py-1.5 text-xs font-bold whitespace-nowrap text-[#14532d] transition-colors hover:bg-emerald-100/80 active:scale-[0.98] dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
                    >
                      <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-[#16845B] dark:text-emerald-400" />
                      <span>{assistantT.assistant.pasteSmsBtn}</span>
                    </button>
                  )}
                  {(isOnline
                    ? [
                        assistantT.assistant.exChatTips,
                        assistantT.assistant.exTx1,
                        assistantT.assistant.exDeposit,
                        assistantT.assistant.exChatApp,
                        assistantT.assistant.exCalc2,
                      ]
                    : [
                        assistantT.assistant.exTx1,
                        assistantT.assistant.exDeposit,
                        assistantT.assistant.exMemo1,
                        assistantT.assistant.exCalc2,
                      ]
                  ).map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => triggerExample(ex)}
                      className="shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[#102A43] transition-colors hover:border-[#16845B] hover:bg-emerald-50/40 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-500"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImagePicked}
                className="hidden"
              />

              {attachedImage && !scanningImageUrl && (
                <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-white px-2.5 py-1.5 dark:border-emerald-500/30 dark:bg-slate-900">
                  <div className="flex min-w-0 items-center gap-2">
                    <img
                      src={attachedImage.previewUrl}
                      alt={assistantT.assistant.imageAttachedLabel}
                      className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-slate-700"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                        {assistantT.assistant.imageAttachedLabel}
                      </p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {attachedImage.fileName}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={assistantT.assistant.removeImageAria}
                    onClick={() => setAttachedImage(null)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {liveVoiceStatus !== 'idle' && (
                <div className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-50/85 px-3 py-2 dark:border-emerald-500/30 dark:bg-emerald-950/40">
                  <div className="flex min-w-0 items-center gap-2 text-xs font-bold text-[#14532d] dark:text-emerald-300">
                    {liveVoiceStatus === 'connecting' ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#16845B] dark:text-emerald-400" />
                    ) : liveVoiceStatus === 'speaking' ? (
                      <Volume2 className="h-3.5 w-3.5 shrink-0 animate-pulse text-[#16845B] dark:text-emerald-400" />
                    ) : (
                      <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-emerald-500" />
                    )}
                    <span className="truncate">
                      {liveVoiceStatus === 'connecting'
                        ? assistantT.assistant.liveConnecting
                        : liveVoiceStatus === 'speaking'
                        ? assistantT.assistant.liveSpeaking
                        : assistantT.assistant.liveListening}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={stopLiveVoice}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                  >
                    <PhoneOff className="h-3 w-3" />
                    <span>{assistantT.assistant.liveEndBtn}</span>
                  </button>
                </div>
              )}

              {(isListening || isRecordingAudio) && liveVoiceStatus === 'idle' && (
                <p className="mb-2 text-xs font-semibold text-[#16845B] dark:text-emerald-400">
                  {isRecordingAudio
                    ? assistantT.assistant.voiceRecordingAi
                    : assistantT.assistant.listening}
                </p>
              )}
              {statusNote && (
                <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                  {statusNote}
                </p>
              )}
              {voiceError && (
                <p className="mb-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {voiceError}
                </p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runCommand(inputText);
                }}
                className="flex items-end gap-2"
              >
                <button
                  type="button"
                  disabled={isAnalyzingAI}
                  onClick={() => {
                    if (!isOnline) {
                      setVoiceError(assistantT.assistant.imageOfflineHint);
                      return;
                    }
                    fileInputRef.current?.click();
                  }}
                  aria-label={assistantT.assistant.attachImageAria}
                  title={
                    isOnline
                      ? assistantT.assistant.attachImageAria
                      : assistantT.assistant.imageOfflineHint
                  }
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                    isOnline
                      ? 'border-slate-200 bg-white text-[#16845B] hover:border-[#16845B] hover:bg-emerald-50/60 dark:border-slate-700 dark:bg-slate-900 dark:text-emerald-400 dark:hover:border-emerald-500'
                      : 'border-slate-200 bg-slate-100 text-slate-400 opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-600'
                  }`}
                >
                  <Camera className="h-4.5 w-4.5" />
                </button>

                <textarea
                  ref={inputRef}
                  rows={1}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (inputText.trim() || attachedImage) {
                        void runCommand(inputText);
                      }
                    }
                  }}
                  placeholder={
                    isOnline
                      ? assistantT.assistant.smsPastePlaceholder
                      : assistantT.assistant.inputPlaceholder
                  }
                  className={`max-h-[120px] min-h-[40px] min-w-0 flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm leading-snug text-[#102A43] focus:border-[#16845B] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 ${
                    inputText.includes('\n') || inputText.length > 60
                      ? 'overflow-y-auto'
                      : 'overflow-y-hidden'
                  }`}
                />

                {(inputText.trim() || attachedImage) && (
                  <button
                    type="submit"
                    disabled={isAnalyzingAI}
                    aria-label={assistantT.assistant.runBtn}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#102A43] text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-700 dark:hover:bg-slate-600"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                )}

                {voiceAvailable && (
                  <button
                    type="button"
                    disabled={isAnalyzingAI && liveVoiceStatus === 'idle'}
                    onClick={startListening}
                    aria-label={
                      liveVoiceStatus !== 'idle'
                        ? assistantT.assistant.liveMicAriaStop
                        : isListening || isRecordingAudio
                        ? assistantT.txForm.voiceStopBtn
                        : isOnline && liveVoiceSupported
                        ? assistantT.assistant.liveMicAriaStart
                        : assistantT.txForm.voiceStartBtn
                    }
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white transition-colors disabled:opacity-50 ${
                      liveVoiceStatus !== 'idle' || isListening || isRecordingAudio
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-[#16845B] hover:bg-[#126B4A]'
                    }`}
                  >
                    {liveVoiceStatus !== 'idle' ? (
                      <PhoneOff className="h-4 w-4" />
                    ) : isListening || isRecordingAudio ? (
                      <Square className="h-4 w-4 fill-current" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>
                )}
              </form>
            </div>
          </div>
        </div>
      )}

      {isOpen && activePicker && (() => {
        const handleCreateFromDrawer = async (
          kind: AddableItemKind,
          name: string,
          parentCat?: string,
          style?: CategoryStyle
        ): Promise<boolean> => {
          if (kind === 'sub_cat') {
            if (!onAddSubCategory || !parentCat) return false;
            return onAddSubCategory(parentCat, name, style);
          }
          if (!onAddListItem) return false;
          return onAddListItem(kind, name, style);
        };

        if (activePicker.target === 'transaction' && preview?.kind === 'transaction') {
          const pickerEntry = preview.drafts[activePicker.draftIndex];
          if (!pickerEntry) return null;

          const pickerMode: TransactionPickerMode =
            activePicker.field === 'category'
              ? pickerEntry.type === 'income'
                ? 'inc_cat'
                : 'exp_cat'
              : activePicker.field === 'subCategory'
              ? 'sub_cat'
              : 'account';

          const pickerTitle =
            pickerMode === 'exp_cat'
              ? assistantT.txForm.drawerChooseExpCategory
              : pickerMode === 'inc_cat'
              ? assistantT.txForm.drawerChooseIncCategory
              : pickerMode === 'sub_cat'
              ? `${assistantT.txForm.drawerChooseSubCategory} · ${pickerEntry.category}`
              : activePicker.field === 'fromWallet'
              ? assistantT.txForm.drawerChooseFromAccount
              : activePicker.field === 'toWallet'
              ? assistantT.txForm.drawerChooseToAccount
              : assistantT.txForm.drawerChooseAccount;

          const selectedValue =
            activePicker.field === 'category'
              ? pickerEntry.category
              : activePicker.field === 'subCategory'
              ? pickerEntry.subCategory
              : activePicker.field === 'fromWallet'
              ? pickerEntry.fromWallet
              : activePicker.field === 'toWallet'
              ? pickerEntry.toWallet
              : pickerEntry.wallet;

          const pickerSubs = Array.from(
            new Set([
              ...(expenseSubCategories?.[pickerEntry.category] || []),
              ...(pickerEntry.subCategory ? [pickerEntry.subCategory] : []),
            ])
          );

          return (
            <TransactionPickerDrawer
              open={true}
              mode={pickerMode}
              title={pickerTitle}
              selectedValue={selectedValue}
              parentCategory={pickerEntry.category}
              expenseCategories={expenseCategories}
              incomeCategories={incomeCategories}
              subCategories={pickerSubs}
              wallets={wallets}
              savingsList={savingsList}
              allAccountOptions={allAccounts}
              categoryStyles={categoryStyles}
              isReadOnly={isReadOnlyPartner}
              canCreate={Boolean(onAddListItem || onAddSubCategory)}
              langOverride={assistantLang}
              onSelect={(val) => {
                setPreview((prev) => {
                  if (prev?.kind !== 'transaction') return prev;
                  return {
                    kind: 'transaction',
                    drafts: prev.drafts.map((d, i) => {
                      if (i !== activePicker.draftIndex) return d;
                      if (activePicker.field === 'category') {
                        return { ...d, category: val, subCategory: '' };
                      }
                      return { ...d, [activePicker.field]: val };
                    }),
                  };
                });
              }}
              onCreateItem={handleCreateFromDrawer}
              onClose={() => setActivePicker(null)}
            />
          );
        }

        if (activePicker.target === 'memo' && preview?.kind === 'memo') {
          const pickerMode: TransactionPickerMode =
            activePicker.field === 'category' ? 'exp_cat' : 'account';
          const pickerTitle =
            pickerMode === 'exp_cat'
              ? assistantT.txForm.drawerChooseExpCategory
              : assistantT.txForm.drawerChooseAccount;
          const selectedValue =
            activePicker.field === 'category' ? preview.memo.category : preview.memo.wallet;

          return (
            <TransactionPickerDrawer
              open={true}
              mode={pickerMode}
              title={pickerTitle}
              selectedValue={selectedValue}
              expenseCategories={expenseCategories}
              incomeCategories={incomeCategories}
              subCategories={[]}
              wallets={wallets}
              savingsList={savingsList}
              allAccountOptions={allAccounts}
              categoryStyles={categoryStyles}
              isReadOnly={isReadOnlyPartner}
              canCreate={Boolean(onAddListItem)}
              langOverride={assistantLang}
              onSelect={(val) => {
                setPreview((prev) =>
                  prev?.kind === 'memo'
                    ? { ...prev, memo: { ...prev.memo, [activePicker.field]: val } }
                    : prev
                );
              }}
              onCreateItem={handleCreateFromDrawer}
              onClose={() => setActivePicker(null)}
            />
          );
        }

        return null;
      })()}
    </>
  );
};
