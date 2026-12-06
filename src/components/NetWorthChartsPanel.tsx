import React, { useId, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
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
  walletBalances: Record<string, number>;
  currency: CurrencySymbol;
  onSelectDrilldown?: (type: DrilldownType, key?: string | null) => void;
  onInspectDebt: (tx: Transaction) => void;
  onClose: () => void;
}

type HistoryFilter = 'monthly' | 'yearly' | 'all' | 'custom';
type HistoryGroup = 'netWorth' | 'wallets' | 'savings' | 'lent' | 'liabilities';
type DonutMode = 'category' | 'account';

interface HistoryPoint {
  date: string;
  label: string;
  value: number;
}

interface DonutSliceItem {
  id: string;
  label: string;
  amount: number;
  color: string;
  children?: Array<{
    key: string;
    label: string;
    value: number;
    onClick?: () => void;
  }>;
  onClick?: () => void;
}

const ACCOUNT_SLICE_COLORS = [
  '#147E52', // Deep Emerald
  '#0284C7', // Ocean Sky
  '#D97706', // Warm Amber
  '#7C3AED', // Violet
  '#0D9488', // Teal
  '#2563EB', // Cobalt
  '#64748B', // Slate (Others)
];

const HISTORY_GROUP_THEME: Record<
  HistoryGroup,
  {
    strokeHex: string;
    strokeDarkClass: string;
    dotFillClass: string;
    haloFillClass: string;
    textClass: string;
    tabActiveClass: string;
    chipActiveClass: string;
  }
> = {
  netWorth: {
    strokeHex: '#146C43',
    strokeDarkClass: 'dark:stroke-emerald-400',
    dotFillClass: 'fill-[#146C43] stroke-white dark:fill-emerald-400 dark:stroke-slate-900',
    haloFillClass: 'fill-[#146C43]/18 dark:fill-emerald-400/20',
    textClass: 'text-[#146C43] dark:text-emerald-400',
    tabActiveClass: 'bg-white font-bold text-[#146C43] shadow-xs dark:bg-slate-800 dark:text-emerald-400',
    chipActiveClass: 'border-emerald-300 bg-emerald-50 font-bold text-[#146C43] dark:border-emerald-500/50 dark:bg-emerald-950/45 dark:text-emerald-300',
  },
  wallets: {
    strokeHex: '#147E52',
    strokeDarkClass: 'dark:stroke-emerald-400',
    dotFillClass: 'fill-[#147E52] stroke-white dark:fill-emerald-400 dark:stroke-slate-900',
    haloFillClass: 'fill-[#147E52]/18 dark:fill-emerald-400/20',
    textClass: 'text-[#147E52] dark:text-emerald-400',
    tabActiveClass: 'bg-white font-bold text-[#147E52] shadow-xs dark:bg-slate-800 dark:text-emerald-400',
    chipActiveClass: 'border-emerald-300 bg-emerald-50 font-bold text-[#147E52] dark:border-emerald-500/50 dark:bg-emerald-950/45 dark:text-emerald-300',
  },
  savings: {
    strokeHex: '#0284C7',
    strokeDarkClass: 'dark:stroke-sky-400',
    dotFillClass: 'fill-[#0284C7] stroke-white dark:fill-sky-400 dark:stroke-slate-900',
    haloFillClass: 'fill-[#0284C7]/18 dark:fill-sky-400/20',
    textClass: 'text-[#0284C7] dark:text-sky-400',
    tabActiveClass: 'bg-white font-bold text-[#0284C7] shadow-xs dark:bg-slate-800 dark:text-sky-400',
    chipActiveClass: 'border-sky-300 bg-sky-50 font-bold text-[#0284C7] dark:border-sky-500/50 dark:bg-sky-950/45 dark:text-sky-300',
  },
  lent: {
    strokeHex: '#D97706',
    strokeDarkClass: 'dark:stroke-amber-400',
    dotFillClass: 'fill-[#D97706] stroke-white dark:fill-amber-400 dark:stroke-slate-900',
    haloFillClass: 'fill-[#D97706]/18 dark:fill-amber-400/20',
    textClass: 'text-[#D97706] dark:text-amber-400',
    tabActiveClass: 'bg-white font-bold text-[#D97706] shadow-xs dark:bg-slate-800 dark:text-amber-400',
    chipActiveClass: 'border-amber-300 bg-amber-50 font-bold text-[#B45309] dark:border-amber-500/50 dark:bg-amber-950/45 dark:text-amber-300',
  },
  liabilities: {
    strokeHex: '#D94848',
    strokeDarkClass: 'dark:stroke-rose-400',
    dotFillClass: 'fill-[#D94848] stroke-white dark:fill-rose-400 dark:stroke-slate-900',
    haloFillClass: 'fill-[#D94848]/18 dark:fill-rose-400/20',
    textClass: 'text-[#D94848] dark:text-rose-400',
    tabActiveClass: 'bg-white font-bold text-[#D94848] shadow-xs dark:bg-slate-800 dark:text-rose-400',
    chipActiveClass: 'border-rose-300 bg-rose-50 font-bold text-[#D94848] dark:border-rose-500/50 dark:bg-rose-950/45 dark:text-rose-300',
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

export const NetWorthChartsPanel: React.FC<NetWorthChartsPanelProps> = ({
  summary,
  transactions,
  wallets,
  savingsList,
  walletBalances,
  currency,
  onSelectDrilldown,
  onInspectDebt,
  onClose,
}) => {
  const { lang, t } = useTranslation();
  const chartGradId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const todayISO = getTodayISO();

  // Chart 1: History Trend state (Net Worth / Wallets / Savings / Lent / Liabilities)
  const [historyGroup, setHistoryGroup] = useState<HistoryGroup>('netWorth');
  const [historyTargetId, setHistoryTargetId] = useState<string>('__all__');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('monthly');
  const [customStart, setCustomStart] = useState<string>(() => getSixMonthsAgoISO(todayISO));
  const [customEnd, setCustomEnd] = useState<string>(todayISO);
  const [selectedHistoryIdx, setSelectedHistoryIdx] = useState<number | null>(null);

  // Chart 2: Asset Allocation Donut state
  const [donutMode, setDonutMode] = useState<DonutMode>('category');
  const [selectedSliceId, setSelectedSliceId] = useState<string | null>(null);

  // ==================== 1. HISTORY TREND CHART DATA ====================
  const earliestTxDate = useMemo(() => {
    let minDate = '';
    transactions.forEach((tx) => {
      const d = tx.rawDate || '';
      if (d && (!minDate || d < minDate)) {
        minDate = d;
      }
    });
    return minDate || todayISO;
  }, [transactions, todayISO]);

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
      const lendGroups = groupAllDebtsByPerson(
        transactions,
        'lend',
        t.dashboard.lentReceivable
      );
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
      const pts: HistoryPoint[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(currentYear, currentMonth - i, 1);
        const dateISO = i === 0 ? todayISO : getMonthEndISO(d.getFullYear(), d.getMonth());
        pts.push(makePoint(dateISO, formatShortMonth(dateISO, lang)));
      }
      return { historyRangeLabel: t.modals.lastSixMonths, historyPoints: pts };
    }

    if (historyFilter === 'yearly') {
      const earliestYear = Number(earliestTxDate.slice(0, 4)) || currentYear;
      const startYear = Math.max(currentYear - 5, Math.min(earliestYear, currentYear - 3));
      const pts: HistoryPoint[] = [];
      for (let y = startYear; y <= currentYear; y++) {
        const dateISO = y === currentYear ? todayISO : `${y}-12-31`;
        pts.push(makePoint(dateISO, String(y)));
      }
      return { historyRangeLabel: t.modals.yearlyTrend, historyPoints: pts };
    }

    if (historyFilter === 'all') {
      const startDt = parseLocalDate(earliestTxDate) || new Date(currentYear, currentMonth - 5, 1);
      const monthsDiff =
        (currentYear - startDt.getFullYear()) * 12 + (currentMonth - startDt.getMonth());

      if (monthsDiff <= 5) {
        const pts: HistoryPoint[] = [];
        for (let i = 5; i >= 0; i--) {
          const d = new Date(currentYear, currentMonth - i, 1);
          const dateISO = i === 0 ? todayISO : getMonthEndISO(d.getFullYear(), d.getMonth());
          pts.push(makePoint(dateISO, formatShortMonth(dateISO, lang)));
        }
        return { historyRangeLabel: t.common.allTime, historyPoints: pts };
      }

      const targetCount = Math.min(7, monthsDiff + 1);
      const pts: HistoryPoint[] = [];
      const seenDates = new Set<string>();
      for (let idx = 0; idx < targetCount; idx++) {
        const ratio = targetCount === 1 ? 1 : idx / (targetCount - 1);
        const offsetMonths = Math.round(ratio * monthsDiff);
        const d = new Date(startDt.getFullYear(), startDt.getMonth() + offsetMonths, 1);
        const isLast = idx === targetCount - 1;
        const dateISO = isLast ? todayISO : getMonthEndISO(d.getFullYear(), d.getMonth());
        if (seenDates.has(dateISO)) continue;
        seenDates.add(dateISO);
        const label =
          monthsDiff > 11
            ? formatShortMonthYear(dateISO, lang)
            : formatShortMonth(dateISO, lang);
        pts.push(makePoint(dateISO, label));
      }
      return { historyRangeLabel: t.common.allTime, historyPoints: pts };
    }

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
    historyGroup,
    historyTargetId,
    customStart,
    customEnd,
    todayISO,
    earliestTxDate,
    transactions,
    wallets,
    savingsList,
    walletBalances,
    summary,
    lang,
    t.modals.lastSixMonths,
    t.modals.yearlyTrend,
    t.common.allTime,
  ]);

  const historyGeometry = useMemo(() => {
    const width = 360;
    const height = 140;
    const padX = 16;
    const padY = 18;

    const values = historyPoints.map((p) => p.value);
    const minVal = values.length > 0 ? Math.min(...values) : 0;
    const maxVal = values.length > 0 ? Math.max(...values) : 0;
    const span = maxVal - minVal;

    const coords = historyPoints.map((pt, idx) => {
      const x =
        historyPoints.length <= 1
          ? width / 2
          : padX + (idx / (historyPoints.length - 1)) * (width - padX * 2);
      const y =
        span === 0
          ? height / 2
          : height - padY - ((pt.value - minVal) / span) * (height - padY * 2);
      return { ...pt, x, y };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');

    const areaPath =
      coords.length > 1
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height - padY} L ${coords[0].x.toFixed(1)} ${height - padY} Z`
        : '';

    const zeroY =
      span > 0 && minVal < 0 && maxVal > 0
        ? height - padY - ((0 - minVal) / span) * (height - padY * 2)
        : null;

    return { width, height, padX, padY, coords, linePath, areaPath, zeroY };
  }, [historyPoints]);

  const activeHistoryIdx =
    selectedHistoryIdx !== null && selectedHistoryIdx < historyGeometry.coords.length
      ? selectedHistoryIdx
      : historyGeometry.coords.length - 1;
  const activeHistoryPoint = historyGeometry.coords[activeHistoryIdx] || null;
  const historyTheme = HISTORY_GROUP_THEME[historyGroup];

  const historyGroupTabs: Array<{ id: HistoryGroup; label: string }> = [
    { id: 'netWorth', label: t.dashboard.netWorth },
    { id: 'wallets', label: t.modals.groupWallets },
    { id: 'savings', label: t.modals.groupSavings },
    { id: 'lent', label: t.modals.groupLent },
    { id: 'liabilities', label: t.modals.groupLiabilities },
  ];

  const historyFilterTabs: Array<{ id: HistoryFilter; label: string }> = [
    { id: 'monthly', label: t.common.monthlyByMonth },
    { id: 'yearly', label: t.common.yearlyByYear },
    { id: 'all', label: t.common.allTime },
    { id: 'custom', label: t.common.custom },
  ];

  // ==================== 2. ASSET ALLOCATION DONUT DATA ====================
  const donutSlices = useMemo<DonutSliceItem[]>(() => {
    if (donutMode === 'category') {
      const slices: DonutSliceItem[] = [];

      if (summary.availableCashBalance > 0) {
        slices.push({
          id: 'cat_wallets',
          label: t.modals.walletsAndCash,
          amount: summary.availableCashBalance,
          color: '#147E52',
          children: wallets
            .map((w) => ({
              key: `w-${w}`,
              label: w,
              value: walletBalances[w] || 0,
              onClick: onSelectDrilldown ? () => onSelectDrilldown('wallet', w) : undefined,
            }))
            .sort((a, b) => b.value - a.value),
        });
      }

      if (summary.totalSavings > 0) {
        slices.push({
          id: 'cat_savings',
          label: t.dashboard.savingsInvestments,
          amount: summary.totalSavings,
          color: '#0284C7',
          children: savingsList
            .map((s) => ({
              key: `s-${s}`,
              label: s,
              value: walletBalances[s] || 0,
              onClick: onSelectDrilldown ? () => onSelectDrilldown('wallet', s) : undefined,
            }))
            .sort((a, b) => b.value - a.value),
        });
      }

      if (summary.totalLend > 0) {
        slices.push({
          id: 'cat_lent',
          label: t.dashboard.lentReceivable,
          amount: summary.totalLend,
          color: '#D97706',
          children: summary.activeLendItems.map(({ tx, due, personName, entryCount }) => ({
            key: `l-${tx.id}`,
            label:
              entryCount && entryCount > 1
                ? `${personName || tx.title || t.dashboard.lentReceivable} (${entryCount})`
                : personName || tx.title || t.dashboard.lentReceivable,
            value: due,
            onClick: () => {
              onClose();
              onInspectDebt(tx);
            },
          })),
        });
      }

      return slices;
    }

    const rawItems: Array<{
      id: string;
      label: string;
      amount: number;
      onClick?: () => void;
    }> = [];

    wallets.forEach((w) => {
      const bal = walletBalances[w] || 0;
      if (bal > 0) {
        rawItems.push({
          id: `acc_w_${w}`,
          label: w,
          amount: bal,
          onClick: onSelectDrilldown ? () => onSelectDrilldown('wallet', w) : undefined,
        });
      }
    });

    savingsList.forEach((s) => {
      const bal = walletBalances[s] || 0;
      if (bal > 0) {
        rawItems.push({
          id: `acc_s_${s}`,
          label: s,
          amount: bal,
          onClick: onSelectDrilldown ? () => onSelectDrilldown('wallet', s) : undefined,
        });
      }
    });

    if (summary.totalLend > 0) {
      rawItems.push({
        id: 'acc_lent_total',
        label: t.dashboard.lentReceivable,
        amount: summary.totalLend,
        onClick: onSelectDrilldown ? () => onSelectDrilldown('lend', null) : undefined,
      });
    }

    rawItems.sort((a, b) => b.amount - a.amount);

    const MAX_NAMED = 6;
    if (rawItems.length <= MAX_NAMED) {
      return rawItems.map((item, idx) => ({
        ...item,
        color: ACCOUNT_SLICE_COLORS[idx % ACCOUNT_SLICE_COLORS.length],
      }));
    }

    const head = rawItems.slice(0, MAX_NAMED - 1);
    const tail = rawItems.slice(MAX_NAMED - 1);
    const othersSum = tail.reduce((acc, item) => acc + item.amount, 0);

    return [
      ...head.map((item, idx) => ({
        ...item,
        color: ACCOUNT_SLICE_COLORS[idx % ACCOUNT_SLICE_COLORS.length],
      })),
      {
        id: 'acc_others',
        label: t.modals.othersSliceLabel,
        amount: othersSum,
        color: ACCOUNT_SLICE_COLORS[ACCOUNT_SLICE_COLORS.length - 1],
        children: tail.map((it) => ({
          key: it.id,
          label: it.label,
          value: it.amount,
          onClick: it.onClick,
        })),
      },
    ];
  }, [
    donutMode,
    summary.availableCashBalance,
    summary.totalSavings,
    summary.totalLend,
    summary.activeLendItems,
    wallets,
    savingsList,
    walletBalances,
    onSelectDrilldown,
    onInspectDebt,
    onClose,
    t.modals.walletsAndCash,
    t.modals.othersSliceLabel,
    t.dashboard.savingsInvestments,
    t.dashboard.lentReceivable,
  ]);

  const totalDonutAmount = useMemo(
    () => donutSlices.reduce((sum, s) => sum + s.amount, 0),
    [donutSlices]
  );

  const activeDonutSlice = useMemo(
    () => donutSlices.find((s) => s.id === selectedSliceId) || null,
    [donutSlices, selectedSliceId]
  );

  const donutRadius = 64;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const donutSegments = useMemo(() => {
    if (totalDonutAmount <= 0) return [];
    const gapPx = donutSlices.length > 1 ? 3.5 : 0;
    let cumulativeFraction = 0;

    return donutSlices.map((slice) => {
      const fraction = slice.amount / totalDonutAmount;
      const arcLength = Math.max(0, fraction * donutCircumference - gapPx);
      const dashOffset = -cumulativeFraction * donutCircumference;
      cumulativeFraction += fraction;
      return {
        ...slice,
        pct: fraction * 100,
        dashArray: `${arcLength} ${donutCircumference - arcLength}`,
        dashOffset,
      };
    });
  }, [donutSlices, totalDonutAmount, donutCircumference]);

  return (
    <div className="no-scrollbar min-h-0 flex-1 space-y-3.5 overflow-y-auto pr-0.5 pb-1">
      {/* ==================== 1. HISTORY TREND CHART (NET WORTH / WALLETS / SAVINGS / LENT / LIABILITIES) ==================== */}
      <section className="rounded-[18px] border border-slate-200/90 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h4 className="truncate text-sm font-bold text-[#102A43] dark:text-slate-100">
            {t.modals.netWorthHistoryTitle}
          </h4>
          <span className="shrink-0 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {historyRangeLabel}
          </span>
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

        {/* 4-Option Time Period Filter Bar */}
        <div
          role="tablist"
          aria-label={t.modals.selectTimePeriod}
          className="mb-3 grid grid-cols-4 gap-1 rounded-xl border border-slate-200/80 bg-[#F7FAF8] p-1 dark:border-slate-800 dark:bg-slate-950/70"
        >
          {historyFilterTabs.map((tab) => {
            const isActive = historyFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setHistoryFilter(tab.id);
                  setSelectedHistoryIdx(null);
                }}
                className={`min-h-[32px] cursor-pointer whitespace-nowrap rounded-lg px-1.5 py-1 text-[11px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] ${
                  isActive
                    ? 'bg-white font-bold text-[#146C43] shadow-xs dark:bg-slate-800 dark:text-emerald-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <span className="block truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Custom Date Range Pickers */}
        {historyFilter === 'custom' && (
          <div className="mb-3 grid grid-cols-2 gap-2">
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

        {/* Interactive SVG Area + Line Chart */}
        <div className="rounded-xl border border-slate-200/75 bg-[#F8FAF9] p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-slate-500 dark:text-slate-400">
              {activeHistoryPoint
                ? `${activeHistoryTargetLabel} · ${formatDisplayDate(activeHistoryPoint.date, lang)}`
                : t.modals.tapPointToInspect}
            </span>
            {activeHistoryPoint && (
              <strong
                className={`font-mono-num shrink-0 font-bold tabular-nums ${
                  activeHistoryPoint.value < 0
                    ? 'text-[#D94848] dark:text-rose-400'
                    : historyTheme.textClass
                }`}
              >
                {formatMoney(activeHistoryPoint.value, currency)}
              </strong>
            )}
          </div>

          <svg
            viewBox={`0 0 ${historyGeometry.width} ${historyGeometry.height}`}
            role="img"
            aria-label={`${t.modals.netWorthHistoryTitle} — ${activeHistoryTargetLabel}`}
            className="block h-[136px] w-full overflow-visible"
          >
            <defs>
              <linearGradient
                id={`nw-area-${chartGradId}-${historyGroup}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={historyTheme.strokeHex} stopOpacity="0.24" />
                <stop offset="100%" stopColor={historyTheme.strokeHex} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            <line
              x1={historyGeometry.padX}
              y1={historyGeometry.height - historyGeometry.padY}
              x2={historyGeometry.width - historyGeometry.padX}
              y2={historyGeometry.height - historyGeometry.padY}
              className="stroke-slate-300/80 dark:stroke-slate-700/80"
              strokeWidth="1"
              strokeDasharray="3 3"
            />

            {historyGeometry.zeroY !== null && (
              <line
                x1={historyGeometry.padX}
                y1={historyGeometry.zeroY}
                x2={historyGeometry.width - historyGeometry.padX}
                y2={historyGeometry.zeroY}
                className="stroke-slate-400/50 dark:stroke-slate-600/60"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
            )}

            {historyGeometry.areaPath && (
              <path
                d={historyGeometry.areaPath}
                fill={`url(#nw-area-${chartGradId}-${historyGroup})`}
              />
            )}

            {historyGeometry.linePath && (
              <path
                d={historyGeometry.linePath}
                fill="none"
                stroke={historyTheme.strokeHex}
                className={historyTheme.strokeDarkClass}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {activeHistoryPoint && (
              <line
                x1={activeHistoryPoint.x}
                y1={activeHistoryPoint.y}
                x2={activeHistoryPoint.x}
                y2={historyGeometry.height - historyGeometry.padY}
                stroke={historyTheme.strokeHex}
                className={`opacity-25 ${historyTheme.strokeDarkClass}`}
                strokeWidth="1"
                strokeDasharray="2 2"
              />
            )}

            {historyGeometry.coords.map((pt, idx) => {
              const isSelected = idx === activeHistoryIdx;
              return (
                <g
                  key={`${pt.date}-${idx}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${pt.label}: ${formatMoney(pt.value, currency)}`}
                  onClick={() => setSelectedHistoryIdx(idx)}
                  onMouseEnter={() => setSelectedHistoryIdx(idx)}
                  onFocus={() => setSelectedHistoryIdx(idx)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedHistoryIdx(idx);
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  <circle cx={pt.x} cy={pt.y} r="15" fill="transparent" />
                  {isSelected && (
                    <circle cx={pt.x} cy={pt.y} r="8.5" className={historyTheme.haloFillClass} />
                  )}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? '5' : '3.8'}
                    className={historyTheme.dotFillClass}
                    strokeWidth="2"
                  />
                </g>
              );
            })}
          </svg>

          <div className="mt-1.5 flex items-center justify-between px-0.5 text-[10px] font-medium text-slate-400 dark:text-slate-500">
            {historyGeometry.coords.map((pt, idx) => (
              <button
                key={`hlbl-${pt.date}-${idx}`}
                type="button"
                onClick={() => setSelectedHistoryIdx(idx)}
                className={`cursor-pointer truncate px-0.5 transition-colors ${
                  idx === activeHistoryIdx
                    ? `font-bold ${historyTheme.textClass}`
                    : 'hover:text-slate-600 dark:hover:text-slate-300'
                }`}
              >
                {pt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== 2. ASSET ALLOCATION DONUT CHART ==================== */}
      <section className="rounded-[18px] border border-slate-200/90 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h4 className="truncate text-sm font-bold text-[#102A43] dark:text-slate-100">
            {t.modals.assetAllocationTitle}
          </h4>

          <div
            role="tablist"
            aria-label={t.modals.assetAllocationTitle}
            className="inline-flex shrink-0 items-center rounded-lg border border-slate-200/80 bg-[#F7FAF8] p-0.5 dark:border-slate-800 dark:bg-slate-950/70"
          >
            {(
              [
                { id: 'category' as const, label: t.modals.byCategoryToggle },
                { id: 'account' as const, label: t.modals.byAccountToggle },
              ]
            ).map((opt) => {
              const isActive = donutMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    setDonutMode(opt.id);
                    setSelectedSliceId(null);
                  }}
                  className={`min-h-[28px] cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all ${
                    isActive
                      ? 'bg-white font-bold text-[#146C43] shadow-xs dark:bg-slate-800 dark:text-emerald-400'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {totalDonutAmount <= 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-[#F8FAF9] px-4 py-8 text-center dark:border-slate-800 dark:bg-slate-950/50">
            <div className="h-24 w-24 rounded-full border-[14px] border-slate-200/80 dark:border-slate-800" />
            <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.modals.noPositiveAssetsYet}
            </p>
          </div>
        ) : (
          <>
            <div className="relative mx-auto flex h-[182px] w-[182px] items-center justify-center">
              <svg
                viewBox="0 0 180 180"
                role="img"
                aria-label={t.modals.assetAllocationTitle}
                className="h-full w-full -rotate-90 overflow-visible"
              >
                <circle
                  cx="90"
                  cy="90"
                  r={donutRadius}
                  fill="none"
                  strokeWidth="20"
                  className="stroke-slate-100 dark:stroke-slate-800/80"
                />

                {donutSegments.map((seg) => {
                  const isSelected = selectedSliceId === seg.id;
                  const hasOtherSelection = selectedSliceId !== null && !isSelected;

                  return (
                    <circle
                      key={seg.id}
                      cx="90"
                      cy="90"
                      r={donutRadius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={isSelected ? 24 : 20}
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                      strokeLinecap="butt"
                      role="button"
                      tabIndex={0}
                      aria-label={`${seg.label}: ${formatMoney(seg.amount, currency)} (${seg.pct.toFixed(1)}%)`}
                      onClick={() =>
                        setSelectedSliceId((prev) => (prev === seg.id ? null : seg.id))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedSliceId((prev) => (prev === seg.id ? null : seg.id));
                        }
                      }}
                      className={`cursor-pointer outline-none transition-all duration-300 ${
                        hasOtherSelection ? 'opacity-35' : 'opacity-100'
                      }`}
                    />
                  );
                })}
              </svg>

              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                {activeDonutSlice ? (
                  <>
                    <span className="max-w-[104px] truncate text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      {activeDonutSlice.label}
                    </span>
                    <span className="font-mono-num mt-0.5 max-w-[112px] truncate text-[15px] font-extrabold tracking-tight tabular-nums text-[#102A43] dark:text-slate-100">
                      {formatMoney(activeDonutSlice.amount, currency)}
                    </span>
                    <span
                      className="font-mono-num mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums text-white"
                      style={{ backgroundColor: activeDonutSlice.color }}
                    >
                      {((activeDonutSlice.amount / totalDonutAmount) * 100).toFixed(1)}%
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                      {t.modals.totalAssetsLabel}
                    </span>
                    <span className="font-mono-num mt-0.5 max-w-[112px] truncate text-[16px] font-extrabold tracking-tight tabular-nums text-[#102A43] dark:text-slate-100">
                      {formatMoney(totalDonutAmount, currency)}
                    </span>
                  </>
                )}
              </div>
            </div>

            <p className="mt-1 mb-2.5 text-center text-[11px] text-slate-400 dark:text-slate-500">
              {t.modals.tapSliceToInspect}
            </p>

            <div className="space-y-1.5">
              {donutSegments.map((seg) => {
                const isSelected = selectedSliceId === seg.id;
                return (
                  <div
                    key={`leg-${seg.id}`}
                    className={`overflow-hidden rounded-xl border transition-colors ${
                      isSelected
                        ? 'border-[#147E52]/45 bg-[#F2F8F5] dark:border-emerald-500/45 dark:bg-emerald-950/25'
                        : 'border-slate-200/75 bg-[#F8FAF9] hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/55 dark:hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedSliceId((prev) => (prev === seg.id ? null : seg.id))
                      }
                      className="flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: seg.color }}
                        />
                        <span className="truncate text-xs font-bold text-[#102A43] dark:text-slate-100">
                          {seg.label}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="font-mono-num text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                          {seg.pct.toFixed(1)}%
                        </span>
                        <span className="font-mono-num text-xs font-bold tabular-nums text-[#102A43] dark:text-slate-100">
                          {formatMoney(seg.amount, currency)}
                        </span>
                      </span>
                    </button>

                    {isSelected && seg.children && seg.children.length > 0 && (
                      <div className="border-t border-dashed border-slate-200/90 px-3 py-1.5 dark:border-slate-800">
                        {seg.children.map((ch) => (
                          <button
                            key={ch.key}
                            type="button"
                            onClick={ch.onClick}
                            disabled={!ch.onClick}
                            className="flex min-h-[34px] w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-white disabled:cursor-default dark:hover:bg-slate-800/70"
                          >
                            <span className="truncate text-slate-600 dark:text-slate-300">
                              {ch.label}
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <span className="font-mono-num font-semibold tabular-nums text-[#102A43] dark:text-slate-100">
                                {formatMoney(ch.value, currency)}
                              </span>
                              {ch.onClick && (
                                <ChevronRight className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                              )}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
