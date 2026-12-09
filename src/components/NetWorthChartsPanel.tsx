import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from '../i18n';
import type { CurrencySymbol, DrilldownType, Transaction } from '../types';
import { formatDisplayDate, formatMoney, getTodayISO, parseLocalDate } from '../utils/format';
import {
  groupAllDebtsByPerson,
  normalizeDebtPersonKey,
} from '../utils/debtGrouping';
import type { NetWorthSummaryData } from './NetWorthOverviewPanel';

interface NetWorthChartsPanelProps {
  summary: NetWorthSummaryData;
  transactions: Transaction[];
  wallets: string[];
  savingsList: string[];
  expenseCategories?: string[];
  incomeCategories?: string[];
  expenseSubCategories?: Record<string, string[]>;
  walletBalances: Record<string, number>;
  currency: CurrencySymbol;
  onSelectDrilldown?: (type: DrilldownType, key?: string | null) => void;
  onInspectDebt?: (tx: Transaction) => void;
  onClose?: () => void;
}

type NetWorthBarFilter = 'monthly' | 'yearly' | 'custom';
type CategoryBarFilter = 'daily' | 'monthly' | 'yearly' | 'custom';
type HistoryGroup = 'netWorth' | 'wallets' | 'savings' | 'lent' | 'liabilities';
type CategoryTrendType = 'expense' | 'income';

interface HistoryPoint {
  date: string;
  label: string;
  value: number;
}

interface CategoryTrendPoint {
  startISO: string;
  endISO: string;
  label: string;
  rangeLabel: string;
  value: number;
  count: number;
}

const CATEGORY_TREND_THEME: Record<
  CategoryTrendType,
  {
    barFillClass: string;
    barSoftFillClass: string;
    peakDotClass: string;
    highlightColClass: string;
    textClass: string;
    tabActiveClass: string;
    chipActiveClass: string;
    filterBtnClass: string;
  }
> = {
  expense: {
    barFillClass: 'fill-[#E11D48] dark:fill-rose-400',
    barSoftFillClass: 'fill-[#E11D48]/65 dark:fill-rose-400/60',
    peakDotClass: 'fill-[#BE123C] dark:fill-rose-300',
    highlightColClass: 'fill-rose-500/8 dark:fill-rose-400/12',
    textClass: 'text-[#D94848] dark:text-rose-400',
    tabActiveClass: 'bg-white font-bold text-[#D94848] shadow-xs dark:bg-slate-800 dark:text-rose-400',
    chipActiveClass:
      'border-rose-300 bg-rose-50 font-bold text-[#D94848] dark:border-rose-500/50 dark:bg-rose-950/45 dark:text-rose-300',
    filterBtnClass:
      'border-rose-200 bg-rose-50/70 text-[#BE123C] hover:bg-rose-100/70 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70',
  },
  income: {
    barFillClass: 'fill-[#15803d] dark:fill-emerald-400',
    barSoftFillClass: 'fill-[#15803d]/65 dark:fill-emerald-400/60',
    peakDotClass: 'fill-[#14532d] dark:fill-emerald-300',
    highlightColClass: 'fill-emerald-500/8 dark:fill-emerald-400/12',
    textClass: 'text-[#147E52] dark:text-emerald-400',
    tabActiveClass:
      'bg-white font-bold text-[#147E52] shadow-xs dark:bg-slate-800 dark:text-emerald-400',
    chipActiveClass:
      'border-emerald-300 bg-emerald-50 font-bold text-[#147E52] dark:border-emerald-500/50 dark:bg-emerald-950/45 dark:text-emerald-300',
    filterBtnClass:
      'border-emerald-200 bg-[#F4FAF6] text-[#14532d] hover:bg-emerald-100/80 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70',
  },
};

const HISTORY_GROUP_THEME: Record<
  HistoryGroup,
  {
    barFillClass: string;
    barSoftFillClass: string;
    highlightColClass: string;
    textClass: string;
    tabActiveClass: string;
    chipActiveClass: string;
  }
> = {
  netWorth: {
    barFillClass: 'fill-[#15803d] dark:fill-emerald-400',
    barSoftFillClass: 'fill-[#15803d]/68 dark:fill-emerald-400/60',
    highlightColClass: 'fill-emerald-500/8 dark:fill-emerald-400/12',
    textClass: 'text-[#146C43] dark:text-emerald-400',
    tabActiveClass:
      'bg-white font-bold text-[#146C43] shadow-xs dark:bg-slate-800 dark:text-emerald-400',
    chipActiveClass:
      'border-emerald-300 bg-emerald-50 font-bold text-[#146C43] dark:border-emerald-500/50 dark:bg-emerald-950/45 dark:text-emerald-300',
  },
  wallets: {
    barFillClass: 'fill-[#147E52] dark:fill-emerald-400',
    barSoftFillClass: 'fill-[#147E52]/68 dark:fill-emerald-400/60',
    highlightColClass: 'fill-emerald-500/8 dark:fill-emerald-400/12',
    textClass: 'text-[#147E52] dark:text-emerald-400',
    tabActiveClass:
      'bg-white font-bold text-[#147E52] shadow-xs dark:bg-slate-800 dark:text-emerald-400',
    chipActiveClass:
      'border-emerald-300 bg-emerald-50 font-bold text-[#147E52] dark:border-emerald-500/50 dark:bg-emerald-950/45 dark:text-emerald-300',
  },
  savings: {
    barFillClass: 'fill-[#0284C7] dark:fill-sky-400',
    barSoftFillClass: 'fill-[#0284C7]/68 dark:fill-sky-400/60',
    highlightColClass: 'fill-sky-500/8 dark:fill-sky-400/12',
    textClass: 'text-[#0284C7] dark:text-sky-400',
    tabActiveClass: 'bg-white font-bold text-[#0284C7] shadow-xs dark:bg-slate-800 dark:text-sky-400',
    chipActiveClass:
      'border-sky-300 bg-sky-50 font-bold text-[#0284C7] dark:border-sky-500/50 dark:bg-sky-950/45 dark:text-sky-300',
  },
  lent: {
    barFillClass: 'fill-[#D97706] dark:fill-amber-400',
    barSoftFillClass: 'fill-[#D97706]/68 dark:fill-amber-400/60',
    highlightColClass: 'fill-amber-500/8 dark:fill-amber-400/12',
    textClass: 'text-[#D97706] dark:text-amber-400',
    tabActiveClass:
      'bg-white font-bold text-[#D97706] shadow-xs dark:bg-slate-800 dark:text-amber-400',
    chipActiveClass:
      'border-amber-300 bg-amber-50 font-bold text-[#B45309] dark:border-amber-500/50 dark:bg-amber-950/45 dark:text-amber-300',
  },
  liabilities: {
    barFillClass: 'fill-[#D94848] dark:fill-rose-400',
    barSoftFillClass: 'fill-[#D94848]/68 dark:fill-rose-400/60',
    highlightColClass: 'fill-rose-500/8 dark:fill-rose-400/12',
    textClass: 'text-[#D94848] dark:text-rose-400',
    tabActiveClass: 'bg-white font-bold text-[#D94848] shadow-xs dark:bg-slate-800 dark:text-rose-400',
    chipActiveClass:
      'border-rose-300 bg-rose-50 font-bold text-[#D94848] dark:border-rose-500/50 dark:bg-rose-950/45 dark:text-rose-300',
  },
};

function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMonthEndISO(year: number, monthIndex: number): string {
  return toISODate(new Date(year, monthIndex + 1, 0));
}

function formatShortMonth(dateISO: string, lang: 'en' | 'bn'): string {
  const dt = parseLocalDate(dateISO);
  if (!dt) return dateISO.slice(5, 7);
  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
      month: 'short',
    }).format(dt);
  } catch {
    return dateISO.slice(5, 7);
  }
}

function formatLongMonthYear(dateISO: string, lang: 'en' | 'bn'): string {
  const dt = parseLocalDate(dateISO);
  if (!dt) return dateISO.slice(0, 7);
  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
      month: 'long',
      year: 'numeric',
    }).format(dt);
  } catch {
    return dateISO.slice(0, 7);
  }
}

function formatShortMonthYear(dateISO: string, lang: 'en' | 'bn'): string {
  const dt = parseLocalDate(dateISO);
  if (!dt) return dateISO.slice(0, 7);
  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
      month: 'short',
      year: '2-digit',
    }).format(dt);
  } catch {
    return dateISO.slice(0, 7);
  }
}

function formatShortDayMonth(dateISO: string, lang: 'en' | 'bn'): string {
  const dt = parseLocalDate(dateISO);
  if (!dt) return dateISO.slice(5);
  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
      day: 'numeric',
      month: 'short',
    }).format(dt);
  } catch {
    return dateISO.slice(5);
  }
}

function formatCompactAxisTick(val: number): string {
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (abs >= 1_000_000) {
    const m = abs / 1_000_000;
    return `${sign}${m >= 10 ? Math.round(m) : m.toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (abs >= 1_000) {
    const k = abs / 1_000;
    return `${sign}${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `${sign}${Math.round(abs)}`;
}

function getSixMonthsAgoISO(todayISO: string): string {
  const dt = parseLocalDate(todayISO) || new Date();
  return toISODate(new Date(dt.getFullYear(), dt.getMonth() - 5, 1));
}

function computeTargetValueAtDate(
  cutoffISO: string,
  todayISO: string,
  group: HistoryGroup,
  targetId: string,
  transactions: Transaction[],
  wallets: string[],
  savingsList: string[],
  walletBalances: Record<string, number>,
  liveSummary: NetWorthSummaryData
): number {
  const isLive = cutoffISO >= todayISO;

  const getAccountBalanceAt = (acc: string): number => {
    const live = walletBalances[acc] || 0;
    if (isLive) return live;
    let deltaAfterCutoff = 0;
    transactions.forEach((tx) => {
      const d = tx.rawDate || '';
      if (!d || d <= cutoffISO || d > todayISO) return;
      if (tx.type === 'income' && tx.wallet === acc) {
        deltaAfterCutoff += tx.amount;
      } else if (tx.type === 'expense' && tx.wallet === acc) {
        deltaAfterCutoff -= tx.amount;
      } else if (tx.type === 'transfer') {
        if (tx.fromWallet === acc) deltaAfterCutoff -= tx.amount + (tx.charge || 0);
        if (tx.toWallet === acc) deltaAfterCutoff += tx.amount;
      } else if (tx.type === 'lend' && tx.wallet === acc) {
        deltaAfterCutoff -= tx.amount;
      } else if (tx.type === 'borrow' && tx.wallet === acc) {
        deltaAfterCutoff += tx.amount;
      } else if (tx.type === 'partial_payment' && tx.wallet === acc) {
        deltaAfterCutoff += tx.isLendPay ? tx.amount : -tx.amount;
      } else if ((tx.type === 'correction' || tx.type === 'adjustment') && tx.wallet === acc) {
        deltaAfterCutoff += tx.amount;
      }
    });
    return live - deltaAfterCutoff;
  };

  const getDebtTotalsAt = (
    kind: 'lend' | 'borrow',
    specificTarget?: { mode: 'id' | 'person'; key: string }
  ): number => {
    const matchesTarget = (tx: Transaction): boolean => {
      if (!specificTarget) return true;
      if (specificTarget.mode === 'id') return tx.id === specificTarget.key;
      const norm = normalizeDebtPersonKey(tx.title) || `__unnamed_${tx.id}`;
      return norm === specificTarget.key;
    };

    if (isLive) {
      if (!specificTarget) {
        return kind === 'lend' ? liveSummary.totalLend : liveSummary.totalBorrow;
      }
      if (specificTarget.mode === 'id') {
        const list = kind === 'lend' ? liveSummary.activeLendItems : liveSummary.activeBorrowItems;
        const found = list.find((it) => it.tx.id === specificTarget.key);
        return found ? found.due : 0;
      }
      let livePersonDue = 0;
      transactions.forEach((tx) => {
        if (tx.type !== kind || tx.resolved) return;
        if (!matchesTarget(tx)) return;
        const due = tx.remainingBalance !== undefined ? tx.remainingBalance : tx.amount;
        if (due > 0) livePersonDue += due;
      });
      return Number(livePersonDue.toPrecision(12));
    }

    const paidByParent: Record<string, number> = {};
    let unlinkedPaid = 0;

    transactions.forEach((tx) => {
      const d = tx.rawDate || '';
      if (!d || d > cutoffISO) return;
      if (tx.type === 'partial_payment') {
        const matchesKind = kind === 'lend' ? Boolean(tx.isLendPay) : !tx.isLendPay;
        if (!matchesKind) return;
        if (tx.parentId) {
          paidByParent[tx.parentId] = (paidByParent[tx.parentId] || 0) + tx.amount;
        } else {
          unlinkedPaid += tx.amount;
        }
      }
    });

    let total = 0;
    transactions.forEach((tx) => {
      if (tx.type !== kind) return;
      if (!matchesTarget(tx)) return;
      const d = tx.rawDate || '';
      if (!d || d > cutoffISO) return;
      const paid = paidByParent[tx.id] || 0;
      total += Math.max(0, tx.amount - paid);
    });

    if (!specificTarget) {
      total = Math.max(0, total - unlinkedPaid);
    }
    return total;
  };

  if (group === 'wallets') {
    if (targetId.startsWith('acc:')) {
      return getAccountBalanceAt(targetId.slice(4));
    }
    return wallets.reduce((sum, w) => sum + getAccountBalanceAt(w), 0);
  }

  if (group === 'savings') {
    if (targetId.startsWith('acc:')) {
      return getAccountBalanceAt(targetId.slice(4));
    }
    return savingsList.reduce((sum, s) => sum + getAccountBalanceAt(s), 0);
  }

  if (group === 'lent') {
    if (targetId.startsWith('person:')) {
      return getDebtTotalsAt('lend', { mode: 'person', key: targetId.slice(7) });
    }
    if (targetId.startsWith('debt:')) {
      return getDebtTotalsAt('lend', { mode: 'id', key: targetId.slice(5) });
    }
    return getDebtTotalsAt('lend');
  }

  if (group === 'liabilities') {
    if (targetId.startsWith('person:')) {
      return getDebtTotalsAt('borrow', { mode: 'person', key: targetId.slice(7) });
    }
    if (targetId.startsWith('debt:')) {
      return getDebtTotalsAt('borrow', { mode: 'id', key: targetId.slice(5) });
    }
    return getDebtTotalsAt('borrow');
  }

  if (isLive) return liveSummary.netWorth;
  const walletsTotal = wallets.reduce((sum, w) => sum + getAccountBalanceAt(w), 0);
  const savingsTotal = savingsList.reduce((sum, s) => sum + getAccountBalanceAt(s), 0);
  const lendTotal = getDebtTotalsAt('lend');
  const borrowTotal = getDebtTotalsAt('borrow');
  return walletsTotal + savingsTotal + lendTotal - borrowTotal;
}

/** Reusable horizontal swipe gesture hook matching Home card swipe physics */
function useHorizontalSwipe({
  enabled,
  canGoForward,
  onStep,
}: {
  enabled: boolean;
  canGoForward: boolean;
  onStep: (delta: -1 | 1) => void;
}) {
  const [swipeX, setSwipeX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const dragRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    axis: 'x' | 'y' | null;
  }>({ dragging: false, startX: 0, startY: 0, axis: null });
  const didSwipeRef = useRef(false);

  const handleStart = (clientX: number, clientY: number) => {
    didSwipeRef.current = false;
    if (!enabled) return;
    dragRef.current = { dragging: true, startX: clientX, startY: clientY, axis: null };
  };

  const handleMove = (clientX: number, clientY: number) => {
    const st = dragRef.current;
    if (!st.dragging) return;
    const dx = clientX - st.startX;
    const dy = clientY - st.startY;
    if (!st.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.15) {
        st.axis = 'x';
        setIsSwiping(true);
      } else {
        st.axis = 'y';
        st.dragging = false;
        return;
      }
    }
    if (st.axis === 'x') {
      didSwipeRef.current = true;
      // Add gentle rubber-band resistance if pulling forward past present
      const resisted = !canGoForward && dx < 0 ? dx * 0.25 : dx;
      const clamped = Math.max(-64, Math.min(64, resisted));
      setSwipeX(clamped);
    }
  };

  const handleEnd = () => {
    const st = dragRef.current;
    if (!st.dragging) return;
    st.dragging = false;
    setIsSwiping(false);
    if (st.axis === 'x') {
      if (swipeX > 36) {
        onStep(-1);
      } else if (swipeX < -36 && canGoForward) {
        onStep(1);
      }
    }
    st.axis = null;
    setSwipeX(0);
    if (didSwipeRef.current) {
      window.setTimeout(() => {
        didSwipeRef.current = false;
      }, 0);
    }
  };

  return {
    swipeX,
    isSwiping,
    didSwipeRef,
    bind: {
      onTouchStart: (e: React.TouchEvent) => {
        if (e.touches.length === 1) handleStart(e.touches[0].clientX, e.touches[0].clientY);
      },
      onTouchMove: (e: React.TouchEvent) => {
        if (e.touches.length === 1) handleMove(e.touches[0].clientX, e.touches[0].clientY);
      },
      onTouchEnd: handleEnd,
      onTouchCancel: handleEnd,
      onMouseDown: (e: React.MouseEvent) => {
        if (e.button === 0) handleStart(e.clientX, e.clientY);
      },
      onMouseMove: (e: React.MouseEvent) => {
        if (e.buttons === 1) handleMove(e.clientX, e.clientY);
      },
      onMouseUp: handleEnd,
      onMouseLeave: handleEnd,
    },
  };
}

export const NetWorthChartsPanel: React.FC<NetWorthChartsPanelProps> = ({
  summary,
  transactions,
  wallets,
  savingsList,
  expenseCategories = [],
  incomeCategories = [],
  expenseSubCategories = {},
  walletBalances,
  currency,
  onSelectDrilldown,
}) => {
  const { lang, t } = useTranslation();
  const todayISO = getTodayISO();

  // Chart 1: Net Worth History Bar Chart state
  const [historyGroup, setHistoryGroup] = useState<HistoryGroup>('netWorth');
  const [historyTargetId, setHistoryTargetId] = useState<string>('__all__');
  const [historyFilter, setHistoryFilter] = useState<NetWorthBarFilter>('monthly');
  const [historyOffset, setHistoryOffset] = useState<number>(0); // 0 = latest window, -1 = previous window
  const [customStart, setCustomStart] = useState<string>(() => getSixMonthsAgoISO(todayISO));
  const [customEnd, setCustomEnd] = useState<string>(todayISO);
  const [selectedHistoryIdx, setSelectedHistoryIdx] = useState<number | null>(null);
  const [historyMenuOpen, setHistoryMenuOpen] = useState(false);
  const historyMenuRef = useRef<HTMLDivElement | null>(null);

  // Chart 2: Category Income & Expense Bar Chart state
  const [catTrendType, setCatTrendType] = useState<CategoryTrendType>('expense');
  const [catTrendCategory, setCatTrendCategory] = useState<string>('__all__');
  const [catTrendSubCategory, setCatTrendSubCategory] = useState<string>('__all__');
  const [catTrendFilter, setCatTrendFilter] = useState<CategoryBarFilter>('monthly');
  const [catOffset, setCatOffset] = useState<number>(0);
  const [catCustomStart, setCatCustomStart] = useState<string>(() => getSixMonthsAgoISO(todayISO));
  const [catCustomEnd, setCatCustomEnd] = useState<string>(todayISO);
  const [selectedCatIdx, setSelectedCatIdx] = useState<number | null>(null);
  const [catMenuOpen, setCatMenuOpen] = useState(false);
  const catMenuRef = useRef<HTMLDivElement | null>(null);

  // Dismiss open dropdowns on outside pointerdown
  useEffect(() => {
    if (!historyMenuOpen && !catMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (historyMenuOpen && historyMenuRef.current && !historyMenuRef.current.contains(target)) {
        setHistoryMenuOpen(false);
      }
      if (catMenuOpen && catMenuRef.current && !catMenuRef.current.contains(target)) {
        setCatMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [historyMenuOpen, catMenuOpen]);

  const stepHistoryPeriod = (delta: -1 | 1) => {
    setHistoryOffset((prev) => Math.min(0, prev + delta));
    setSelectedHistoryIdx(null);
  };

  const stepCatPeriod = (delta: -1 | 1) => {
    setCatOffset((prev) => Math.min(0, prev + delta));
    setSelectedCatIdx(null);
  };

  const historySwipe = useHorizontalSwipe({
    enabled: historyFilter !== 'custom',
    canGoForward: historyOffset < 0,
    onStep: stepHistoryPeriod,
  });

  const catSwipe = useHorizontalSwipe({
    enabled: catTrendFilter !== 'custom',
    canGoForward: catOffset < 0,
    onStep: stepCatPeriod,
  });

  // ==================== 1. NET WORTH HISTORY BAR DATA ====================
  const historyTargetOptions = useMemo<Array<{ id: string; label: string }>>(() => {
    if (historyGroup === 'netWorth') return [];
    if (historyGroup === 'wallets') {
      return [
        { id: '__all__', label: t.modals.chartAllWallets },
        ...wallets.map((w) => ({ id: `acc:${w}`, label: w })),
      ];
    }
    if (historyGroup === 'savings') {
      return [
        { id: '__all__', label: t.modals.chartAllSavings },
        ...savingsList.map((s) => ({ id: `acc:${s}`, label: s })),
      ];
    }
    if (historyGroup === 'lent') {
      const lendGroups = groupAllDebtsByPerson(transactions, 'lend', t.dashboard.lentReceivable);
      return [
        { id: '__all__', label: t.modals.chartAllLent },
        ...lendGroups.map((g) => ({
          id: `person:${g.personKey}`,
          label: g.personName,
        })),
      ];
    }
    const borrowGroups = groupAllDebtsByPerson(
      transactions,
      'borrow',
      t.dashboard.borrowedPayable
    );
    return [
      { id: '__all__', label: t.modals.chartAllLiabilities },
      ...borrowGroups.map((g) => ({
        id: `person:${g.personKey}`,
        label: g.personName,
      })),
    ];
  }, [
    historyGroup,
    wallets,
    savingsList,
    transactions,
    t.modals.chartAllWallets,
    t.modals.chartAllSavings,
    t.modals.chartAllLent,
    t.modals.chartAllLiabilities,
    t.dashboard.lentReceivable,
    t.dashboard.borrowedPayable,
  ]);

  const activeHistoryTargetLabel = useMemo(() => {
    if (historyGroup === 'netWorth') return t.dashboard.netWorth;
    const found = historyTargetOptions.find((opt) => opt.id === historyTargetId);
    return found ? found.label : historyTargetOptions[0]?.label || t.dashboard.netWorth;
  }, [historyGroup, historyTargetOptions, historyTargetId, t.dashboard.netWorth]);

  const { historyRangeLabel, historyPoints } = useMemo((): {
    historyRangeLabel: string;
    historyPoints: HistoryPoint[];
  } => {
    const now = parseLocalDate(todayISO) || new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    const makePoint = (dateISO: string, label: string): HistoryPoint => ({
      date: dateISO,
      label,
      value: computeTargetValueAtDate(
        dateISO,
        todayISO,
        historyGroup,
        historyTargetId,
        transactions,
        wallets,
        savingsList,
        walletBalances,
        summary
      ),
    });

    if (historyFilter === 'monthly') {
      // Clean 6-month sliding window (swipeable by 6 months)
      const endMonthOffset = historyOffset * 6;
      const pts: HistoryPoint[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(currentYear, currentMonth + endMonthOffset - i, 1);
        const isCurrentMonth =
          d.getFullYear() === currentYear && d.getMonth() === currentMonth;
        const dateISO = isCurrentMonth
          ? todayISO
          : getMonthEndISO(d.getFullYear(), d.getMonth());
        pts.push(makePoint(dateISO, formatShortMonth(dateISO, lang)));
      }
      const first = pts[0]?.date || todayISO;
      const last = pts[pts.length - 1]?.date || todayISO;
      return {
        historyRangeLabel: `${formatShortMonthYear(first, lang)} – ${formatShortMonthYear(last, lang)}`,
        historyPoints: pts,
      };
    }

    if (historyFilter === 'yearly') {
      // Clean 6-year sliding window (swipeable by 6 years)
      const endYear = currentYear + historyOffset * 6;
      const startYear = endYear - 5;
      const pts: HistoryPoint[] = [];
      for (let y = startYear; y <= endYear; y++) {
        const dateISO = y === currentYear ? todayISO : `${y}-12-31`;
        pts.push(makePoint(dateISO, String(y)));
      }
      return {
        historyRangeLabel: `${startYear} – ${endYear}`,
        historyPoints: pts,
      };
    }

    // Custom date range (up to 6 evenly spaced clean bars)
    const safeStart =
      customStart && customEnd && customStart <= customEnd
        ? customStart
        : customEnd || todayISO;
    const safeEnd =
      customStart && customEnd && customStart <= customEnd
        ? customEnd
        : customStart || todayISO;
    const startDt = parseLocalDate(safeStart) || now;
    const endDt = parseLocalDate(safeEnd) || now;
    const diffDays = Math.max(
      0,
      Math.round((endDt.getTime() - startDt.getTime()) / (1000 * 60 * 60 * 24))
    );

    const pts: HistoryPoint[] = [];
    if (diffDays === 0) {
      pts.push(makePoint(safeEnd, formatShortDayMonth(safeEnd, lang)));
    } else {
      const steps = Math.min(6, Math.max(2, Math.min(diffDays + 1, 6)));
      const seen = new Set<string>();
      for (let i = 0; i < steps; i++) {
        const dayOffset = Math.round((i / (steps - 1)) * diffDays);
        const d = new Date(
          startDt.getFullYear(),
          startDt.getMonth(),
          startDt.getDate() + dayOffset
        );
        const dateISO = i === steps - 1 ? safeEnd : toISODate(d);
        if (seen.has(dateISO)) continue;
        seen.add(dateISO);
        const label =
          diffDays > 180
            ? formatShortMonthYear(dateISO, lang)
            : formatShortDayMonth(dateISO, lang);
        pts.push(makePoint(dateISO, label));
      }
    }

    return {
      historyRangeLabel: `${formatShortDayMonth(safeStart, lang)} – ${formatShortDayMonth(safeEnd, lang)}`,
      historyPoints: pts,
    };
  }, [
    historyFilter,
    historyOffset,
    historyGroup,
    historyTargetId,
    customStart,
    customEnd,
    todayISO,
    transactions,
    wallets,
    savingsList,
    walletBalances,
    summary,
    lang,
  ]);

  // Bar geometry for Chart 1 (supports positive + negative values cleanly)
  const historyBarGeometry = useMemo(() => {
    const width = 360;
    const height = 148;
    const padLeft = 36;
    const padRight = 10;
    const padTop = 14;
    const padBottom = 10;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const values = historyPoints.map((p) => p.value);
    const rawMin = values.length > 0 ? Math.min(0, ...values) : 0;
    const rawMax = values.length > 0 ? Math.max(0, ...values) : 0;
    const span = rawMax - rawMin;
    const effectiveMin = span === 0 ? 0 : rawMin;
    const effectiveMax = span === 0 ? 1 : rawMax;
    const effectiveSpan = effectiveMax - effectiveMin;

    const yFor = (val: number) =>
      padTop + ((effectiveMax - val) / effectiveSpan) * plotH;

    const zeroY = span === 0 ? padTop + plotH : yFor(0);
    const count = Math.max(1, historyPoints.length);
    const slotW = plotW / count;
    const barW = Math.min(28, Math.max(12, slotW * 0.54));

    const bars = historyPoints.map((pt, idx) => {
      const slotX = padLeft + idx * slotW;
      const cx = slotX + slotW / 2;
      const valY = span === 0 ? zeroY : yFor(pt.value);
      const isNegative = pt.value < 0;
      const rawH = Math.abs(valY - zeroY);
      const barH = pt.value === 0 ? 2 : Math.max(4, rawH);
      const y = isNegative ? zeroY : zeroY - barH;
      return {
        ...pt,
        slotX,
        slotW,
        cx,
        x: cx - barW / 2,
        y,
        width: barW,
        height: barH,
        isNegative,
      };
    });

    const ticks: Array<{ y: number; label: string; isZero: boolean }> = [];
    if (span === 0) {
      ticks.push({ y: zeroY, label: '0', isZero: true });
    } else if (rawMin < 0 && rawMax > 0) {
      ticks.push({ y: padTop, label: formatCompactAxisTick(rawMax), isZero: false });
      ticks.push({ y: zeroY, label: '0', isZero: true });
      ticks.push({ y: padTop + plotH, label: formatCompactAxisTick(rawMin), isZero: false });
    } else if (rawMin < 0) {
      ticks.push({ y: zeroY, label: '0', isZero: true });
      ticks.push({
        y: padTop + plotH / 2,
        label: formatCompactAxisTick(rawMin / 2),
        isZero: false,
      });
      ticks.push({ y: padTop + plotH, label: formatCompactAxisTick(rawMin), isZero: false });
    } else {
      ticks.push({ y: padTop, label: formatCompactAxisTick(rawMax), isZero: false });
      ticks.push({
        y: padTop + plotH / 2,
        label: formatCompactAxisTick(rawMax / 2),
        isZero: false,
      });
      ticks.push({ y: zeroY, label: '0', isZero: true });
    }

    return { width, height, padLeft, padRight, padTop, padBottom, zeroY, bars, ticks };
  }, [historyPoints]);

  const activeHistoryIdx =
    selectedHistoryIdx !== null && selectedHistoryIdx < historyBarGeometry.bars.length
      ? selectedHistoryIdx
      : historyBarGeometry.bars.length - 1;
  const activeHistoryPoint = historyBarGeometry.bars[activeHistoryIdx] || null;
  const prevHistoryPoint =
    activeHistoryIdx > 0 ? historyBarGeometry.bars[activeHistoryIdx - 1] : null;
  const activeHistoryDelta =
    activeHistoryPoint && prevHistoryPoint
      ? activeHistoryPoint.value - prevHistoryPoint.value
      : null;
  const historyTheme = HISTORY_GROUP_THEME[historyGroup];

  const historyGroupTabs: Array<{ id: HistoryGroup; label: string }> = [
    { id: 'netWorth', label: t.dashboard.netWorth },
    { id: 'wallets', label: t.modals.groupWallets },
    { id: 'savings', label: t.modals.groupSavings },
    { id: 'lent', label: t.modals.groupLent },
    { id: 'liabilities', label: t.modals.groupLiabilities },
  ];

  const historyFilterOptions: Array<{ id: NetWorthBarFilter; label: string }> = [
    { id: 'monthly', label: t.modals.chartMonthly6M },
    { id: 'yearly', label: t.modals.chartYearly6Y },
    { id: 'custom', label: t.common.custom },
  ];
  const activeHistoryFilterLabel =
    historyFilterOptions.find((o) => o.id === historyFilter)?.label || t.modals.chartMonthly6M;

  // ==================== 2. CATEGORY INCOME & EXPENSE BAR DATA ====================
  const categoryOptions = useMemo<Array<{ id: string; label: string }>>(() => {
    const baseList = catTrendType === 'expense' ? expenseCategories : incomeCategories;
    const seen = new Set<string>();
    const names: string[] = [];

    const addUnique = (raw?: string) => {
      const trimmed = (raw || '').trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      names.push(trimmed);
    };

    baseList.forEach((c) => addUnique(c));
    transactions.forEach((tx) => {
      if (tx.type === catTrendType && tx.category) {
        addUnique(tx.category);
      }
    });

    return [
      {
        id: '__all__',
        label: catTrendType === 'expense' ? t.modals.chartAllExpenses : t.modals.chartAllIncome,
      },
      ...names.map((name) => ({ id: name, label: name })),
    ];
  }, [
    catTrendType,
    expenseCategories,
    incomeCategories,
    transactions,
    t.modals.chartAllExpenses,
    t.modals.chartAllIncome,
  ]);

  const effectiveCatCategory = useMemo(() => {
    if (catTrendCategory === '__all__') return '__all__';
    const matched = categoryOptions.find(
      (opt) => opt.id.toLowerCase() === catTrendCategory.toLowerCase()
    );
    return matched ? matched.id : '__all__';
  }, [catTrendCategory, categoryOptions]);

  const subCategoryOptions = useMemo<Array<{ id: string; label: string }>>(() => {
    if (catTrendType !== 'expense' || effectiveCatCategory === '__all__') return [];
    const seen = new Set<string>();
    const subs: string[] = [];

    const addUnique = (raw?: string) => {
      const trimmed = (raw || '').trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      subs.push(trimmed);
    };

    const configuredEntry = Object.entries(expenseSubCategories).find(
      ([parent]) => parent.trim().toLowerCase() === effectiveCatCategory.trim().toLowerCase()
    );
    if (configuredEntry && Array.isArray(configuredEntry[1])) {
      configuredEntry[1].forEach((s) => addUnique(s));
    }

    transactions.forEach((tx) => {
      if (
        tx.type === 'expense' &&
        (tx.category || '').trim().toLowerCase() === effectiveCatCategory.trim().toLowerCase() &&
        tx.subCategory
      ) {
        addUnique(tx.subCategory);
      }
    });

    if (subs.length === 0) return [];
    return [
      { id: '__all__', label: t.modals.chartAllSubCategories },
      ...subs.map((sub) => ({ id: sub, label: sub })),
    ];
  }, [
    catTrendType,
    effectiveCatCategory,
    expenseSubCategories,
    transactions,
    t.modals.chartAllSubCategories,
  ]);

  const effectiveCatSubCategory = useMemo(() => {
    if (catTrendSubCategory === '__all__' || subCategoryOptions.length === 0) return '__all__';
    const matched = subCategoryOptions.find(
      (opt) => opt.id.toLowerCase() === catTrendSubCategory.toLowerCase()
    );
    return matched ? matched.id : '__all__';
  }, [catTrendSubCategory, subCategoryOptions]);

  const activeCatTargetLabel = useMemo(() => {
    if (effectiveCatCategory === '__all__') {
      return catTrendType === 'expense' ? t.modals.chartAllExpenses : t.modals.chartAllIncome;
    }
    if (effectiveCatSubCategory !== '__all__') {
      return `${effectiveCatCategory} › ${effectiveCatSubCategory}`;
    }
    return effectiveCatCategory;
  }, [
    effectiveCatCategory,
    effectiveCatSubCategory,
    catTrendType,
    t.modals.chartAllExpenses,
    t.modals.chartAllIncome,
  ]);

  const matchingCategoryTransactions = useMemo(() => {
    const catLower = effectiveCatCategory.trim().toLowerCase();
    const subLower = effectiveCatSubCategory.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (tx.type !== catTrendType) return false;
      if (!tx.rawDate) return false;
      if (effectiveCatCategory !== '__all__') {
        if ((tx.category || '').trim().toLowerCase() !== catLower) return false;
        if (catTrendType === 'expense' && effectiveCatSubCategory !== '__all__') {
          if ((tx.subCategory || '').trim().toLowerCase() !== subLower) return false;
        }
      }
      return true;
    });
  }, [transactions, catTrendType, effectiveCatCategory, effectiveCatSubCategory]);

  const { catRangeLabel, catTrendPoints } = useMemo((): {
    catRangeLabel: string;
    catTrendPoints: CategoryTrendPoint[];
  } => {
    const now = parseLocalDate(todayISO) || new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    const aggregateBucket = (
      startISO: string,
      endISO: string,
      label: string,
      rangeLabel: string
    ): CategoryTrendPoint => {
      let value = 0;
      let count = 0;
      matchingCategoryTransactions.forEach((tx) => {
        const d = tx.rawDate || '';
        if (d >= startISO && d <= endISO) {
          value += Number(tx.amount) || 0;
          count += 1;
        }
      });
      return {
        startISO,
        endISO,
        label,
        rangeLabel,
        value: Number(value.toPrecision(12)),
        count,
      };
    };

    if (catTrendFilter === 'daily') {
      // Full month daily bar chart (swipeable by ±1 month)
      const targetDate = new Date(currentYear, currentMonth + catOffset, 1);
      const y = targetDate.getFullYear();
      const m = targetDate.getMonth();
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const pts: CategoryTrendPoint[] = [];

      for (let day = 1; day <= daysInMonth; day++) {
        const iso = toISODate(new Date(y, m, day));
        pts.push(
          aggregateBucket(iso, iso, String(day), formatDisplayDate(iso, lang))
        );
      }

      return {
        catRangeLabel: formatLongMonthYear(toISODate(targetDate), lang),
        catTrendPoints: pts,
      };
    }

    if (catTrendFilter === 'monthly') {
      // Clean 6-month sliding window (swipeable by ±6 months)
      const endMonthOffset = catOffset * 6;
      const pts: CategoryTrendPoint[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(currentYear, currentMonth + endMonthOffset - i, 1);
        const startISO = toISODate(d);
        const isCurrentMonth =
          d.getFullYear() === currentYear && d.getMonth() === currentMonth;
        const endISO = isCurrentMonth
          ? todayISO
          : getMonthEndISO(d.getFullYear(), d.getMonth());
        pts.push(
          aggregateBucket(
            startISO,
            endISO,
            formatShortMonth(startISO, lang),
            formatShortMonthYear(startISO, lang)
          )
        );
      }
      const first = pts[0]?.startISO || todayISO;
      const last = pts[pts.length - 1]?.startISO || todayISO;
      return {
        catRangeLabel: `${formatShortMonthYear(first, lang)} – ${formatShortMonthYear(last, lang)}`,
        catTrendPoints: pts,
      };
    }

    if (catTrendFilter === 'yearly') {
      // Clean 6-year sliding window (swipeable by ±6 years)
      const endYear = currentYear + catOffset * 6;
      const startYear = endYear - 5;
      const pts: CategoryTrendPoint[] = [];
      for (let y = startYear; y <= endYear; y++) {
        const startISO = `${y}-01-01`;
        const endISO = y === currentYear ? todayISO : `${y}-12-31`;
        pts.push(aggregateBucket(startISO, endISO, String(y), String(y)));
      }
      return {
        catRangeLabel: `${startYear} – ${endYear}`,
        catTrendPoints: pts,
      };
    }

    // Custom date range (up to 6 clean buckets, or daily bars when <= 7 days)
    const safeStart =
      catCustomStart && catCustomEnd && catCustomStart <= catCustomEnd
        ? catCustomStart
        : catCustomEnd || todayISO;
    const safeEnd =
      catCustomStart && catCustomEnd && catCustomStart <= catCustomEnd
        ? catCustomEnd
        : catCustomStart || todayISO;
    const startDt = parseLocalDate(safeStart) || now;
    const endDt = parseLocalDate(safeEnd) || now;
    const diffDays = Math.max(
      0,
      Math.round((endDt.getTime() - startDt.getTime()) / (1000 * 60 * 60 * 24))
    );

    const pts: CategoryTrendPoint[] = [];
    if (diffDays === 0) {
      const lbl = formatShortDayMonth(safeEnd, lang);
      pts.push(aggregateBucket(safeStart, safeEnd, lbl, formatDisplayDate(safeEnd, lang)));
    } else {
      const totalDays = diffDays + 1;
      const steps = Math.min(totalDays <= 7 ? totalDays : 6, totalDays);
      for (let i = 0; i < steps; i++) {
        const startDayOff = Math.floor((i * totalDays) / steps);
        const endDayOff = Math.floor(((i + 1) * totalDays) / steps) - 1;
        const dStart = new Date(
          startDt.getFullYear(),
          startDt.getMonth(),
          startDt.getDate() + startDayOff
        );
        const dEnd = new Date(
          startDt.getFullYear(),
          startDt.getMonth(),
          startDt.getDate() + endDayOff
        );
        const startISO = i === 0 ? safeStart : toISODate(dStart);
        const endISO = i === steps - 1 ? safeEnd : toISODate(dEnd);
        const isSingleDay = startISO === endISO;
        const label =
          diffDays > 180
            ? formatShortMonthYear(endISO, lang)
            : formatShortDayMonth(endISO, lang);
        const rangeLabel = isSingleDay
          ? formatDisplayDate(endISO, lang)
          : `${formatShortDayMonth(startISO, lang)} – ${formatShortDayMonth(endISO, lang)}`;
        pts.push(aggregateBucket(startISO, endISO, label, rangeLabel));
      }
    }

    return {
      catRangeLabel: `${formatShortDayMonth(safeStart, lang)} – ${formatShortDayMonth(safeEnd, lang)}`,
      catTrendPoints: pts,
    };
  }, [
    catTrendFilter,
    catOffset,
    catCustomStart,
    catCustomEnd,
    todayISO,
    matchingCategoryTransactions,
    lang,
  ]);

  const catSummaryStats = useMemo(() => {
    const total = catTrendPoints.reduce((acc, pt) => acc + pt.value, 0);
    const totalEntries = catTrendPoints.reduce((acc, pt) => acc + pt.count, 0);
    const activeNonZeroCount =
      catTrendFilter === 'daily'
        ? Math.max(1, catTrendPoints.filter((pt) => pt.value > 0).length)
        : Math.max(1, catTrendPoints.length);
    const avg = catTrendPoints.length > 0 ? total / activeNonZeroCount : 0;
    let peakPoint: CategoryTrendPoint | null = null;
    let peakIndex = -1;
    catTrendPoints.forEach((pt, idx) => {
      if (!peakPoint || pt.value > peakPoint.value) {
        peakPoint = pt;
        peakIndex = idx;
      }
    });
    return {
      total: Number(total.toPrecision(12)),
      avg: Number(avg.toPrecision(12)),
      totalEntries,
      peakPoint: peakPoint as CategoryTrendPoint | null,
      peakIndex: peakPoint && (peakPoint as CategoryTrendPoint).value > 0 ? peakIndex : -1,
    };
  }, [catTrendPoints, catTrendFilter]);

  // Bar geometry for Chart 2 (adapts seamlessly from 6 wide bars to 31 crisp daily bars)
  const catBarGeometry = useMemo(() => {
    const width = 360;
    const height = 148;
    const padLeft = 36;
    const padRight = 10;
    const padTop = 16;
    const padBottom = 10;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const baseY = padTop + plotH;

    const values = catTrendPoints.map((p) => p.value);
    const maxVal = values.length > 0 ? Math.max(...values, 0) : 0;
    const count = Math.max(1, catTrendPoints.length);
    const slotW = plotW / count;
    const isDense = count > 10;
    const barW = isDense
      ? Math.max(4, Math.min(8, slotW * 0.66))
      : Math.min(28, Math.max(12, slotW * 0.54));

    const bars = catTrendPoints.map((pt, idx) => {
      const slotX = padLeft + idx * slotW;
      const cx = slotX + slotW / 2;
      const barH =
        maxVal <= 0 || pt.value <= 0
          ? 2
          : Math.max(4, (pt.value / maxVal) * plotH);
      const y = baseY - barH;
      return {
        ...pt,
        slotX,
        slotW,
        cx,
        x: cx - barW / 2,
        y,
        width: barW,
        height: barH,
      };
    });

    const ticks: Array<{ y: number; label: string; isZero: boolean }> =
      maxVal <= 0
        ? [{ y: baseY, label: '0', isZero: true }]
        : [
            { y: padTop, label: formatCompactAxisTick(maxVal), isZero: false },
            { y: padTop + plotH / 2, label: formatCompactAxisTick(maxVal / 2), isZero: false },
            { y: baseY, label: '0', isZero: true },
          ];

    return { width, height, padLeft, padRight, padTop, padBottom, baseY, bars, ticks, isDense };
  }, [catTrendPoints]);

  // Default selected bar: peak bar if daily has activity, else latest bar
  const defaultCatIdx = useMemo(() => {
    if (catBarGeometry.bars.length === 0) return -1;
    if (catTrendFilter === 'daily' && catSummaryStats.peakIndex >= 0) {
      return catSummaryStats.peakIndex;
    }
    return catBarGeometry.bars.length - 1;
  }, [catBarGeometry.bars.length, catTrendFilter, catSummaryStats.peakIndex]);

  const activeCatIdx =
    selectedCatIdx !== null && selectedCatIdx < catBarGeometry.bars.length
      ? selectedCatIdx
      : defaultCatIdx;
  const activeCatPoint = activeCatIdx >= 0 ? catBarGeometry.bars[activeCatIdx] || null : null;
  const catTheme = CATEGORY_TREND_THEME[catTrendType];

  const catFilterOptions: Array<{ id: CategoryBarFilter; label: string }> = [
    { id: 'daily', label: t.modals.chartDaily1M },
    { id: 'monthly', label: t.modals.chartMonthly6M },
    { id: 'yearly', label: t.modals.chartYearly6Y },
    { id: 'custom', label: t.common.custom },
  ];
  const activeCatFilterLabel =
    catFilterOptions.find((o) => o.id === catTrendFilter)?.label || t.modals.chartMonthly6M;

  // Decide which X-axis labels to show when dense (daily 1M: 1, 5, 10, 15, 20, 25, last)
  const dailyTickIndices = useMemo(() => {
    const n = catBarGeometry.bars.length;
    if (n <= 10) return null;
    const set = new Set<number>([0, n - 1]);
    for (let day = 5; day < n; day += 5) {
      if (n - day >= 3) set.add(day - 1);
    }
    return set;
  }, [catBarGeometry.bars.length]);

  const handleOpenCategoryDrilldown = () => {
    if (!onSelectDrilldown) return;
    if (catTrendType === 'expense') {
      if (effectiveCatCategory === '__all__') {
        onSelectDrilldown('expense', null);
      } else {
        onSelectDrilldown('expense_category', effectiveCatCategory);
      }
      return;
    }
    if (effectiveCatCategory === '__all__') {
      onSelectDrilldown('income', null);
    } else {
      onSelectDrilldown('income_category', effectiveCatCategory);
    }
  };

  return (
    <div className="no-scrollbar min-h-0 flex-1 space-y-3.5 overflow-y-auto pr-0.5 pb-1">
      {/* ==================== 1. NET WORTH HISTORY BAR CHART ==================== */}
      <section className="rounded-[20px] border border-emerald-900/10 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {/* Header + Single Compact Dropdown Filter */}
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h4 className="truncate text-sm font-extrabold text-[#102A43] dark:text-slate-100">
            {t.modals.netWorthHistoryTitle}
          </h4>

          <div ref={historyMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setHistoryMenuOpen((prev) => !prev);
                setCatMenuOpen(false);
              }}
              aria-haspopup="listbox"
              aria-expanded={historyMenuOpen}
              className="inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-xl border border-emerald-200 bg-[#F4FAF6] px-2.5 py-1 text-[11px] font-bold text-[#14532d] transition-colors hover:bg-emerald-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
            >
              <span className="whitespace-nowrap">{activeHistoryFilterLabel}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                  historyMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {historyMenuOpen && (
              <div
                role="listbox"
                aria-label={t.modals.selectTimePeriod}
                className="absolute right-0 top-full z-30 mt-1.5 min-w-[152px] rounded-xl border border-slate-200/90 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
              >
                {historyFilterOptions.map((opt) => {
                  const isActive = historyFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => {
                        setHistoryFilter(opt.id);
                        setHistoryOffset(0);
                        setSelectedHistoryIdx(null);
                        setHistoryMenuOpen(false);
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                        isActive
                          ? 'bg-[#F4FAF6] font-bold text-[#15803d] dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'text-slate-600 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isActive && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 5-Group Switcher: Net Worth | Wallets | Savings | Lent | Liabilities */}
        <div
          role="tablist"
          aria-label={t.modals.netWorthHistoryTitle}
          className="no-scrollbar mb-2.5 flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200/80 bg-[#F7FAF8] p-1 dark:border-slate-800 dark:bg-slate-950/70"
        >
          {historyGroupTabs.map((tab) => {
            const isActive = historyGroup === tab.id;
            const tabTheme = HISTORY_GROUP_THEME[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setHistoryGroup(tab.id);
                  setHistoryTargetId('__all__');
                  setSelectedHistoryIdx(null);
                }}
                className={`min-h-[32px] min-w-fit flex-1 cursor-pointer whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold transition-all ${
                  isActive
                    ? tabTheme.tabActiveClass
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Optional Individual Account / Liability Selector Strip */}
        {historyTargetOptions.length > 1 && (
          <div className="no-scrollbar mb-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {historyTargetOptions.map((opt) => {
              const isSelected = historyTargetId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setHistoryTargetId(opt.id);
                    setSelectedHistoryIdx(null);
                  }}
                  className={`min-h-[28px] shrink-0 cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                    isSelected
                      ? historyTheme.chipActiveClass
                      : 'border-slate-200/85 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Custom Date Range Pickers */}
        {historyFilter === 'custom' && (
          <div className="mb-2.5 grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>{t.modals.startDateLabel}</span>
              <input
                type="date"
                value={customStart}
                max={customEnd || todayISO}
                onChange={(e) => {
                  setCustomStart(e.target.value);
                  setSelectedHistoryIdx(null);
                }}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-[#F7FAF8] px-2 py-1.5 text-xs font-medium text-[#102A43] focus:border-[#16845B] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>{t.modals.endDateLabel}</span>
              <input
                type="date"
                value={customEnd}
                min={customStart || undefined}
                max={todayISO}
                onChange={(e) => {
                  setCustomEnd(e.target.value);
                  setSelectedHistoryIdx(null);
                }}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-[#F7FAF8] px-2 py-1.5 text-xs font-medium text-[#102A43] focus:border-[#16845B] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
          </div>
        )}

        {/* Swipeable Interactive SVG Bar Chart */}
        <div
          {...historySwipe.bind}
          className="select-none overflow-hidden rounded-xl border border-slate-200/75 bg-[#F8FAF9] p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
        >
          {/* Range Stepper Bar */}
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-dashed border-slate-200/80 pb-1.5 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-1">
              {historyFilter !== 'custom' && (
                <button
                  type="button"
                  onTouchStart={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => stepHistoryPeriod(-1)}
                  aria-label="Previous period"
                  className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
              )}
              <span className="truncate text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {historyRangeLabel}
              </span>
              {historyFilter !== 'custom' && (
                <button
                  type="button"
                  disabled={historyOffset >= 0}
                  onTouchStart={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => stepHistoryPeriod(1)}
                  aria-label="Next period"
                  className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white hover:text-slate-900 disabled:cursor-default disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {historyFilter !== 'custom' && (
              <span className="shrink-0 text-[10px] font-medium text-slate-400 dark:text-slate-500">
                {t.modals.chartSwipeHint}
              </span>
            )}
          </div>

          <div
            style={{ transform: `translateX(${historySwipe.swipeX}px)` }}
            className={!historySwipe.isSwiping ? 'transition-transform duration-200 ease-out' : ''}
          >
            {/* Selected Bar Inspector */}
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-slate-500 dark:text-slate-400">
                {activeHistoryPoint
                  ? `${activeHistoryTargetLabel} · ${formatDisplayDate(activeHistoryPoint.date, lang)}`
                  : t.modals.tapBarToInspect}
              </span>
              {activeHistoryPoint && (
                <div className="flex shrink-0 items-baseline gap-1.5">
                  <strong
                    className={`font-mono-num font-extrabold tabular-nums ${
                      activeHistoryPoint.value < 0
                        ? 'text-[#D94848] dark:text-rose-400'
                        : historyTheme.textClass
                    }`}
                  >
                    {formatMoney(activeHistoryPoint.value, currency)}
                  </strong>
                  {activeHistoryDelta !== null && activeHistoryDelta !== 0 && (
                    <span
                      className={`font-mono-num text-[10px] font-bold tabular-nums ${
                        activeHistoryDelta > 0
                          ? historyGroup === 'liabilities'
                            ? 'text-rose-500 dark:text-rose-400'
                            : 'text-[#15803d] dark:text-emerald-400'
                          : historyGroup === 'liabilities'
                          ? 'text-[#15803d] dark:text-emerald-400'
                          : 'text-rose-500 dark:text-rose-400'
                      }`}
                    >
                      {activeHistoryDelta > 0 ? '+' : '−'}
                      {formatMoney(Math.abs(activeHistoryDelta), currency)}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* SVG Bar Plot */}
            <svg
              viewBox={`0 0 ${historyBarGeometry.width} ${historyBarGeometry.height}`}
              role="img"
              aria-label={`${t.modals.netWorthHistoryTitle} — ${activeHistoryTargetLabel}`}
              className="block h-[144px] w-full overflow-visible"
            >
              {/* Horizontal Gridlines + Compact Y-Axis Labels */}
              {historyBarGeometry.ticks.map((tick, idx) => (
                <g key={`htick-${idx}`}>
                  <line
                    x1={historyBarGeometry.padLeft}
                    y1={tick.y}
                    x2={historyBarGeometry.width - historyBarGeometry.padRight}
                    y2={tick.y}
                    className={
                      tick.isZero
                        ? 'stroke-slate-300 dark:stroke-slate-700'
                        : 'stroke-slate-200/80 dark:stroke-slate-800'
                    }
                    strokeWidth={tick.isZero ? '1.1' : '0.9'}
                    strokeDasharray={tick.isZero ? undefined : '3 3'}
                  />
                  <text
                    x={historyBarGeometry.padLeft - 5}
                    y={tick.y + 3}
                    textAnchor="end"
                    className="fill-slate-400 text-[9px] font-semibold dark:fill-slate-500"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}

              {/* Bars */}
              {historyBarGeometry.bars.map((bar, idx) => {
                const isSelected = idx === activeHistoryIdx;
                const fillClass = bar.isNegative
                  ? isSelected
                    ? 'fill-[#E11D48] dark:fill-rose-400'
                    : 'fill-[#E11D48]/65 dark:fill-rose-400/55'
                  : isSelected
                  ? historyTheme.barFillClass
                  : historyTheme.barSoftFillClass;

                return (
                  <g
                    key={`hbar-${bar.date}-${idx}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${bar.label}: ${formatMoney(bar.value, currency)}`}
                    onClick={() => {
                      if (!historySwipe.didSwipeRef.current) setSelectedHistoryIdx(idx);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedHistoryIdx(idx);
                      }
                    }}
                    className="cursor-pointer outline-none"
                  >
                    {/* Subtle column highlight for active bar */}
                    {isSelected && (
                      <rect
                        x={bar.slotX + 2}
                        y={historyBarGeometry.padTop - 4}
                        width={Math.max(0, bar.slotW - 4)}
                        height={
                          historyBarGeometry.height -
                          historyBarGeometry.padTop -
                          historyBarGeometry.padBottom +
                          8
                        }
                        rx="6"
                        className={historyTheme.highlightColClass}
                      />
                    )}

                    {/* Generous transparent hit area */}
                    <rect
                      x={bar.slotX}
                      y={0}
                      width={bar.slotW}
                      height={historyBarGeometry.height}
                      fill="transparent"
                    />

                    {/* Rounded Bar */}
                    <rect
                      x={bar.x}
                      y={bar.y}
                      width={bar.width}
                      height={bar.height}
                      rx={bar.width > 14 ? 5 : 3}
                      className={`${fillClass} transition-all duration-200`}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Aligned X-Axis Labels */}
            <div
              className="mt-1 grid items-center text-center text-[10px] font-medium text-slate-400 dark:text-slate-500"
              style={{
                paddingLeft: '10%',
                paddingRight: '2.5%',
                gridTemplateColumns: `repeat(${Math.max(1, historyBarGeometry.bars.length)}, minmax(0, 1fr))`,
              }}
            >
              {historyBarGeometry.bars.map((bar, idx) => (
                <button
                  key={`hlbl-${bar.date}-${idx}`}
                  type="button"
                  onClick={() => setSelectedHistoryIdx(idx)}
                  className={`cursor-pointer truncate px-0.5 transition-colors ${
                    idx === activeHistoryIdx
                      ? `font-bold ${
                          bar.isNegative
                            ? 'text-[#D94848] dark:text-rose-400'
                            : historyTheme.textClass
                        }`
                      : 'hover:text-slate-600 dark:hover:text-slate-300'
                  }`}
                >
                  {bar.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ==================== 2. CATEGORY INCOME & EXPENSE BAR CHART ==================== */}
      <section className="rounded-[20px] border border-emerald-900/10 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        {/* Header + Single Compact Dropdown Filter */}
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h4 className="truncate text-sm font-extrabold text-[#102A43] dark:text-slate-100">
            {t.modals.categoryTrendTitle}
          </h4>

          <div ref={catMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setCatMenuOpen((prev) => !prev);
                setHistoryMenuOpen(false);
              }}
              aria-haspopup="listbox"
              aria-expanded={catMenuOpen}
              className={`inline-flex min-h-[30px] cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] ${catTheme.filterBtnClass}`}
            >
              <span className="whitespace-nowrap">{activeCatFilterLabel}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                  catMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {catMenuOpen && (
              <div
                role="listbox"
                aria-label={t.modals.selectTimePeriod}
                className="absolute right-0 top-full z-30 mt-1.5 min-w-[152px] rounded-xl border border-slate-200/90 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
              >
                {catFilterOptions.map((opt) => {
                  const isActive = catTrendFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => {
                        setCatTrendFilter(opt.id);
                        setCatOffset(0);
                        setSelectedCatIdx(null);
                        setCatMenuOpen(false);
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition-colors ${
                        isActive
                          ? catTrendType === 'expense'
                            ? 'bg-rose-50 font-bold text-[#BE123C] dark:bg-rose-950/50 dark:text-rose-300'
                            : 'bg-[#F4FAF6] font-bold text-[#15803d] dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'text-slate-600 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isActive && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Expense | Income Segmented Switcher */}
        <div
          role="tablist"
          aria-label={t.modals.categoryTrendTitle}
          className="mb-2.5 grid grid-cols-2 gap-1 rounded-xl border border-slate-200/80 bg-[#F7FAF8] p-1 dark:border-slate-800 dark:bg-slate-950/70"
        >
          {(
            [
              { id: 'expense' as const, label: t.common.expense },
              { id: 'income' as const, label: t.common.income },
            ]
          ).map((tab) => {
            const isActive = catTrendType === tab.id;
            const tabTheme = CATEGORY_TREND_THEME[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setCatTrendType(tab.id);
                  setCatTrendCategory('__all__');
                  setCatTrendSubCategory('__all__');
                  setSelectedCatIdx(null);
                }}
                className={`min-h-[34px] cursor-pointer whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] ${
                  isActive
                    ? tabTheme.tabActiveClass
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Category Selector Strip */}
        {categoryOptions.length > 1 && (
          <div className="no-scrollbar mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {categoryOptions.map((opt) => {
              const isSelected = effectiveCatCategory === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setCatTrendCategory(opt.id);
                    setCatTrendSubCategory('__all__');
                    setSelectedCatIdx(null);
                  }}
                  className={`min-h-[30px] shrink-0 cursor-pointer whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] ${
                    isSelected
                      ? catTheme.chipActiveClass
                      : 'border-slate-200/85 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Sub-category Selector Strip */}
        {subCategoryOptions.length > 1 && (
          <div className="no-scrollbar mb-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {subCategoryOptions.map((sub) => {
              const isSelected = effectiveCatSubCategory === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => {
                    setCatTrendSubCategory(sub.id);
                    setSelectedCatIdx(null);
                  }}
                  className={`min-h-[28px] shrink-0 cursor-pointer whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] ${
                    isSelected
                      ? catTheme.chipActiveClass
                      : 'border-slate-200/75 bg-[#F8FAF9] text-slate-500 hover:border-slate-300 hover:text-slate-700 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400 dark:hover:border-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  {sub.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Custom Date Range Pickers */}
        {catTrendFilter === 'custom' && (
          <div className="mb-2.5 grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>{t.modals.startDateLabel}</span>
              <input
                type="date"
                value={catCustomStart}
                max={catCustomEnd || todayISO}
                onChange={(e) => {
                  setCatCustomStart(e.target.value);
                  setSelectedCatIdx(null);
                }}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-[#F7FAF8] px-2 py-1.5 text-xs font-medium text-[#102A43] focus:border-[#16845B] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <span>{t.modals.endDateLabel}</span>
              <input
                type="date"
                value={catCustomEnd}
                min={catCustomStart || undefined}
                max={todayISO}
                onChange={(e) => {
                  setCatCustomEnd(e.target.value);
                  setSelectedCatIdx(null);
                }}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-[#F7FAF8] px-2 py-1.5 text-xs font-medium text-[#102A43] focus:border-[#16845B] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
          </div>
        )}

        {/* Period Summary Strip */}
        <div className="mb-2.5 grid grid-cols-3 divide-x divide-slate-200/80 border-y border-slate-200/75 py-2 dark:divide-slate-800 dark:border-slate-800">
          <div className="pr-2">
            <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {t.modals.chartPeriodTotal}
            </div>
            <div
              className={`font-mono-num mt-0.5 truncate text-xs font-bold tabular-nums ${catTheme.textClass}`}
            >
              {formatMoney(catSummaryStats.total, currency)}
            </div>
          </div>
          <div className="px-2">
            <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {t.modals.chartPeriodAvg}
            </div>
            <div className="font-mono-num mt-0.5 truncate text-xs font-bold tabular-nums text-[#102A43] dark:text-slate-100">
              {formatMoney(catSummaryStats.avg, currency)}
            </div>
          </div>
          <div className="pl-2">
            <div className="truncate text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {t.modals.chartPeriodPeak}
              {catSummaryStats.peakPoint && catSummaryStats.peakPoint.value > 0
                ? ` · ${catSummaryStats.peakPoint.label}`
                : ''}
            </div>
            <div className="font-mono-num mt-0.5 truncate text-xs font-bold tabular-nums text-[#102A43] dark:text-slate-100">
              {formatMoney(catSummaryStats.peakPoint?.value || 0, currency)}
            </div>
          </div>
        </div>

        {/* Swipeable Interactive SVG Bar Chart */}
        <div
          {...catSwipe.bind}
          className="select-none overflow-hidden rounded-xl border border-slate-200/75 bg-[#F8FAF9] p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
        >
          {/* Range Stepper Bar */}
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-dashed border-slate-200/80 pb-1.5 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-1">
              {catTrendFilter !== 'custom' && (
                <button
                  type="button"
                  onTouchStart={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => stepCatPeriod(-1)}
                  aria-label="Previous period"
                  className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
              )}
              <span className="truncate text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {catRangeLabel}
              </span>
              {catTrendFilter !== 'custom' && (
                <button
                  type="button"
                  disabled={catOffset >= 0}
                  onTouchStart={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => stepCatPeriod(1)}
                  aria-label="Next period"
                  className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white hover:text-slate-900 disabled:cursor-default disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {catTrendFilter !== 'custom' && (
              <span className="shrink-0 text-[10px] font-medium text-slate-400 dark:text-slate-500">
                {t.modals.chartSwipeHint}
              </span>
            )}
          </div>

          <div
            style={{ transform: `translateX(${catSwipe.swipeX}px)` }}
            className={!catSwipe.isSwiping ? 'transition-transform duration-200 ease-out' : ''}
          >
            {/* Selected Bar Inspector */}
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-slate-500 dark:text-slate-400">
                {activeCatPoint
                  ? `${activeCatTargetLabel} · ${activeCatPoint.rangeLabel}${
                      activeCatPoint.count > 0
                        ? ` · ${activeCatPoint.count} ${
                            activeCatPoint.count === 1
                              ? t.modals.chartEntryShort
                              : t.modals.chartEntriesShort
                          }`
                        : ''
                    }`
                  : t.modals.tapBarToInspect}
              </span>
              {activeCatPoint && (
                <strong
                  className={`font-mono-num shrink-0 font-extrabold tabular-nums ${catTheme.textClass}`}
                >
                  {formatMoney(activeCatPoint.value, currency)}
                </strong>
              )}
            </div>

            {/* SVG Bar Plot */}
            <svg
              viewBox={`0 0 ${catBarGeometry.width} ${catBarGeometry.height}`}
              role="img"
              aria-label={`${t.modals.categoryTrendTitle} — ${activeCatTargetLabel}`}
              className="block h-[144px] w-full overflow-visible"
            >
              {/* Horizontal Gridlines + Compact Y-Axis Labels */}
              {catBarGeometry.ticks.map((tick, idx) => (
                <g key={`ctick-${idx}`}>
                  <line
                    x1={catBarGeometry.padLeft}
                    y1={tick.y}
                    x2={catBarGeometry.width - catBarGeometry.padRight}
                    y2={tick.y}
                    className={
                      tick.isZero
                        ? 'stroke-slate-300 dark:stroke-slate-700'
                        : 'stroke-slate-200/80 dark:stroke-slate-800'
                    }
                    strokeWidth={tick.isZero ? '1.1' : '0.9'}
                    strokeDasharray={tick.isZero ? undefined : '3 3'}
                  />
                  <text
                    x={catBarGeometry.padLeft - 5}
                    y={tick.y + 3}
                    textAnchor="end"
                    className="fill-slate-400 text-[9px] font-semibold dark:fill-slate-500"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}

              {/* Bars */}
              {catBarGeometry.bars.map((bar, idx) => {
                const isSelected = idx === activeCatIdx;
                const isPeak = idx === catSummaryStats.peakIndex && bar.value > 0;
                const isZero = bar.value <= 0;
                const fillClass = isZero
                  ? 'fill-slate-200/90 dark:fill-slate-800'
                  : isSelected || isPeak
                  ? catTheme.barFillClass
                  : catTheme.barSoftFillClass;

                return (
                  <g
                    key={`cbar-${bar.startISO}-${idx}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${bar.rangeLabel}: ${formatMoney(bar.value, currency)}`}
                    onClick={() => {
                      if (!catSwipe.didSwipeRef.current) setSelectedCatIdx(idx);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedCatIdx(idx);
                      }
                    }}
                    className="cursor-pointer outline-none"
                  >
                    {/* Active Column Highlight */}
                    {isSelected && (
                      <rect
                        x={bar.slotX + (catBarGeometry.isDense ? 0.5 : 2)}
                        y={catBarGeometry.padTop - 4}
                        width={Math.max(2, bar.slotW - (catBarGeometry.isDense ? 1 : 4))}
                        height={
                          catBarGeometry.height -
                          catBarGeometry.padTop -
                          catBarGeometry.padBottom +
                          8
                        }
                        rx={catBarGeometry.isDense ? 3 : 6}
                        className={catTheme.highlightColClass}
                      />
                    )}

                    {/* Generous transparent hit area */}
                    <rect
                      x={bar.slotX}
                      y={0}
                      width={bar.slotW}
                      height={catBarGeometry.height}
                      fill="transparent"
                    />

                    {/* Rounded Bar */}
                    <rect
                      x={bar.x}
                      y={bar.y}
                      width={bar.width}
                      height={bar.height}
                      rx={catBarGeometry.isDense ? 2 : bar.width > 14 ? 5 : 3}
                      className={`${fillClass} transition-all duration-200`}
                    />

                    {/* Subtle Peak Indicator Dot */}
                    {isPeak && (
                      <circle
                        cx={bar.cx}
                        cy={Math.max(4, bar.y - 5)}
                        r={catBarGeometry.isDense ? 2.2 : 2.8}
                        className={catTheme.peakDotClass}
                      />
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Aligned X-Axis Labels */}
            {dailyTickIndices ? (
              <div
                className="relative mt-1 h-4 text-[9.5px] font-medium text-slate-400 dark:text-slate-500"
                style={{ paddingLeft: '10%', paddingRight: '2.5%' }}
              >
                <div className="relative h-full w-full">
                  {catBarGeometry.bars.map((bar, idx) => {
                    if (!dailyTickIndices.has(idx) && idx !== activeCatIdx) return null;
                    const leftPct =
                      ((idx + 0.5) / Math.max(1, catBarGeometry.bars.length)) * 100;
                    const isSelected = idx === activeCatIdx;
                    return (
                      <button
                        key={`clbl-d-${bar.startISO}-${idx}`}
                        type="button"
                        onClick={() => setSelectedCatIdx(idx)}
                        style={{ left: `${leftPct}%` }}
                        className={`absolute top-0 -translate-x-1/2 cursor-pointer whitespace-nowrap px-0.5 transition-colors ${
                          isSelected
                            ? `z-10 rounded bg-[#F8FAF9] font-bold dark:bg-slate-950 ${catTheme.textClass}`
                            : 'hover:text-slate-600 dark:hover:text-slate-300'
                        }`}
                      >
                        {bar.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div
                className="mt-1 grid items-center text-center text-[10px] font-medium text-slate-400 dark:text-slate-500"
                style={{
                  paddingLeft: '10%',
                  paddingRight: '2.5%',
                  gridTemplateColumns: `repeat(${Math.max(1, catBarGeometry.bars.length)}, minmax(0, 1fr))`,
                }}
              >
                {catBarGeometry.bars.map((bar, idx) => (
                  <button
                    key={`clbl-${bar.startISO}-${idx}`}
                    type="button"
                    onClick={() => setSelectedCatIdx(idx)}
                    className={`cursor-pointer truncate px-0.5 transition-colors ${
                      idx === activeCatIdx
                        ? `font-bold ${catTheme.textClass}`
                        : 'hover:text-slate-600 dark:hover:text-slate-300'
                    }`}
                  >
                    {bar.label}
                  </button>
                ))}
              </div>
            )}

            {catSummaryStats.totalEntries === 0 && (
              <p className="mt-2 text-center text-[11px] font-medium text-slate-400 dark:text-slate-500">
                {t.modals.chartNoCategoryActivity}
              </p>
            )}
          </div>
        </div>

        {/* Drilldown Link to View Raw Transactions */}
        {onSelectDrilldown && (
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              onClick={handleOpenCategoryDrilldown}
              className={`inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] dark:hover:bg-slate-800/80 ${catTheme.textClass}`}
            >
              <span>{t.modals.chartViewTransactions}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
