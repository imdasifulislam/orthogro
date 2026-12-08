import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clock,
  Plus,
  ReceiptText,
  Trash2,
} from 'lucide-react';
import { useTranslation } from '../i18n';
import type {
  CategoryStyle,
  CurrencySymbol,
  TransactionDraft,
} from '../types';
import {
  CategoryIconBadge,
  getCategoryStyle,
  getExpenseOrSubCategoryStyle,
} from '../utils/categoryVisuals';
import {
  parsePositiveNumber,
  readOnboardingProfile,
} from '../utils/onboardingProfile';
import {
  type AddableItemKind,
  TransactionPickerDrawer,
  type TransactionPickerMode,
} from './TransactionPickerDrawer';
import { AnimatedEmoji, preloadAnimatedEmojis } from './AnimatedEmoji';

export interface QuickSetupDebtItem {
  id: string;
  type: 'lend' | 'borrow';
  person: string;
  amount: number;
}

export interface QuickSetupAccountBalanceItem {
  account: string;
  balance: number;
}

export interface QuickSetupResult {
  incomes: TransactionDraft[];
  expenses: TransactionDraft[];
  debts: QuickSetupDebtItem[];
  accountBalances: QuickSetupAccountBalanceItem[];
}

interface OnboardingQuickSetupProps {
  open: boolean;
  isGuest: boolean;
  userNameHint?: string | null;
  currency: CurrencySymbol;
  wallets: string[];
  savingsList: string[];
  allAccountOptions: string[];
  expenseCategories: string[];
  incomeCategories: string[];
  expenseSubCategories?: Record<string, string[]>;
  categoryStyles?: Record<string, CategoryStyle>;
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
  onSaveSetup: (result: QuickSetupResult) => Promise<void> | void;
  onFinish: (options: { openFirstExpense: boolean }) => void;
  onLoadDemoData?: () => Promise<void> | void;
  onSkip: () => void;
}

type SetupPhase = 'bridge' | 'step1' | 'step2' | 'step3' | 'step4' | 'congrats';

interface ActivePickerState {
  step: 'income' | 'expense';
  entryIndex: number;
  field: 'category' | 'subCategory' | 'wallet';
}

function getLocalTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const OnboardingQuickSetup: React.FC<OnboardingQuickSetupProps> = ({
  open,
  userNameHint,
  currency,
  wallets,
  savingsList,
  allAccountOptions,
  expenseCategories,
  incomeCategories,
  expenseSubCategories,
  categoryStyles,
  onAddListItem,
  onAddSubCategory,
  onSaveSetup,
  onFinish,
  onSkip,
}) => {
  const { lang, t } = useTranslation();
  const ob = t.auth.onboarding;
  const numberLocale = lang === 'bn' ? 'bn-BD' : 'en-US';

  const profile = useMemo(() => readOnboardingProfile(), []);
  const rawUserName =
    profile?.name?.trim() ||
    userNameHint?.trim()?.split(/\s+/)[0] ||
    '';
  const displayName = rawUserName || ob.defaultName;

  const todayISO = useMemo(() => getLocalTodayISO(), []);
  const defaultWallet = wallets[0] || allAccountOptions[0] || 'Cash';
  const defaultIncomeCategory = useMemo(
    () =>
      incomeCategories.find((c) => c.toLowerCase() === 'salary') ||
      incomeCategories[0] ||
      'Salary',
    [incomeCategories]
  );
  const defaultExpenseCategory = expenseCategories[0] || 'Family Maintenance';

  const createEmptyIncomeDraft = (): TransactionDraft => ({
    id: null,
    title: '',
    amount: '',
    type: 'income',
    category: defaultIncomeCategory,
    subCategory: '',
    wallet: defaultWallet,
    fromWallet: defaultWallet,
    toWallet: wallets[1] || defaultWallet,
    useCharge: false,
    charge: '',
    note: '',
    date: todayISO,
  });

  const createEmptyExpenseDraft = (): TransactionDraft => ({
    id: null,
    title: '',
    amount: '',
    type: 'expense',
    category: defaultExpenseCategory,
    subCategory: '',
    wallet: defaultWallet,
    fromWallet: defaultWallet,
    toWallet: wallets[1] || defaultWallet,
    useCharge: false,
    charge: '',
    note: '',
    date: todayISO,
  });

  const [phase, setPhase] = useState<SetupPhase>('bridge');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activePicker, setActivePicker] = useState<ActivePickerState | null>(null);

  // Step 1: This month's Income / Salary (if received)
  const [incomeEntries, setIncomeEntries] = useState<TransactionDraft[]>(() => [
    createEmptyIncomeDraft(),
  ]);

  // Step 2: Multiple Expenses this month (default OrthoGro transaction input system)
  const [expenseEntries, setExpenseEntries] = useState<TransactionDraft[]>(() => [
    createEmptyExpenseDraft(),
  ]);

  // Step 3: Lend / Borrow
  const [debtType, setDebtType] = useState<'lend' | 'borrow'>('lend');
  const [debtPersonInput, setDebtPersonInput] = useState('');
  const [debtAmountInput, setDebtAmountInput] = useState('');
  const [debts, setDebts] = useState<QuickSetupDebtItem[]>([]);

  // Step 4: Wallet & Savings current balances
  const [accountInputs, setAccountInputs] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    [...wallets, ...savingsList].forEach((acc) => {
      initial[acc] = '';
    });
    return initial;
  });

  // Saved summary for Step 7 (Congratulations)
  const [savedSummary, setSavedSummary] = useState({
    incomeCount: 0,
    expenseCount: 0,
    debtCount: 0,
    accountCount: 0,
  });

  const swipeStartRef = useRef<{ x: number; y: number; ignored: boolean } | null>(null);

  useEffect(() => {
    if (open) {
      preloadAnimatedEmojis(['party']);
    }
  }, [open]);

  if (!open) return null;

  const formatNum = (n: number) => Math.round(n).toLocaleString(numberLocale);
  const formatCurrency = (n: number) => `${currency}${formatNum(n)}`;

  // Quick Setup progress bar starts at 60% and advances smoothly to 100%
  const progressMeta =
    phase === 'bridge'
      ? { pct: 60, widthClass: 'w-[60%]' }
      : phase === 'step1'
      ? { pct: 70, widthClass: 'w-[70%]' }
      : phase === 'step2'
      ? { pct: 80, widthClass: 'w-[80%]' }
      : phase === 'step3'
      ? { pct: 90, widthClass: 'w-[90%]' }
      : phase === 'step4'
      ? { pct: 95, widthClass: 'w-[95%]' }
      : { pct: 100, widthClass: 'w-full' };

  const currentStepIndex =
    phase === 'step1'
      ? 1
      : phase === 'step2'
      ? 2
      : phase === 'step3'
      ? 3
      : phase === 'step4'
      ? 4
      : 0;

  const getAccountStyle = (accountName: string) =>
    getCategoryStyle(
      categoryStyles,
      savingsList.includes(accountName) ? 'sav' : 'wal',
      accountName
    );

  const totalIncomeAdded = incomeEntries.reduce(
    (sum, item) => sum + parsePositiveNumber(item.amount),
    0
  );

  const totalExpensesAdded = expenseEntries.reduce(
    (sum, item) => sum + parsePositiveNumber(item.amount),
    0
  );

  const allBalanceAccounts = [...wallets, ...savingsList];
  const totalWalletAndSavings = allBalanceAccounts.reduce(
    (sum, acc) => sum + parsePositiveNumber(accountInputs[acc] || ''),
    0
  );

  const hasStep1Input = incomeEntries.some(
    (entry) => parsePositiveNumber(entry.amount) > 0
  );
  const hasStep2Input = expenseEntries.some(
    (entry) => parsePositiveNumber(entry.amount) > 0
  );
  const hasValidPendingDebt =
    Boolean(debtPersonInput.trim()) && parsePositiveNumber(debtAmountInput) > 0;
  const hasStep3Input = debts.length > 0 || hasValidPendingDebt;
  const hasStep4Input = allBalanceAccounts.some((account) => {
    const raw = (accountInputs[account] || '').trim();
    if (!raw) return false;
    const num = parseFloat(raw);
    return Number.isFinite(num) && num >= 0;
  });

  const updateIncomeEntry = <K extends keyof TransactionDraft>(
    index: number,
    field: K,
    value: TransactionDraft[K]
  ) => {
    setIncomeEntries((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const updated = { ...item, [field]: value };
        if (field === 'category') {
          updated.title = '';
        }
        return updated;
      })
    );
  };

  const updateExpenseEntry = <K extends keyof TransactionDraft>(
    index: number,
    field: K,
    value: TransactionDraft[K]
  ) => {
    setExpenseEntries((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        const updated = { ...item, [field]: value };
        if (field === 'category') {
          updated.subCategory = '';
          updated.title = '';
        } else if (field === 'subCategory') {
          updated.title = '';
        }
        return updated;
      })
    );
  };

  const handleAddDebtEntry = () => {
    const person = debtPersonInput.trim();
    const amount = parsePositiveNumber(debtAmountInput);
    if (!person || amount <= 0) return;
    setDebts((prev) => [
      ...prev,
      {
        id: `debt_${Date.now()}_${prev.length + 1}`,
        type: debtType,
        person: person.slice(0, 120),
        amount,
      },
    ]);
    setDebtPersonInput('');
    setDebtAmountInput('');
  };

  const handleAdvanceFromStep3 = () => {
    if (!hasStep3Input) return;
    const person = debtPersonInput.trim();
    const amount = parsePositiveNumber(debtAmountInput);
    if (person && amount > 0) {
      setDebts((prev) => [
        ...prev,
        {
          id: `debt_${Date.now()}_${prev.length + 1}`,
          type: debtType,
          person: person.slice(0, 120),
          amount,
        },
      ]);
      setDebtPersonInput('');
      setDebtAmountInput('');
    }
    setPhase('step4');
  };

  const handleCompleteAllSteps = async (skipBalanceStep = false) => {
    if (isSubmitting) return;
    if (!skipBalanceStep && !hasStep4Input) return;
    setIsSubmitting(true);
    try {
      const validIncomes = incomeEntries.filter(
        (entry) => parsePositiveNumber(entry.amount) > 0
      );
      const validExpenses = expenseEntries.filter(
        (entry) => parsePositiveNumber(entry.amount) > 0
      );

      const validAccountBalances: QuickSetupAccountBalanceItem[] = skipBalanceStep
        ? []
        : allBalanceAccounts
            .map((account) => {
              const raw = (accountInputs[account] || '').trim();
              if (!raw) return null;
              const num = parseFloat(raw);
              if (!Number.isFinite(num) || num < 0) return null;
              return { account, balance: num };
            })
            .filter((item): item is QuickSetupAccountBalanceItem => item !== null);

      const payload: QuickSetupResult = {
        incomes: validIncomes,
        expenses: validExpenses,
        debts,
        accountBalances: validAccountBalances,
      };

      await onSaveSetup(payload);
      setSavedSummary({
        incomeCount: validIncomes.length,
        expenseCount: validExpenses.length,
        debtCount: debts.length,
        accountCount: validAccountBalances.length,
      });
      setPhase('congrats');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isSwipeIgnoredTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('input, textarea, select, button, a, label'));
  };

  const handleBack = () => {
    setActivePicker(null);
    if (phase === 'step1') setPhase('bridge');
    else if (phase === 'step2') setPhase('step1');
    else if (phase === 'step3') setPhase('step2');
    else if (phase === 'step4') setPhase('step3');
  };

  const handleNextBySwipe = () => {
    if (phase === 'bridge') setPhase('step1');
    else if (phase === 'step1' && hasStep1Input) setPhase('step2');
    else if (phase === 'step2' && hasStep2Input) setPhase('step3');
    else if (phase === 'step3' && hasStep3Input) handleAdvanceFromStep3();
  };

  const handleSwipeStart = (clientX: number, clientY: number, target: EventTarget | null) => {
    if (activePicker || isSubmitting) return;
    swipeStartRef.current = {
      x: clientX,
      y: clientY,
      ignored: isSwipeIgnoredTarget(target),
    };
  };

  const handleSwipeEnd = (clientX: number, clientY: number) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || start.ignored || activePicker || isSubmitting) return;
    const dx = clientX - start.x;
    const dy = clientY - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) <= Math.abs(dy) * 1.25) return;
    if (dx > 0) {
      handleBack();
    } else {
      handleNextBySwipe();
    }
  };

  const summaryItems: string[] = [];
  if (savedSummary.incomeCount > 0) {
    summaryItems.push(
      ob.s7SummaryIncomes.replace('{count}', formatNum(savedSummary.incomeCount))
    );
  }
  if (savedSummary.expenseCount > 0) {
    summaryItems.push(
      ob.s7SummaryExpenses.replace('{count}', formatNum(savedSummary.expenseCount))
    );
  }
  if (savedSummary.debtCount > 0) {
    summaryItems.push(ob.s7SummaryDebts.replace('{count}', formatNum(savedSummary.debtCount)));
  }
  if (savedSummary.accountCount > 0) {
    summaryItems.push(
      ob.s7SummaryWallets.replace('{count}', formatNum(savedSummary.accountCount))
    );
  }
  if (summaryItems.length === 0) {
    summaryItems.push(ob.s7SummaryReady);
  }

  const tactilePrimaryBtn =
    'flex min-h-[52px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-[14px] bg-[#147E52] px-5 py-3 text-[16px] font-semibold text-white shadow-[0_4px_12px_rgba(20,126,82,0.18)] transition-all hover:bg-[#0f6843] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none disabled:hover:bg-[#147E52] disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E52] focus-visible:ring-offset-2';

  const tactileSecondaryBtn =
    'flex min-h-[52px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-[14px] border border-slate-300 bg-white px-5 py-3 text-[15.5px] font-semibold text-slate-900 transition-all hover:border-slate-400 hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E52] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-600 dark:hover:bg-slate-800';

  const bridgeHeading = rawUserName
    ? ob.s6BridgeTitle.replace('{name}', rawUserName)
    : lang === 'bn'
    ? 'মাত্র ২ মিনিট সময় হবে?'
    : 'Do you have just 2 minutes?';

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

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ob.s6ProgressLabel}
        onTouchStart={(e) => {
          if (e.touches.length === 1) {
            handleSwipeStart(e.touches[0].clientX, e.touches[0].clientY, e.target);
          }
        }}
        onTouchEnd={(e) => {
          if (e.changedTouches.length === 1) {
            handleSwipeEnd(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
          }
        }}
        onMouseDown={(e) => {
          if (e.button === 0) {
            handleSwipeStart(e.clientX, e.clientY, e.target);
          }
        }}
        onMouseUp={(e) => {
          if (e.button === 0) {
            handleSwipeEnd(e.clientX, e.clientY);
          }
        }}
        className={`touch-pan-y fixed inset-0 z-50 flex flex-col overflow-y-auto text-slate-900 transition-colors duration-300 dark:text-slate-100 ${
          phase === 'congrats'
            ? 'bg-gradient-to-b from-[#f4f7f5] via-[#f4f7f5] to-emerald-100/80 dark:from-slate-950 dark:via-slate-950 dark:to-emerald-950/70'
            : 'bg-[#f4f7f5] dark:bg-slate-950'
        }`}
      >
        {/* TOP-SIDE PROGRESS BAR HEADER (Starts at 60%, swipe right/left to navigate) */}
        <header className="sticky top-0 z-20 bg-[#f4f7f5]/95 backdrop-blur-md dark:bg-slate-950/95">
          <div className="mx-auto w-full max-w-2xl px-5 pt-4 pb-3 sm:px-8">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-[44px] items-center">
                <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:border-slate-700">
                  <img
                    src="/orthogro-mark.png"
                    alt="OrthoGro"
                    className="h-full w-full scale-[1.14] object-cover"
                  />
                </div>
              </div>

              {/* Progress Bar Track (60% -> 70% -> 80% -> 90% -> 95% -> 100%) */}
              <div className="flex-1">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-[#147E52] dark:text-emerald-400">
                    {phase === 'congrats'
                      ? ob.s7Kicker
                      : currentStepIndex > 0
                      ? `${ob.s6GoalStepPrefix} ${formatNum(currentStepIndex)} / ${formatNum(4)}`
                      : ob.s6ProgressLabel}
                  </span>
                  <span
                    key={progressMeta.pct}
                    className="animate-onboard-pct-pop font-mono-num font-bold tabular-nums text-[#147E52] dark:text-emerald-300"
                  >
                    {formatNum(progressMeta.pct)}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={progressMeta.pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={ob.s6ProgressLabel}
                  className="h-2 w-full overflow-hidden rounded-full bg-slate-200/90 dark:bg-slate-800"
                >
                  <div
                    className={`onboard-progress-fill h-full rounded-full bg-[#147E52] transition-all duration-300 dark:bg-emerald-400 ${progressMeta.widthClass}`}
                  />
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Main Centered Stage */}
        <main
          key={phase}
          className="animate-onboard-fade-in mx-auto flex w-full max-w-xl flex-1 flex-col justify-between px-5 pt-4 pb-8 sm:max-w-2xl sm:px-8"
        >
          {/* ==================== STEP 6 INTRO: CLEAN BRIDGE (Steps revealed 1-by-1) ==================== */}
          {phase === 'bridge' && (
            <>
              <div className="my-auto flex flex-col items-center py-8 text-center">
                <div className="flex h-[64px] w-[64px] items-center justify-center rounded-2xl border border-[#bfe3d2] bg-[#eaf5f0] text-[#147E52] dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <Clock className="h-8 w-8" />
                </div>

                <h1 className="mt-6 max-w-md text-3xl font-extrabold leading-snug tracking-tight text-slate-900 text-balance sm:text-4xl dark:text-slate-100">
                  {bridgeHeading}
                </h1>

                <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                  {ob.s6BridgeSubtitle}
                </p>
              </div>

              <div className="mt-6 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setPhase('step1')}
                  className={tactilePrimaryBtn}
                >
                  <span>{ob.s6StartBridge}</span>
                  <ArrowRight className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={onSkip}
                  className="flex min-h-[42px] w-full items-center justify-center rounded-xl text-xs font-bold text-slate-500 transition-colors hover:text-[#102A43] dark:text-slate-400 dark:hover:text-slate-200"
                >
                  {ob.s6SkipBridge}
                </button>
              </div>
            </>
          )}

          {/* ==================== STEP 1 OF 4: THIS MONTH'S INCOME / SALARY ==================== */}
          {phase === 'step1' && (
            <>
              <div className="my-auto space-y-5 py-4">
                <div>
                  <p className="text-xs font-bold text-[#16845B] dark:text-emerald-400">
                    {ob.s6GoalStepPrefix} {formatNum(1)} / {formatNum(4)}
                  </p>
                  <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#102A43] text-balance sm:text-3xl dark:text-slate-100">
                    {ob.s6Goal1Title}
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                    {ob.s6G1Hint}
                  </p>
                </div>

                {/* Default OrthoGro Income Input Cards */}
                <div className="space-y-4">
                  {incomeEntries.map((entry, index) => {
                    const isMulti = incomeEntries.length > 1;
                    return (
                      <div
                        key={index}
                        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="space-y-2.5 border-b border-slate-100 px-4 pt-3.5 pb-3 dark:border-slate-800">
                          {isMulti && (
                            <div className="mb-1 flex items-center justify-between">
                              <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">
                                {t.txForm.entryLabel} #{formatNum(index + 1)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setIncomeEntries((prev) => prev.filter((_, i) => i !== index))
                                }
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>{t.common.remove}</span>
                              </button>
                            </div>
                          )}

                          {/* Row 1: Date + Income Category */}
                          <div className="flex items-center gap-2">
                            <input
                              type="date"
                              aria-label={t.txForm.dateLabel}
                              value={entry.date}
                              onChange={(e) => updateIncomeEntry(index, 'date', e.target.value)}
                              className="min-h-[46px] shrink-0 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs font-bold text-[#102A43] transition-colors hover:border-slate-300 focus:border-[#16845B] focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:hover:border-slate-700 dark:focus:border-emerald-400 dark:focus:bg-slate-900"
                            />

                            <button
                              type="button"
                              aria-label={t.common.category}
                              onClick={() =>
                                setActivePicker({
                                  step: 'income',
                                  entryIndex: index,
                                  field: 'category',
                                })
                              }
                              className="flex min-h-[46px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-100 active:scale-[0.98] dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700 dark:hover:bg-slate-800/80"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <CategoryIconBadge
                                  style={getCategoryStyle(categoryStyles, 'inc', entry.category)}
                                  size="sm"
                                />
                                <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                  {entry.category}
                                </span>
                              </span>
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            </button>
                          </div>

                          {/* Row 2: Account / Wallet */}
                          <button
                            type="button"
                            aria-label={t.txForm.walletAccount}
                            onClick={() =>
                              setActivePicker({
                                step: 'income',
                                entryIndex: index,
                                field: 'wallet',
                              })
                            }
                            className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-100 active:scale-[0.98] dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700 dark:hover:bg-slate-800/80"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <CategoryIconBadge
                                style={getAccountStyle(entry.wallet)}
                                size="sm"
                              />
                              <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                {entry.wallet}
                              </span>
                            </span>
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          </button>
                        </div>

                        {/* Amount & Optional Note */}
                        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          <label className="flex min-h-[54px] cursor-text items-center justify-between gap-3 px-4 py-2 transition-colors focus-within:bg-emerald-50/40 dark:focus-within:bg-emerald-950/20">
                            <span className="shrink-0 text-base font-semibold leading-6 text-slate-500 dark:text-slate-400">
                              {t.txForm.amountLabel}
                            </span>
                            <div className="flex min-w-0 flex-1 items-center justify-end">
                              <span
                                className={`shrink-0 select-none text-base font-bold leading-6 ${
                                  entry.amount
                                    ? 'text-[#16845B] dark:text-emerald-400'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {currency}
                              </span>
                              <span className="inline-grid min-w-0 max-w-full items-center">
                                <span
                                  aria-hidden="true"
                                  className="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre py-1 pl-1.5 pr-0.5 text-base font-bold leading-6 tabular-nums"
                                >
                                  {entry.amount || '0'}
                                </span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  step="any"
                                  min="0"
                                  aria-label={`${t.txForm.amountLabel} (${currency})`}
                                  placeholder="0"
                                  value={entry.amount}
                                  onChange={(e) =>
                                    updateIncomeEntry(index, 'amount', e.target.value)
                                  }
                                  className="no-spinner col-start-1 row-start-1 w-full min-w-[1ch] bg-transparent py-1 pr-0.5 text-right text-base font-bold leading-6 tabular-nums text-[#102A43] placeholder:font-bold placeholder:text-slate-300 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-600"
                                />
                              </span>
                            </div>
                          </label>

                          <div className="px-4 py-2 transition-colors focus-within:bg-emerald-50/40 dark:focus-within:bg-emerald-950/20">
                            <input
                              type="text"
                              maxLength={1000}
                              aria-label={t.txForm.optionalNote}
                              placeholder={t.txForm.optionalNote}
                              value={entry.note}
                              onChange={(e) => updateIncomeEntry(index, 'note', e.target.value)}
                              className="w-full bg-transparent py-1.5 text-xs text-[#102A43] placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setIncomeEntries((prev) => [...prev, createEmptyIncomeDraft()])
                    }
                    className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-2 text-xs font-bold text-slate-600 transition-colors hover:border-slate-400 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-300 dark:hover:bg-slate-800/70"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{t.txForm.addAnotherEntry}</span>
                  </button>

                  {totalIncomeAdded > 0 && (
                    <div className="ml-auto text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {ob.s6G1TotalIncome}:{' '}
                      <strong className="font-mono-num text-sm font-extrabold tabular-nums text-[#16845B] dark:text-emerald-400">
                        {formatCurrency(totalIncomeAdded)}
                      </strong>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-6 space-y-2">
                <button
                  type="button"
                  disabled={!hasStep1Input}
                  onClick={() => {
                    if (!hasStep1Input) return;
                    setPhase('step2');
                  }}
                  className={tactilePrimaryBtn}
                >
                  <span>{ob.s6SaveAndNext}</span>
                  <ArrowRight className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIncomeEntries([createEmptyIncomeDraft()]);
                    setPhase('step2');
                  }}
                  className="flex min-h-[42px] w-full items-center justify-center text-xs font-bold text-slate-500 transition-colors hover:text-[#102A43] dark:text-slate-400"
                >
                  {ob.s6G1SkipNotReceived}
                </button>
              </div>
            </>
          )}

          {/* ==================== STEP 2 OF 4: MULTIPLE EXPENSES (DEFAULT INPUT SYSTEM) ==================== */}
          {phase === 'step2' && (
            <>
              <div className="my-auto space-y-5 py-4">
                <div>
                  <p className="text-xs font-bold text-[#16845B] dark:text-emerald-400">
                    {ob.s6GoalStepPrefix} {formatNum(2)} / {formatNum(4)}
                  </p>
                  <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#102A43] text-balance sm:text-3xl dark:text-slate-100">
                    {ob.s6Goal2Title}
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                    {ob.s6G2Hint}
                  </p>
                </div>

                {/* Default OrthoGro Expense Entry Cards (matching TransactionForm.tsx) */}
                <div className="space-y-4">
                  {expenseEntries.map((entry, index) => {
                    const isMulti = expenseEntries.length > 1;
                    return (
                      <div
                        key={index}
                        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                      >
                        {/* Date + Category / Sub-Category / Wallet Drawer Pickers */}
                        <div className="space-y-2.5 border-b border-slate-100 px-4 pt-3.5 pb-3 dark:border-slate-800">
                          {isMulti && (
                            <div className="mb-1 flex items-center justify-between">
                              <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">
                                {t.txForm.entryLabel} #{formatNum(index + 1)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpenseEntries((prev) => prev.filter((_, i) => i !== index))
                                }
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>{t.common.remove}</span>
                              </button>
                            </div>
                          )}

                          {/* Row 1: Date + Expense Category */}
                          <div className="flex items-center gap-2">
                            <input
                              type="date"
                              aria-label={t.txForm.dateLabel}
                              value={entry.date}
                              onChange={(e) => updateExpenseEntry(index, 'date', e.target.value)}
                              className="min-h-[46px] shrink-0 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs font-bold text-[#102A43] transition-colors hover:border-slate-300 focus:border-[#16845B] focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:hover:border-slate-700 dark:focus:border-emerald-400 dark:focus:bg-slate-900"
                            />

                            <button
                              type="button"
                              aria-label={t.common.category}
                              onClick={() =>
                                setActivePicker({
                                  step: 'expense',
                                  entryIndex: index,
                                  field: 'category',
                                })
                              }
                              className="flex min-h-[46px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-100 active:scale-[0.98] dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700 dark:hover:bg-slate-800/80"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <CategoryIconBadge
                                  style={getCategoryStyle(categoryStyles, 'exp', entry.category)}
                                  size="sm"
                                />
                                <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                  {entry.category}
                                </span>
                              </span>
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            </button>
                          </div>

                          {/* Row 2: Sub-Category + Wallet */}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-label={t.txForm.subCategoryLabel}
                              onClick={() =>
                                setActivePicker({
                                  step: 'expense',
                                  entryIndex: index,
                                  field: 'subCategory',
                                })
                              }
                              className="flex min-h-[46px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-100 active:scale-[0.98] dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700 dark:hover:bg-slate-800/80"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <CategoryIconBadge
                                  style={getExpenseOrSubCategoryStyle(
                                    categoryStyles,
                                    entry.category,
                                    entry.subCategory
                                  )}
                                  size="sm"
                                />
                                <span
                                  className={`truncate text-xs ${
                                    entry.subCategory
                                      ? 'font-bold text-[#102A43] dark:text-slate-100'
                                      : 'font-semibold text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {entry.subCategory || t.txForm.subCategoryChipPlaceholder}
                                </span>
                              </span>
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            </button>

                            <button
                              type="button"
                              aria-label={t.txForm.walletAccount}
                              onClick={() =>
                                setActivePicker({
                                  step: 'expense',
                                  entryIndex: index,
                                  field: 'wallet',
                                })
                              }
                              className="flex min-h-[46px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-left transition-all hover:border-slate-300 hover:bg-slate-100 active:scale-[0.98] dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700 dark:hover:bg-slate-800/80"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <CategoryIconBadge
                                  style={getAccountStyle(entry.wallet)}
                                  size="sm"
                                />
                                <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                                  {entry.wallet}
                                </span>
                              </span>
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            </button>
                          </div>
                        </div>

                        {/* Amount & Optional Note */}
                        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          <label className="flex min-h-[54px] cursor-text items-center justify-between gap-3 px-4 py-2 transition-colors focus-within:bg-emerald-50/40 dark:focus-within:bg-emerald-950/20">
                            <span className="shrink-0 text-base font-semibold leading-6 text-slate-500 dark:text-slate-400">
                              {t.txForm.amountLabel}
                            </span>
                            <div className="flex min-w-0 flex-1 items-center justify-end">
                              <span
                                className={`shrink-0 select-none text-base font-bold leading-6 ${
                                  entry.amount
                                    ? 'text-[#102A43] dark:text-slate-100'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {currency}
                              </span>
                              <span className="inline-grid min-w-0 max-w-full items-center">
                                <span
                                  aria-hidden="true"
                                  className="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre py-1 pl-1.5 pr-0.5 text-base font-bold leading-6 tabular-nums"
                                >
                                  {entry.amount || '0'}
                                </span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  step="any"
                                  min="0"
                                  aria-label={`${t.txForm.amountLabel} (${currency})`}
                                  placeholder="0"
                                  value={entry.amount}
                                  onChange={(e) =>
                                    updateExpenseEntry(index, 'amount', e.target.value)
                                  }
                                  className="no-spinner col-start-1 row-start-1 w-full min-w-[1ch] bg-transparent py-1 pr-0.5 text-right text-base font-bold leading-6 tabular-nums text-[#102A43] placeholder:font-bold placeholder:text-slate-300 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-600"
                                />
                              </span>
                            </div>
                          </label>

                          <div className="px-4 py-2 transition-colors focus-within:bg-emerald-50/40 dark:focus-within:bg-emerald-950/20">
                            <input
                              type="text"
                              maxLength={1000}
                              aria-label={t.txForm.optionalNote}
                              placeholder={t.txForm.optionalNote}
                              value={entry.note}
                              onChange={(e) => updateExpenseEntry(index, 'note', e.target.value)}
                              className="w-full bg-transparent py-1.5 text-xs text-[#102A43] placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add Another Expense Entry + Running Total */}
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() =>
                      setExpenseEntries((prev) => [...prev, createEmptyExpenseDraft()])
                    }
                    className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-2 text-xs font-bold text-slate-600 transition-colors hover:border-slate-400 hover:bg-slate-100/80 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-300 dark:hover:bg-slate-800/70"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{t.txForm.addAnotherEntry}</span>
                  </button>

                  {totalExpensesAdded > 0 && (
                    <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <span>{ob.s6G2TotalBudgeted}</span>
                      <strong className="font-mono-num text-base font-extrabold tabular-nums text-rose-600 dark:text-rose-400">
                        {formatCurrency(totalExpensesAdded)}
                      </strong>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-6 space-y-2">
                <button
                  type="button"
                  disabled={!hasStep2Input}
                  onClick={() => {
                    if (!hasStep2Input) return;
                    setPhase('step3');
                  }}
                  className={tactilePrimaryBtn}
                >
                  <span>{ob.s6SaveAndNext}</span>
                  <ArrowRight className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExpenseEntries([createEmptyExpenseDraft()]);
                    setPhase('step3');
                  }}
                  className="flex min-h-[42px] w-full items-center justify-center text-xs font-bold text-slate-500 transition-colors hover:text-[#102A43] dark:text-slate-400"
                >
                  {ob.skipStep}
                </button>
              </div>
            </>
          )}

          {/* ==================== STEP 3 OF 4: LEND / BORROW ==================== */}
          {phase === 'step3' && (
            <>
              <div className="my-auto space-y-5 py-4">
                <div>
                  <p className="text-xs font-bold text-[#16845B] dark:text-emerald-400">
                    {ob.s6GoalStepPrefix} {formatNum(3)} / {formatNum(4)}
                  </p>
                  <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#102A43] text-balance sm:text-3xl dark:text-slate-100">
                    {ob.s6Goal3Title}
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                    {ob.s6G3Hint}
                  </p>
                </div>

                {/* Clean Lend / Borrow Type Cards */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setDebtType('lend')}
                    className={`flex min-h-[50px] items-center justify-between rounded-[14px] border px-4 py-2.5 text-xs font-semibold transition-all active:scale-[0.99] ${
                      debtType === 'lend'
                        ? 'border-[#147E52] bg-[#eaf5f0] text-[#147E52] dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200'
                        : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <span>{ob.s6G3TypeLend}</span>
                    {debtType === 'lend' && <Check className="h-4 w-4 shrink-0 text-[#147E52] dark:text-emerald-400" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDebtType('borrow')}
                    className={`flex min-h-[50px] items-center justify-between rounded-[14px] border px-4 py-2.5 text-xs font-semibold transition-all active:scale-[0.99] ${
                      debtType === 'borrow'
                        ? 'border-[#147E52] bg-[#eaf5f0] text-[#147E52] dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200'
                        : 'border-slate-200/90 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <span>{ob.s6G3TypeBorrow}</span>
                    {debtType === 'borrow' && (
                      <Check className="h-4 w-4 shrink-0 text-[#147E52] dark:text-emerald-400" />
                    )}
                  </button>
                </div>

                {/* Entry Row */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                  <input
                    type="text"
                    maxLength={120}
                    value={debtPersonInput}
                    onChange={(e) => setDebtPersonInput(e.target.value)}
                    placeholder={ob.s6G3PersonPlaceholder}
                    className="min-h-[48px] rounded-[14px] border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-[#147E52] focus:outline-none sm:col-span-5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />

                  <div className="flex min-h-[48px] items-center rounded-[14px] border border-slate-300 bg-white px-3.5 focus-within:border-[#147E52] sm:col-span-4 dark:border-slate-700 dark:bg-slate-900">
                    <span className="font-mono-num mr-1.5 text-sm font-bold text-[#147E52] dark:text-emerald-400">
                      {currency}
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      value={debtAmountInput}
                      onChange={(e) => setDebtAmountInput(e.target.value)}
                      placeholder={ob.s6G3AmountPlaceholder}
                      className="font-mono-num w-full bg-transparent text-base font-bold tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleAddDebtEntry}
                    disabled={!debtPersonInput.trim() || parsePositiveNumber(debtAmountInput) <= 0}
                    className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-[14px] bg-[#147E52] px-3.5 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(20,126,82,0.16)] transition-all hover:bg-[#0f6843] active:scale-[0.99] disabled:opacity-40 sm:col-span-3"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{ob.s6G3AddEntry}</span>
                  </button>
                </div>

                {debts.length > 0 && (
                  <div className="divide-y divide-slate-100 border-y border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                    {debts.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-extrabold text-[#102A43] dark:text-slate-100">
                            {item.person}
                          </div>
                          <div
                            className={`mt-0.5 font-bold ${
                              item.type === 'lend'
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-purple-600 dark:text-purple-400'
                            }`}
                          >
                            {item.type === 'lend' ? ob.s6G3TypeLend : ob.s6G3TypeBorrow}
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="font-mono-num text-sm font-extrabold tabular-nums text-[#102A43] dark:text-slate-100">
                            {formatCurrency(item.amount)}
                          </span>
                          <button
                            type="button"
                            aria-label={t.common.remove}
                            onClick={() =>
                              setDebts((prev) => prev.filter((d) => d.id !== item.id))
                            }
                            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-6 space-y-2">
                <button
                  type="button"
                  disabled={!hasStep3Input}
                  onClick={handleAdvanceFromStep3}
                  className={tactilePrimaryBtn}
                >
                  <span>{ob.s6SaveAndNext}</span>
                  <ArrowRight className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDebtPersonInput('');
                    setDebtAmountInput('');
                    setDebts([]);
                    setPhase('step4');
                  }}
                  className="flex min-h-[42px] w-full items-center justify-center text-xs font-bold text-slate-500 transition-colors hover:text-[#102A43] dark:text-slate-400"
                >
                  {ob.s6G3NoDebtSkip}
                </button>
              </div>
            </>
          )}

          {/* ==================== STEP 4 OF 4: WALLET & SAVINGS BALANCES ==================== */}
          {phase === 'step4' && (
            <>
              <div className="my-auto space-y-6 py-4">
                <div>
                  <p className="text-xs font-bold text-[#16845B] dark:text-emerald-400">
                    {ob.s6GoalStepPrefix} {formatNum(4)} / {formatNum(4)}
                  </p>
                  <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#102A43] text-balance sm:text-3xl dark:text-slate-100">
                    {ob.s6Goal4Title}
                  </h1>
                  <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                    {ob.s6G4Hint}
                  </p>
                </div>

                {/* Wallets Section */}
                {wallets.length > 0 && (
                  <div className="space-y-2.5">
                    <h2 className="text-xs font-extrabold tracking-wide text-slate-500 dark:text-slate-400">
                      {ob.s6G4WalletsHeading}
                    </h2>
                    <div className="space-y-2.5">
                      {wallets.map((w) => (
                        <div
                          key={w}
                          className="flex items-center justify-between gap-4 rounded-[16px] border border-slate-200/90 bg-white px-4 py-2.5 shadow-[0_4px_16px_rgba(17,24,39,0.03)] dark:border-slate-800 dark:bg-slate-900"
                        >
                          <label
                            htmlFor={`ob-wallet-v2-${w}`}
                            className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100"
                          >
                            <CategoryIconBadge
                              style={getCategoryStyle(categoryStyles, 'wal', w)}
                              size="sm"
                            />
                            <span className="truncate">{w}</span>
                          </label>

                          <div className="flex min-h-[44px] w-36 shrink-0 items-center rounded-[10px] border border-slate-200 bg-slate-50/70 px-3 focus-within:border-[#147E52] focus-within:bg-white sm:w-44 dark:border-slate-700 dark:bg-slate-950/60">
                            <span className="font-mono-num mr-1.5 text-xs font-bold text-[#147E52] dark:text-emerald-400">
                              {currency}
                            </span>
                            <input
                              id={`ob-wallet-v2-${w}`}
                              type="number"
                              inputMode="decimal"
                              min="0"
                              value={accountInputs[w] || ''}
                              onChange={(e) =>
                                setAccountInputs((prev) => ({ ...prev, [w]: e.target.value }))
                              }
                              placeholder={ob.s6G4AmountPlaceholder}
                              className="font-mono-num w-full bg-transparent text-right text-base font-bold tabular-nums text-slate-900 placeholder:text-slate-300 focus:outline-none dark:text-slate-100"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Savings Section */}
                {savingsList.length > 0 && (
                  <div className="space-y-2.5">
                    <h2 className="text-xs font-bold tracking-wide text-slate-500 dark:text-slate-400">
                      {ob.s6G4SavingsHeading}
                    </h2>
                    <div className="space-y-2.5">
                      {savingsList.map((s) => (
                        <div
                          key={s}
                          className="flex items-center justify-between gap-4 rounded-[16px] border border-slate-200/90 bg-white px-4 py-2.5 shadow-[0_4px_16px_rgba(17,24,39,0.03)] dark:border-slate-800 dark:bg-slate-900"
                        >
                          <label
                            htmlFor={`ob-savings-v2-${s}`}
                            className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100"
                          >
                            <CategoryIconBadge
                              style={getCategoryStyle(categoryStyles, 'sav', s)}
                              size="sm"
                            />
                            <span className="truncate">{s}</span>
                          </label>

                          <div className="flex min-h-[44px] w-36 shrink-0 items-center rounded-[10px] border border-slate-200 bg-slate-50/70 px-3 focus-within:border-[#147E52] focus-within:bg-white sm:w-44 dark:border-slate-700 dark:bg-slate-950/60">
                            <span className="font-mono-num mr-1.5 text-xs font-bold text-[#147E52] dark:text-emerald-400">
                              {currency}
                            </span>
                            <input
                              id={`ob-savings-v2-${s}`}
                              type="number"
                              inputMode="decimal"
                              min="0"
                              value={accountInputs[s] || ''}
                              onChange={(e) =>
                                setAccountInputs((prev) => ({ ...prev, [s]: e.target.value }))
                              }
                              placeholder={ob.s6G4AmountPlaceholder}
                              className="font-mono-num w-full bg-transparent text-right text-base font-bold tabular-nums text-slate-900 placeholder:text-slate-300 focus:outline-none dark:text-slate-100"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-slate-200/80 pt-4 dark:border-slate-800">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {ob.s6G4TotalWallets}
                  </span>
                  <span className="font-mono-num text-xl font-extrabold tabular-nums text-[#147E52] dark:text-emerald-400">
                    {formatCurrency(totalWalletAndSavings)}
                  </span>
                </div>
              </div>

              <div className="mt-6 space-y-2">
                <button
                  type="button"
                  disabled={isSubmitting || !hasStep4Input}
                  onClick={() => void handleCompleteAllSteps(false)}
                  className={tactilePrimaryBtn}
                >
                  <span>{isSubmitting ? ob.s6SavingSetup : ob.s6CompleteSetup}</span>
                  <ArrowRight className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleCompleteAllSteps(true)}
                  className="flex min-h-[42px] w-full items-center justify-center text-xs font-semibold text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400"
                >
                  {ob.skipStep}
                </button>
              </div>
            </>
          )}

          {/* ==================== STEP 7: CONGRATULATIONS & NEXT STEP ==================== */}
          {phase === 'congrats' && (
            <>
              <div className="my-auto flex flex-col items-center py-8 text-center">
                <AnimatedEmoji name="party" label="Celebration" />

                <h1 className="mt-6 text-3xl font-extrabold tracking-tight text-slate-900 text-balance sm:text-4xl dark:text-slate-100">
                  {ob.s7Title.replace('{name}', displayName)}
                </h1>

                <p className="mt-3 max-w-md text-base leading-relaxed text-slate-600 dark:text-slate-300">
                  {ob.s7Subtitle}
                </p>

                {/* Clean Unboxed Summary Strip */}
                <div className="mt-7 flex max-w-md flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 border-y border-emerald-200/70 py-4 text-xs font-extrabold text-[#0E6042] dark:border-emerald-900/60 dark:text-emerald-300">
                  {summaryItems.map((item, idx) => (
                    <React.Fragment key={item}>
                      {idx > 0 && (
                        <span
                          aria-hidden="true"
                          className="text-emerald-300 dark:text-emerald-700"
                        >
                          ·
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                        <span>{item}</span>
                      </span>
                    </React.Fragment>
                  ))}
                </div>
              </div>

              <div className="space-y-3 pt-4">
                <button
                  type="button"
                  onClick={() => onFinish({ openFirstExpense: false })}
                  className={tactilePrimaryBtn}
                >
                  <span>{ob.s7GoDashboard}</span>
                  <ArrowRight className="h-5 w-5 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => onFinish({ openFirstExpense: true })}
                  className={tactileSecondaryBtn}
                >
                  <ReceiptText className="h-4 w-4 shrink-0 text-[#16845B] dark:text-emerald-400" />
                  <span className="truncate">{ob.s7AddFirstExpense}</span>
                </button>
              </div>
            </>
          )}
        </main>
      </div>

      {/* Default OrthoGro Picker Drawer for Step 1 (Income) & Step 2 (Expenses) */}
      {activePicker && (() => {
        const list = activePicker.step === 'income' ? incomeEntries : expenseEntries;
        const pickerEntry = list[activePicker.entryIndex];
        if (!pickerEntry) return null;

        const pickerMode: TransactionPickerMode =
          activePicker.field === 'category'
            ? activePicker.step === 'income'
              ? 'inc_cat'
              : 'exp_cat'
            : activePicker.field === 'subCategory'
            ? 'sub_cat'
            : 'account';

        const pickerTitle =
          pickerMode === 'exp_cat'
            ? t.txForm.drawerChooseExpCategory
            : pickerMode === 'inc_cat'
            ? t.txForm.drawerChooseIncCategory
            : pickerMode === 'sub_cat'
            ? `${t.txForm.drawerChooseSubCategory} · ${pickerEntry.category}`
            : t.txForm.drawerChooseAccount;

        const selectedValue =
          activePicker.field === 'category'
            ? pickerEntry.category
            : activePicker.field === 'subCategory'
            ? pickerEntry.subCategory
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
            allAccountOptions={allAccountOptions}
            categoryStyles={categoryStyles}
            canCreate={Boolean(onAddListItem || onAddSubCategory)}
            onSelect={(val) => {
              if (activePicker.step === 'income') {
                updateIncomeEntry(activePicker.entryIndex, activePicker.field, val);
              } else {
                updateExpenseEntry(activePicker.entryIndex, activePicker.field, val);
              }
            }}
            onCreateItem={handleCreateFromDrawer}
            onClose={() => setActivePicker(null)}
          />
        );
      })()}
    </>
  );
};
