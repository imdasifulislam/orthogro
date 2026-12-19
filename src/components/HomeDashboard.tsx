import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  PieChart,
  PiggyBank,
  Plus,
  Search,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useTranslation, type Translations } from '../i18n';
import type {
  AppLanguage,
  BudgetGoal,
  CategoryStyle,
  CurrencySymbol,
  DrilldownPeriodContext,
  DrilldownType,
  FilterCardKey,
  GridKey,
  PeriodFilter,
  SavingGoal,
  Transaction,
} from '../types';
import { CategoryIconBadge, getCategoryStyle } from '../utils/categoryVisuals';
import {
  computeAllSavingGoalProgress,
  computeSavingGoalProgress,
  filterTransactionsByPeriod,
  formatDisplayDate,
  formatMoney,
  formatShortRangeLabel,
  getFilterName,
  getPeriodLabel,
  getShiftedCustomRange,
  getTodayISO,
  parseLocalDate,
} from '../utils/format';
import { groupActiveDebtsByPerson } from '../utils/debtGrouping';
import { CategoryPieChart } from './CategoryPieChart';
import { SwipeableTransaction } from './SwipeableTransaction';
import {
  NetWorthSeasonOverlay,
  type NetWorthPrivacyMode,
  getBanglaSeason,
} from './NetWorthSeasonOverlay';

const EXPENSE_CHART_COLORS = [
  '#D94848',
  '#EA580C',
  '#D97706',
  '#9333EA',
  '#0284C7',
  '#0D9488',
  '#64748B',
];

const INCOME_CHART_COLORS = [
  '#16845B',
  '#059669',
  '#0284C7',
  '#0D9488',
  '#4F46E5',
  '#D97706',
  '#64748B',
];

let hasAutoCollapsedLaunchNudge = false;
const LAUNCH_NUDGE_DURATION_MS = 8000;
let greetingCardExpiresAt: number | null = null;
const GREETING_CARD_VISIBLE_MS = 60_000;
const GREETING_CARD_EXIT_MS = 380;

const ScrollRevealSection: React.FC<{
  index: number;
  children: React.ReactNode;
}> = ({ index, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const [visible, setVisible] = useState(
    () =>
      reducedMotion ||
      typeof window === 'undefined' ||
      !('IntersectionObserver' in window)
  );
  const [settled, setSettled] = useState(visible);

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      setSettled(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          requestAnimationFrame(() => setVisible(true));
          observer.disconnect();
        }
      },
      { threshold: 0.06, rootMargin: '0px 0px -16px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || settled) return;
    const delayMs = Math.min(index, 3) * 55;
    const timer = window.setTimeout(() => setSettled(true), 460 + delayMs);
    return () => window.clearTimeout(timer);
  }, [visible, settled, index]);

  const delayMs = Math.min(index, 3) * 55;

  return (
    <div
      ref={ref}
      style={
        settled
          ? undefined
          : {
              opacity: visible ? 1 : 0,
              transform: visible ? 'translateY(0px)' : 'translateY(14px)',
              transition: `opacity 420ms cubic-bezier(0.16, 1, 0.3, 1) ${delayMs}ms, transform 420ms cubic-bezier(0.16, 1, 0.3, 1) ${delayMs}ms`,
            }
      }
    >
      {children}
    </div>
  );
};

const AnimatedMoneyValue: React.FC<{
  value: number;
  currency: CurrencySymbol;
  durationMs?: number;
  variant?: 'default' | 'netWorth';
}> = ({ value, currency, durationMs = 740, variant = 'default' }) => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const [inView, setInView] = useState(
    () =>
      reducedMotion ||
      typeof window === 'undefined' ||
      !('IntersectionObserver' in window)
  );
  const [displayValue, setDisplayValue] = useState(() => (reducedMotion ? value : 0));
  const currentValRef = useRef(reducedMotion ? value : 0);

  useEffect(() => {
    if (inView) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [inView]);

  useEffect(() => {
    if (!inView) return;
    if (reducedMotion || typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') {
      currentValRef.current = value;
      setDisplayValue(value);
      return;
    }

    const startValue = currentValRef.current;
    if (Math.abs(value - startValue) < 0.005) {
      currentValRef.current = value;
      setDisplayValue(value);
      return;
    }

    const hasDecimals = Math.abs(value - Math.round(value)) > 0.001;
    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 4);
      const nextRaw = startValue + (value - startValue) * eased;
      const nextVal =
        progress >= 1
          ? value
          : hasDecimals
          ? Math.round(nextRaw * 100) / 100
          : Math.round(nextRaw);

      currentValRef.current = nextVal;
      setDisplayValue(nextVal);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, inView, reducedMotion, durationMs]);

  if (variant === 'netWorth') {
    const targetHasDecimals = Math.abs(value - Math.round(value)) > 0.001;
    const formatOpts: Intl.NumberFormatOptions = targetHasDecimals
      ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
      : { maximumFractionDigits: 0 };
    const isNegative = displayValue < 0 || (displayValue === 0 && value < 0);
    const absFormatted = Math.abs(displayValue).toLocaleString(undefined, formatOpts);
    const finalFormatted = Math.abs(value).toLocaleString(undefined, formatOpts);
    return (
      <span ref={ref} className="inline-grid items-baseline tabular-nums">
        <span
          aria-hidden="true"
          className="invisible col-start-1 row-start-1 inline-flex items-baseline whitespace-nowrap"
        >
          {value < 0 && <span className="mr-0.5">-</span>}
          <span className="mr-1 text-[17px] font-semibold sm:text-[20px]">{currency}</span>
          <span>{finalFormatted}</span>
        </span>
        <span className="col-start-1 row-start-1 inline-flex items-baseline whitespace-nowrap">
          {isNegative && <span className="mr-0.5 text-[#ff6b6b]">-</span>}
          <span className="mr-1 text-[17px] font-semibold text-white/95 sm:text-[20px]">
            {currency}
          </span>
          <span>{absFormatted}</span>
        </span>
      </span>
    );
  }

  return (
    <span ref={ref} className="tabular-nums">
      {formatMoney(displayValue, currency)}
    </span>
  );
};

function computeCategoryReport(
  transactions: Transaction[],
  filterMode: PeriodFilter,
  monthOffset: number,
  yearOffset: number,
  customOffset: number,
  customFrom: string,
  customTo: string,
  lang: AppLanguage
) {
  const now = new Date();
  const locale = lang === 'bn' ? 'bn-BD' : 'en-US';
  const expenseByCategory: Record<string, number> = {};
  const incomeByCategory: Record<string, number> = {};
  let totalExpense = 0;
  let totalIncome = 0;

  let periodTitle = '';
  let filterButtonLabel = '';

  let filteredTxs: Transaction[] = [];

  if (filterMode === 'monthly') {
    const targetDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
    const targetMonth = targetDate.getMonth();
    const targetYear = targetDate.getFullYear();

    filteredTxs = transactions.filter((tx) => {
      if (!tx.rawDate) return false;
      const d = parseLocalDate(tx.rawDate);
      return d.getMonth() === targetMonth && d.getFullYear() === targetYear;
    });

    periodTitle = targetDate.toLocaleDateString(locale, {
      month: 'long',
      year: 'numeric',
    });
    filterButtonLabel = periodTitle;
  } else if (filterMode === 'yearly') {
    const targetYear = now.getFullYear() + yearOffset;

    filteredTxs = transactions.filter((tx) => {
      if (!tx.rawDate) return false;
      return parseLocalDate(tx.rawDate).getFullYear() === targetYear;
    });

    const yearDisplay = new Date(targetYear, 0, 1).toLocaleDateString(locale, {
      year: 'numeric',
    });
    periodTitle =
      lang === 'bn' ? `জানুয়ারি – ডিসেম্বর ${yearDisplay}` : `Jan – Dec ${yearDisplay}`;
    filterButtonLabel = yearDisplay;
  } else if (filterMode === 'custom' && customFrom && customTo) {
    const { from, to } = getShiftedCustomRange(customFrom, customTo, customOffset);

    filteredTxs = transactions.filter(
      (tx) => !tx.rawDate || (tx.rawDate >= from && tx.rawDate <= to)
    );

    periodTitle =
      from === to
        ? formatDisplayDate(from, lang)
        : `${formatDisplayDate(from, lang)} – ${formatDisplayDate(to, lang)}`;
    filterButtonLabel = formatShortRangeLabel(from, to, lang);
  } else {
    filteredTxs = filterTransactionsByPeriod(transactions, filterMode, customFrom, customTo);
    filterButtonLabel = getFilterName(filterMode, lang);
    periodTitle = getPeriodLabel(filterMode, customFrom, customTo, lang);
    if (filterMode === 'previous_month') {
      periodTitle = new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString(
        locale,
        {
          month: 'long',
          year: 'numeric',
        }
      );
      filterButtonLabel = periodTitle;
    }
  }

  filteredTxs.forEach((tx) => {
    if (tx.type === 'expense') {
      const cat = tx.category || 'Others';
      expenseByCategory[cat] = (expenseByCategory[cat] || 0) + tx.amount;
      totalExpense += tx.amount;
    } else if (tx.type === 'income') {
      const cat = tx.category || 'Others';
      incomeByCategory[cat] = (incomeByCategory[cat] || 0) + tx.amount;
      totalIncome += tx.amount;
    }
  });

  const sortedExpenses = Object.entries(expenseByCategory).sort((a, b) => b[1] - a[1]);
  const sortedIncomes = Object.entries(incomeByCategory).sort((a, b) => b[1] - a[1]);

  return {
    periodTitle,
    filterButtonLabel,
    sortedExpenses,
    sortedIncomes,
    totalExpense,
    totalIncome,
  };
}

function getMonthBadgeLabel(
  monthOffset: number,
  monthTitle: string,
  t: Translations
): string {
  if (monthOffset === 0) return t.common.thisMonth;
  if (monthOffset === -1) return t.common.previousMonth;
  if (monthOffset === 1) return t.common.nextMonth;
  return monthTitle;
}

interface SwipeableAccountStripProps {
  title: string;
  icon: React.ReactNode;
  children: (wasDragging: () => boolean) => React.ReactNode;
}

const SwipeableAccountStrip: React.FC<SwipeableAccountStripProps> = ({
  title,
  icon,
  children,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef({
    active: false,
    startX: 0,
    startScrollLeft: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    moved: false,
  });
  const wasDraggingRef = useRef(false);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || e.button !== 0) return;
    const now = performance.now();
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      lastX: e.clientX,
      lastTime: now,
      velocityX: 0,
      moved: false,
    };
    wasDraggingRef.current = false;
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el || !dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 5) {
      dragRef.current.moved = true;
      wasDraggingRef.current = true;
    }
    if (dragRef.current.moved) {
      const now = performance.now();
      const dt = Math.max(1, now - dragRef.current.lastTime);
      const instantVelocity = (e.clientX - dragRef.current.lastX) / dt;
      dragRef.current.velocityX = dragRef.current.velocityX * 0.6 + instantVelocity * 0.4;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastTime = now;
      el.scrollLeft = dragRef.current.startScrollLeft - dx;
    }
  };

  const handleMouseEnd = () => {
    if (!dragRef.current.active) return;
    const el = scrollRef.current;
    const { moved, velocityX } = dragRef.current;
    dragRef.current.active = false;
    dragRef.current.moved = false;
    setIsDragging(false);

    if (moved && el) {
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      const projected = Math.min(maxScroll, Math.max(0, el.scrollLeft - velocityX * 150));
      const firstCard = el.firstElementChild as HTMLElement | null;
      const gapStr = window.getComputedStyle(el).columnGap || window.getComputedStyle(el).gap;
      const gapPx = Number.parseFloat(gapStr) || 8;
      const step = firstCard ? firstCard.offsetWidth + gapPx : 120;
      const snappedTarget =
        step > 0
          ? Math.min(maxScroll, Math.max(0, Math.round(projected / step) * step))
          : projected;

      el.scrollTo({ left: snappedTarget, behavior: 'smooth' });
      window.setTimeout(() => {
        wasDraggingRef.current = false;
      }, 0);
    }
  };

  return (
    <div className="w-full min-w-0">
      <div className="mb-2.5 flex items-center gap-2 text-sm font-bold text-[#102A43] dark:text-slate-100">
        {icon}
        <span className="truncate">{title}</span>
      </div>

      <div
        ref={scrollRef}
        onDragStart={(e) => e.preventDefault()}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseEnd}
        onMouseLeave={handleMouseEnd}
        className={`no-scrollbar flex w-full min-w-0 overscroll-x-contain cursor-grab select-none gap-2 overflow-x-auto pb-1 active:cursor-grabbing sm:gap-3 ${
          isDragging ? 'scroll-auto snap-none' : 'scroll-smooth snap-x snap-mandatory'
        }`}
      >
        {children(() => wasDraggingRef.current)}
      </div>
    </div>
  );
};

interface SurplusProgressRingProps {
  leftAmount: number;
  totalIncome: number;
  totalExpense: number;
  currency: CurrencySymbol;
  leftLabel: string;
  overLabel: string;
  animKey: string;
}

const SurplusProgressRing: React.FC<SurplusProgressRingProps> = ({
  leftAmount,
  totalIncome,
  totalExpense,
  currency,
  leftLabel,
  overLabel,
  animKey,
}) => {
  const arcRef = useRef<SVGCircleElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const circumference = 251.2;
  const isOver = leftAmount < 0;
  const isIncomeGreater = !isOver && totalIncome > totalExpense;
  const ratio = isOver
    ? 1
    : totalIncome > 0
      ? Math.max(0, Math.min(1, leftAmount / totalIncome))
      : 0;
  const targetOffset = circumference * (1 - ratio);
  const strokeColor = isOver ? '#e11d48' : '#15803d';
  const displayAmount = isOver ? Math.abs(leftAmount) : leftAmount;
  const formattedAmount = formatMoney(displayAmount, currency);
  const amountSizeClass =
    formattedAmount.length > 10
      ? 'text-[9px]'
      : formattedAmount.length > 8
        ? 'text-[10px]'
        : formattedAmount.length > 6
          ? 'text-[11px]'
          : 'text-[12px]';

  const outerGlowClass = isOver
    ? 'soft-ring-outer-red bg-rose-50/80 dark:bg-slate-800/85'
    : isIncomeGreater
      ? 'soft-ring-outer-mint bg-[#F4FAF6] dark:bg-slate-800/85'
      : 'soft-ring-outer bg-[#F4FAF6] dark:bg-slate-800/80';

  useEffect(() => {
    const arc = arcRef.current;
    const wrap = wrapRef.current;
    if (!arc) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      arc.style.transition = 'none';
      arc.style.strokeDashoffset = String(targetOffset);
      return;
    }

    // Always animate smoothly from 0% (empty) up to the target arc value
    arc.style.transition = 'none';
    arc.style.strokeDashoffset = String(circumference);

    if (wrap) {
      wrap.classList.remove('ring-animate-pop');
      void wrap.offsetWidth;
      wrap.classList.add('ring-animate-pop');
    }

    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (!arcRef.current) return;
        arcRef.current.style.transition =
          'stroke-dashoffset 0.75s cubic-bezier(0.22, 1, 0.36, 1), stroke 0.3s ease';
        arcRef.current.style.strokeDashoffset = String(targetOffset);
      });
    });

    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [targetOffset, isOver, animKey]);

  return (
    <div
      ref={wrapRef}
      className={`${outerGlowClass} relative ml-0.5 flex h-[104px] w-[104px] shrink-0 items-center justify-center rounded-full transition-shadow duration-300`}
    >
      <svg className="h-[96px] w-[96px] -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r="40"
          fill="none"
          className={
            isOver
              ? 'stroke-rose-100 dark:stroke-rose-950/60'
              : 'stroke-slate-200 dark:stroke-slate-700/80'
          }
          strokeWidth="8"
        />
        <circle
          ref={arcRef}
          cx="50"
          cy="50"
          r="40"
          fill="none"
          stroke={strokeColor}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference}
        />
      </svg>
      <div className="soft-ring-inner absolute flex h-[70px] w-[70px] flex-col items-center justify-center rounded-full bg-white px-1.5 text-center dark:bg-slate-900">
        <span
          className={`font-bold leading-[1.15] ${
            isOver
              ? 'text-[8.5px] text-rose-500 dark:text-rose-400'
              : 'text-[9.5px] uppercase text-slate-400 dark:text-slate-500'
          }`}
        >
          {isOver ? overLabel : leftLabel}
        </span>
        <span
          className={`font-mono-num mt-0.5 max-w-full whitespace-nowrap font-extrabold leading-tight tabular-nums ${amountSizeClass} ${
            isOver
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-[#15803d] dark:text-emerald-400'
          }`}
        >
          {formattedAmount}
        </span>
      </div>
    </div>
  );
};

interface HomeDashboardProps {
  userDisplayName?: string;
  showPriorityNudgeCard?: boolean;
  netWorthPrivacyMode?: NetWorthPrivacyMode;
  transactions: Transaction[];
  wallets: string[];
  savingsList: string[];
  walletBalances: Record<string, number>;
  budgetGoals: BudgetGoal[];
  savingGoals: SavingGoal[];
  monthlySpentByCategory: Record<string, number>;
  categoryStyles?: Record<string, CategoryStyle>;
  currency: CurrencySymbol;
  gridOrder: GridKey[];
  visibleGrids: Record<GridKey, boolean>;
  filters: Record<FilterCardKey, PeriodFilter>;
  customDateFrom: string;
  customDateTo: string;
  onOpenFilterCard: (card: FilterCardKey) => void;
  onOpenDrilldown: (
    type: DrilldownType,
    key: string | null,
    defaultFilter: PeriodFilter,
    periodContext?: DrilldownPeriodContext
  ) => void;
  onOpenBudgetGoalsModal: (goal?: BudgetGoal, prefillLimit?: number) => void;
  onOpenSavingGoalsModal: (
    goal?: SavingGoal,
    prefill?: { title?: string; account?: string }
  ) => void;
  onQuickAddSaving?: (account?: string, goalTitle?: string) => void;
  onOpenGoalsOverview?: (tab: 'budget' | 'saving') => void;
  onDeleteTx: (id: string) => void;
  onEditTx: (tx: Transaction) => void;
  onResolveDebt: (tx: Transaction) => void;
  onInspectDebt: (tx: Transaction) => void;
  onStartAddingTx: () => void;
  onStartAddingIncome?: () => void;
  onStartAddingExpense?: (category?: string) => void;
  onAddAccount?: (type: 'wallet' | 'savings') => void;
  isReadOnly?: boolean;
  focusTransactionRequest?: { id: string; rawDate: string; seq: number } | null;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  userDisplayName = '',
  showPriorityNudgeCard = true,
  netWorthPrivacyMode = 'season',
  transactions,
  wallets,
  savingsList,
  walletBalances,
  budgetGoals,
  savingGoals,
  monthlySpentByCategory,
  categoryStyles,
  currency,
  gridOrder,
  visibleGrids,
  filters,
  customDateFrom,
  customDateTo,
  onOpenFilterCard,
  onOpenDrilldown,
  onOpenBudgetGoalsModal,
  onOpenSavingGoalsModal,
  onQuickAddSaving,
  onOpenGoalsOverview,
  onDeleteTx,
  onEditTx,
  onResolveDebt,
  onInspectDebt,
  onStartAddingTx,
  onStartAddingIncome,
  onStartAddingExpense,
  onAddAccount,
  isReadOnly = false,
  focusTransactionRequest = null,
}) => {
  const { lang, t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedTxId, setHighlightedTxId] = useState<string | null>(null);
  const [openTxId, setOpenTxId] = useState<string | null>(null);
  const [pieView, setPieView] = useState<'expense' | 'income'>('expense');
  const [pieLegendExpanded, setPieLegendExpanded] = useState(false);
  const [pieRevealed, setPieRevealed] = useState(false);
  const [budgetBarRevealed, setBudgetBarRevealed] = useState(false);
  const [savingBarRevealed, setSavingBarRevealed] = useState(false);
  const [isGreetingDismissed, setIsGreetingDismissed] = useState(() => {
    if (!showPriorityNudgeCard) return false;
    if (greetingCardExpiresAt === null) {
      greetingCardExpiresAt = Date.now() + GREETING_CARD_VISIBLE_MS;
      return false;
    }
    return Date.now() >= greetingCardExpiresAt;
  });
  const [isGreetingClosing, setIsGreetingClosing] = useState(false);
  const [isNudgeExpanded, setIsNudgeExpanded] = useState(
    () => showPriorityNudgeCard && !hasAutoCollapsedLaunchNudge
  );
  const [isNudgeAutoTimerActive, setIsNudgeAutoTimerActive] = useState(
    () => showPriorityNudgeCard && !hasAutoCollapsedLaunchNudge
  );
  const [isNudgePaused, setIsNudgePaused] = useState(false);
  const prevShowNudgePrefRef = useRef(showPriorityNudgeCard);

  useEffect(() => {
    if (prevShowNudgePrefRef.current === showPriorityNudgeCard) return;
    prevShowNudgePrefRef.current = showPriorityNudgeCard;
    if (showPriorityNudgeCard) {
      greetingCardExpiresAt = Date.now() + GREETING_CARD_VISIBLE_MS;
      setIsGreetingDismissed(false);
      setIsGreetingClosing(false);
      setIsNudgeExpanded(true);
      setIsNudgeAutoTimerActive(false);
    } else {
      setIsGreetingClosing(false);
      setIsNudgeExpanded(false);
      setIsNudgeAutoTimerActive(false);
    }
  }, [showPriorityNudgeCard]);

  useEffect(() => {
    if (!showPriorityNudgeCard || isGreetingDismissed) return;
    if (greetingCardExpiresAt === null) {
      greetingCardExpiresAt = Date.now() + GREETING_CARD_VISIBLE_MS;
    }
    const remainingMs = greetingCardExpiresAt - Date.now();
    if (remainingMs <= 0) {
      setIsGreetingDismissed(true);
      setIsGreetingClosing(false);
      return;
    }
    let unmountTimer: number | undefined;
    const hideTimer = window.setTimeout(() => {
      setIsGreetingClosing(true);
      unmountTimer = window.setTimeout(() => {
        setIsGreetingDismissed(true);
        setIsGreetingClosing(false);
      }, GREETING_CARD_EXIT_MS);
    }, remainingMs);
    return () => {
      window.clearTimeout(hideTimer);
      if (unmountTimer !== undefined) {
        window.clearTimeout(unmountTimer);
      }
    };
  }, [showPriorityNudgeCard, isGreetingDismissed]);

  useEffect(() => {
    if (
      !showPriorityNudgeCard ||
      isGreetingDismissed ||
      isGreetingClosing ||
      !isNudgeExpanded ||
      !isNudgeAutoTimerActive ||
      isNudgePaused
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      hasAutoCollapsedLaunchNudge = true;
      setIsNudgeAutoTimerActive(false);
      setIsNudgeExpanded(false);
    }, LAUNCH_NUDGE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [
    showPriorityNudgeCard,
    isGreetingDismissed,
    isGreetingClosing,
    isNudgeExpanded,
    isNudgeAutoTimerActive,
    isNudgePaused,
  ]);
  const [goalsCardsEntered, setGoalsCardsEntered] = useState(
    () =>
      typeof window === 'undefined' ||
      !('IntersectionObserver' in window) ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  );
  const [goalsCardsSettled, setGoalsCardsSettled] = useState(goalsCardsEntered);
  const [showNetWorthTrendNote, setShowNetWorthTrendNote] = useState(false);
  const [isNetWorthRevealed, setIsNetWorthRevealed] = useState<boolean>(
    () => netWorthPrivacyMode === 'visible'
  );
  const [hasRevealedOnce, setHasRevealedOnce] = useState(false);
  const prevPrivacyModeRef = useRef<NetWorthPrivacyMode>(netWorthPrivacyMode);
  useEffect(() => {
    if (prevPrivacyModeRef.current === netWorthPrivacyMode) return;
    prevPrivacyModeRef.current = netWorthPrivacyMode;
    setShowNetWorthTrendNote(false);
    setIsNetWorthRevealed(netWorthPrivacyMode === 'visible');
  }, [netWorthPrivacyMode]);
  const [quickBalanceTab, setQuickBalanceTab] = useState<
    'wallets' | 'savings' | 'lent' | 'liabilities' | null
  >(null);
  const goalsCardRef = useRef<HTMLDivElement | null>(null);
  const netWorthCardRef = useRef<HTMLDivElement | null>(null);
  const [periodMonthOffset, setPeriodMonthOffset] = useState(0);
  const [periodYearOffset, setPeriodYearOffset] = useState(0);
  const [periodCustomOffset, setPeriodCustomOffset] = useState(0);
  const [pieSwipeX, setPieSwipeX] = useState(0);
  const [isSwipingPie, setIsSwipingPie] = useState(false);
  const [txSwipeX, setTxSwipeX] = useState(0);
  const [isSwipingTx, setIsSwipingTx] = useState(false);
  const [incExpSwipeX, setIncExpSwipeX] = useState(0);
  const [isSwipingIncExp, setIsSwipingIncExp] = useState(false);
  const [quickSheetSwipeX, setQuickSheetSwipeX] = useState(0);
  const [isSwipingQuickSheet, setIsSwipingQuickSheet] = useState(false);
  const quickSheetSwipeRef = useRef<{
    startX: number;
    startY: number;
    axis: 'horizontal' | 'vertical' | null;
    dragging: boolean;
  }>({ startX: 0, startY: 0, axis: null, dragging: false });
  const didQuickSheetSwipeRef = useRef(false);
  const [activeExpenseChartCategory, setActiveExpenseChartCategory] = useState<string | null>(null);
  const [activeIncomeChartCategory, setActiveIncomeChartCategory] = useState<string | null>(null);
  const pieSwipeRef = useRef<{
    startX: number;
    startY: number;
    dragging: boolean;
    axis: 'x' | 'y' | null;
  }>({ startX: 0, startY: 0, dragging: false, axis: null });
  const txSwipeRef = useRef<{
    startX: number;
    startY: number;
    dragging: boolean;
    axis: 'x' | 'y' | null;
  }>({ startX: 0, startY: 0, dragging: false, axis: null });
  const incExpSwipeRef = useRef<{
    startX: number;
    startY: number;
    dragging: boolean;
    axis: 'x' | 'y' | null;
  }>({ startX: 0, startY: 0, dragging: false, axis: null });
  const didPieSwipeRef = useRef(false);
  const didIncExpSwipeRef = useRef(false);
  const didTxSwipeRef = useRef(false);
  const pressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const isLongPressRef = useRef(false);

  useEffect(() => {
    if (budgetGoals.length === 0) {
      setBudgetBarRevealed(false);
      return;
    }
    if (budgetBarRevealed || !visibleGrids.budgetGoals) return;
    const el = goalsCardRef.current;
    if (!el) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      setBudgetBarRevealed(true);
      return;
    }

    let revealTimer: number | null = null;
    let revealRaf1: number | null = null;
    let revealRaf2: number | null = null;

    const clearPendingReveal = () => {
      if (revealTimer !== null) {
        window.clearTimeout(revealTimer);
        revealTimer = null;
      }
      if (revealRaf1 !== null) {
        cancelAnimationFrame(revealRaf1);
        revealRaf1 = null;
      }
      if (revealRaf2 !== null) {
        cancelAnimationFrame(revealRaf2);
        revealRaf2 = null;
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const isVisible = entries.some((entry) => entry.isIntersecting);
        if (isVisible) {
          if (revealTimer === null) {
            revealTimer = window.setTimeout(() => {
              revealTimer = null;
              revealRaf1 = requestAnimationFrame(() => {
                revealRaf1 = null;
                revealRaf2 = requestAnimationFrame(() => {
                  revealRaf2 = null;
                  setBudgetBarRevealed(true);
                  observer.disconnect();
                });
              });
            }, 160);
          }
        } else {
          clearPendingReveal();
        }
      },
      { threshold: 0.2 }
    );
    observer.observe(el);
    return () => {
      clearPendingReveal();
      observer.disconnect();
    };
  }, [budgetBarRevealed, visibleGrids.budgetGoals, budgetGoals.length]);

  useEffect(() => {
    if (savingGoals.length === 0) {
      setSavingBarRevealed(false);
      return;
    }
    if (savingBarRevealed || !visibleGrids.budgetGoals) return;
    const el = goalsCardRef.current;
    if (!el) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      setSavingBarRevealed(true);
      return;
    }

    let revealTimer: number | null = null;
    let revealRaf1: number | null = null;
    let revealRaf2: number | null = null;

    const clearPendingReveal = () => {
      if (revealTimer !== null) {
        window.clearTimeout(revealTimer);
        revealTimer = null;
      }
      if (revealRaf1 !== null) {
        cancelAnimationFrame(revealRaf1);
        revealRaf1 = null;
      }
      if (revealRaf2 !== null) {
        cancelAnimationFrame(revealRaf2);
        revealRaf2 = null;
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const isVisible = entries.some((entry) => entry.isIntersecting);
        if (isVisible) {
          if (revealTimer === null) {
            revealTimer = window.setTimeout(() => {
              revealTimer = null;
              revealRaf1 = requestAnimationFrame(() => {
                revealRaf1 = null;
                revealRaf2 = requestAnimationFrame(() => {
                  revealRaf2 = null;
                  setSavingBarRevealed(true);
                  observer.disconnect();
                });
              });
            }, 160);
          }
        } else {
          clearPendingReveal();
        }
      },
      { threshold: 0.2 }
    );
    observer.observe(el);
    return () => {
      clearPendingReveal();
      observer.disconnect();
    };
  }, [savingBarRevealed, visibleGrids.budgetGoals, savingGoals.length]);

  useEffect(() => {
    if (goalsCardsEntered || !visibleGrids.budgetGoals) return;
    const el = goalsCardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setGoalsCardsEntered(true);
      setGoalsCardsSettled(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          requestAnimationFrame(() => setGoalsCardsEntered(true));
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -12px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [goalsCardsEntered, visibleGrids.budgetGoals]);

  useEffect(() => {
    if (!goalsCardsEntered || goalsCardsSettled) return;
    const timer = window.setTimeout(() => setGoalsCardsSettled(true), 660);
    return () => window.clearTimeout(timer);
  }, [goalsCardsEntered, goalsCardsSettled]);

  const handlePressEnd = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  };

  const handlePressStart = (card: FilterCardKey, clientX?: number, clientY?: number) => {
    handlePressEnd();
    isLongPressRef.current = false;
    pressOriginRef.current =
      clientX !== undefined && clientY !== undefined ? { x: clientX, y: clientY } : null;
    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = null;
      pressOriginRef.current = null;
      isLongPressRef.current = true;
      if (incExpSwipeRef.current.dragging) {
        incExpSwipeRef.current.dragging = false;
        incExpSwipeRef.current.axis = null;
        setIsSwipingIncExp(false);
        setIncExpSwipeX(0);
      }
      if (pieSwipeRef.current.dragging) {
        pieSwipeRef.current.dragging = false;
        pieSwipeRef.current.axis = null;
        setIsSwipingPie(false);
        setPieSwipeX(0);
      }
      if (txSwipeRef.current.dragging) {
        txSwipeRef.current.dragging = false;
        txSwipeRef.current.axis = null;
        setIsSwipingTx(false);
        setTxSwipeX(0);
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(12);
      }
      onOpenFilterCard(card);
    }, 480);
  };

  const handlePressMove = (clientX: number, clientY: number) => {
    if (pressTimerRef.current === null || !pressOriginRef.current) return;
    const dx = clientX - pressOriginRef.current.x;
    const dy = clientY - pressOriginRef.current.y;
    if (Math.hypot(dx, dy) > 8) {
      handlePressEnd();
    }
  };

  // Shared period filter across Income-Expense, Category Pie Chart & Recent Transactions
  const sharedActivityFilter = filters.incExp;

  useEffect(() => {
    if (!focusTransactionRequest) return;
    const { id, rawDate } = focusTransactionRequest;
    setSearchQuery('');
    if (rawDate) {
      const txDate = parseLocalDate(rawDate);
      const now = new Date();
      if (sharedActivityFilter === 'monthly') {
        const monthOffset =
          (txDate.getFullYear() - now.getFullYear()) * 12 + (txDate.getMonth() - now.getMonth());
        setPeriodMonthOffset(monthOffset);
      } else if (sharedActivityFilter === 'yearly') {
        setPeriodYearOffset(txDate.getFullYear() - now.getFullYear());
      }
    }
    setHighlightedTxId(id);

    let attempts = 0;
    let retryTimer: number | null = null;
    const tryScroll = () => {
      const targetEl = document.getElementById(`tx-row-${id}`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      attempts += 1;
      if (attempts < 14) {
        retryTimer = window.setTimeout(tryScroll, 80);
      } else {
        document
          .getElementById('recent-transactions-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    retryTimer = window.setTimeout(tryScroll, 90);

    const clearHighlightTimer = window.setTimeout(() => {
      setHighlightedTxId((prev) => (prev === id ? null : prev));
    }, 2800);

    return () => {
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      window.clearTimeout(clearHighlightTimer);
    };
  }, [focusTransactionRequest]);

  const primaryFilterCard: 'incExp' | 'categoryPieChart' | 'transactions' = visibleGrids.incExp
    ? 'incExp'
    : gridOrder.find(
        (k): k is 'categoryPieChart' | 'transactions' =>
          (k === 'categoryPieChart' || k === 'transactions') && visibleGrids[k]
      ) ?? 'incExp';

  useEffect(() => {
    setPeriodCustomOffset(0);
  }, [customDateFrom, customDateTo]);

  useEffect(() => {
    setPeriodMonthOffset(0);
    setPeriodYearOffset(0);
    setPeriodCustomOffset(0);
    setPieLegendExpanded(false);
    setOpenTxId(null);
  }, [sharedActivityFilter]);

  useEffect(() => {
    setPieLegendExpanded(false);
  }, [pieView]);

  useEffect(() => {
    setActiveExpenseChartCategory(null);
    setActiveIncomeChartCategory(null);
  }, [
    sharedActivityFilter,
    periodMonthOffset,
    periodYearOffset,
    periodCustomOffset,
    customDateFrom,
    customDateTo,
  ]);

  const canSwipePeriod =
    sharedActivityFilter === 'monthly' ||
    sharedActivityFilter === 'yearly' ||
    (sharedActivityFilter === 'custom' && Boolean(customDateFrom && customDateTo));

  const stepSharedPeriod = (step: -1 | 1) => {
    setOpenTxId(null);
    setActiveExpenseChartCategory(null);
    setActiveIncomeChartCategory(null);
    if (sharedActivityFilter === 'monthly') {
      setPeriodMonthOffset((prev) => prev + step);
    } else if (sharedActivityFilter === 'yearly') {
      setPeriodYearOffset((prev) => prev + step);
    } else if (sharedActivityFilter === 'custom') {
      setPeriodCustomOffset((prev) => prev + step);
    }
  };

  const handleTxSwipeStart = (clientX: number, clientY: number) => {
    didTxSwipeRef.current = false;
    if (!canSwipePeriod) return;
    txSwipeRef.current = {
      startX: clientX,
      startY: clientY,
      dragging: true,
      axis: null,
    };
    setIsSwipingTx(true);
  };

  const handleTxSwipeMove = (clientX: number, clientY: number) => {
    const state = txSwipeRef.current;
    if (!state.dragging) return;
    const dx = clientX - state.startX;
    const dy = clientY - state.startY;

    if (!state.axis && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      state.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (state.axis !== 'x') return;

    if (Math.abs(dx) > 10) {
      didTxSwipeRef.current = true;
      setOpenTxId(null);
    }
    setTxSwipeX(Math.max(-96, Math.min(96, dx * 0.45)));
  };

  const handleTxSwipeEnd = () => {
    const state = txSwipeRef.current;
    if (!state.dragging) return;
    state.dragging = false;
    setIsSwipingTx(false);

    if (state.axis === 'x') {
      if (txSwipeX > 36) {
        stepSharedPeriod(-1);
      } else if (txSwipeX < -36) {
        stepSharedPeriod(1);
      }
    }
    state.axis = null;
    setTxSwipeX(0);
    if (didTxSwipeRef.current) {
      window.setTimeout(() => {
        didTxSwipeRef.current = false;
      }, 120);
    }
  };

  const handleIncExpSwipeStart = (clientX: number, clientY: number) => {
    didIncExpSwipeRef.current = false;
    if (!canSwipePeriod) return;
    incExpSwipeRef.current = {
      startX: clientX,
      startY: clientY,
      dragging: true,
      axis: null,
    };
    setIsSwipingIncExp(true);
  };

  const handleIncExpSwipeMove = (clientX: number, clientY: number) => {
    const state = incExpSwipeRef.current;
    if (!state.dragging) return;
    const dx = clientX - state.startX;
    const dy = clientY - state.startY;

    if (!state.axis && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      state.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (state.axis !== 'x') return;

    if (Math.abs(dx) > 10) {
      didIncExpSwipeRef.current = true;
      handlePressEnd();
    }
    setIncExpSwipeX(Math.max(-96, Math.min(96, dx * 0.45)));
  };

  const handleIncExpSwipeEnd = () => {
    const state = incExpSwipeRef.current;
    if (!state.dragging) return;
    state.dragging = false;
    setIsSwipingIncExp(false);

    if (state.axis === 'x') {
      const step = incExpSwipeX > 36 ? -1 : incExpSwipeX < -36 ? 1 : 0;
      if (step !== 0) {
        stepSharedPeriod(step);
      }
    }
    state.axis = null;
    setIncExpSwipeX(0);
    if (didIncExpSwipeRef.current) {
      window.setTimeout(() => {
        didIncExpSwipeRef.current = false;
      }, 0);
    }
  };

  const handlePieSwipeStart = (clientX: number, clientY: number) => {
    didPieSwipeRef.current = false;
    if (!canSwipePeriod) return;
    pieSwipeRef.current = {
      startX: clientX,
      startY: clientY,
      dragging: true,
      axis: null,
    };
    setIsSwipingPie(true);
  };

  const handlePieSwipeMove = (clientX: number, clientY: number) => {
    const state = pieSwipeRef.current;
    if (!state.dragging) return;
    const dx = clientX - state.startX;
    const dy = clientY - state.startY;

    if (!state.axis && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      state.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (state.axis !== 'x') return;

    if (Math.abs(dx) > 10) {
      didPieSwipeRef.current = true;
      handlePressEnd();
    }
    setPieSwipeX(Math.max(-96, Math.min(96, dx * 0.45)));
  };

  const handlePieSwipeEnd = () => {
    const state = pieSwipeRef.current;
    if (!state.dragging) return;
    state.dragging = false;
    setIsSwipingPie(false);

    if (state.axis === 'x') {
      const step = pieSwipeX > 36 ? -1 : pieSwipeX < -36 ? 1 : 0;
      if (step !== 0) {
        stepSharedPeriod(step);
      }
    }
    state.axis = null;
    setPieSwipeX(0);
    if (didPieSwipeRef.current) {
      window.setTimeout(() => {
        didPieSwipeRef.current = false;
      }, 0);
    }
  };

  useEffect(() => {
    if (!quickBalanceTab) {
      setQuickSheetSwipeX(0);
      setIsSwipingQuickSheet(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickBalanceTab(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickBalanceTab]);

  const QUICK_ASSET_TABS = ['wallets', 'savings', 'lent'] as const;

  const handleQuickSheetSwipeStart = (clientX: number, clientY: number) => {
    if (!quickBalanceTab || quickBalanceTab === 'liabilities') return;
    quickSheetSwipeRef.current = {
      startX: clientX,
      startY: clientY,
      axis: null,
      dragging: true,
    };
    didQuickSheetSwipeRef.current = false;
  };

  const handleQuickSheetSwipeMove = (clientX: number, clientY: number) => {
    const state = quickSheetSwipeRef.current;
    if (!state.dragging || !quickBalanceTab || quickBalanceTab === 'liabilities') return;
    const dx = clientX - state.startX;
    const dy = clientY - state.startY;
    if (!state.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      state.axis = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'horizontal' : 'vertical';
    }
    if (state.axis === 'horizontal') {
      didQuickSheetSwipeRef.current = true;
      setIsSwipingQuickSheet(true);
      const tabIdx = QUICK_ASSET_TABS.indexOf(quickBalanceTab);
      const atEdge =
        (tabIdx === 0 && dx > 0) ||
        (tabIdx === QUICK_ASSET_TABS.length - 1 && dx < 0);
      const damped = atEdge ? dx * 0.25 : dx * 0.65;
      setQuickSheetSwipeX(Math.max(-90, Math.min(90, damped)));
    }
  };

  const handleQuickSheetSwipeEnd = () => {
    const state = quickSheetSwipeRef.current;
    if (!state.dragging) return;
    state.dragging = false;
    if (state.axis === 'horizontal' && quickBalanceTab && quickBalanceTab !== 'liabilities') {
      const tabIdx = QUICK_ASSET_TABS.indexOf(quickBalanceTab);
      if (quickSheetSwipeX < -32 && tabIdx < QUICK_ASSET_TABS.length - 1) {
        setQuickBalanceTab(QUICK_ASSET_TABS[tabIdx + 1]);
      } else if (quickSheetSwipeX > 32 && tabIdx > 0) {
        setQuickBalanceTab(QUICK_ASSET_TABS[tabIdx - 1]);
      }
      window.setTimeout(() => {
        didQuickSheetSwipeRef.current = false;
      }, 60);
    }
    state.axis = null;
    setIsSwipingQuickSheet(false);
    setQuickSheetSwipeX(0);
  };

  const { activeBorrowItems, activeLendItems } = useMemo(() => {
    return {
      activeBorrowItems: groupActiveDebtsByPerson(
        transactions,
        'borrow',
        t.dashboard.borrowedPayable
      ),
      activeLendItems: groupActiveDebtsByPerson(
        transactions,
        'lend',
        t.dashboard.lentReceivable
      ),
    };
  }, [transactions, t.dashboard.borrowedPayable, t.dashboard.lentReceivable]);

  const metrics = useMemo(() => {
    const now = new Date();
    const curMonth = now.getMonth();
    const curYear = now.getFullYear();

    let totalLendAll = 0;
    let totalBorrowAll = 0;
    let monthlyNetWorthDelta = 0;

    transactions.forEach((tx) => {
      const due = tx.remainingBalance !== undefined ? tx.remainingBalance : tx.amount;
      if (tx.type === 'lend' && !tx.resolved) totalLendAll += due;
      if (tx.type === 'borrow' && !tx.resolved) totalBorrowAll += due;

      if (tx.rawDate) {
        const d = parseLocalDate(tx.rawDate);
        if (d.getMonth() === curMonth && d.getFullYear() === curYear) {
          if (tx.type === 'income') {
            monthlyNetWorthDelta += tx.amount;
          } else if (tx.type === 'expense') {
            monthlyNetWorthDelta -= tx.amount;
          } else if (tx.type === 'transfer' && tx.charge) {
            monthlyNetWorthDelta -= tx.charge;
          } else if (tx.type === 'adjustment' || tx.type === 'correction') {
            monthlyNetWorthDelta += tx.amount;
          }
        }
      }
    });

    let availableCashBalance = 0;
    wallets.forEach((w) => {
      availableCashBalance += walletBalances[w] || 0;
    });

    let totalSavings = 0;
    savingsList.forEach((s) => {
      totalSavings += walletBalances[s] || 0;
    });

    const absoluteNetWorth = availableCashBalance + totalSavings + totalLendAll - totalBorrowAll;
    const prevMonthNetWorth = absoluteNetWorth - monthlyNetWorthDelta;

    let netWorthTrendPct: number | null = null;
    if (Math.abs(prevMonthNetWorth) >= 0.01 && Math.abs(monthlyNetWorthDelta) >= 0.01) {
      const rawPct = (monthlyNetWorthDelta / Math.abs(prevMonthNetWorth)) * 100;
      if (Number.isFinite(rawPct) && Math.abs(rawPct) >= 0.1) {
        netWorthTrendPct = rawPct;
      }
    }

    return {
      absoluteNetWorth,
      availableCashBalance,
      totalSavings,
      dispLend: totalLendAll,
      dispBorrow: totalBorrowAll,
      netWorthTrendPct,
      monthlyNetWorthDelta,
      prevMonthNetWorth,
    };
  }, [transactions, wallets, savingsList, walletBalances]);

  useEffect(() => {
    if (!showNetWorthTrendNote) return;
    const autoHideTimer = window.setTimeout(() => {
      setShowNetWorthTrendNote(false);
    }, 5000);
    const handlePointerDown = (e: PointerEvent) => {
      if (netWorthCardRef.current && !netWorthCardRef.current.contains(e.target as Node)) {
        setShowNetWorthTrendNote(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNetWorthTrendNote(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(autoHideTimer);
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showNetWorthTrendNote]);

  const incExpSummary = useMemo(() => {
    const now = new Date();
    const todayISO = getTodayISO();
    const todayDate = parseLocalDate(todayISO);
    const locale = lang === 'bn' ? 'bn-BD' : 'en-US';
    let filteredTxs: Transaction[] = [];
    let periodTitle = '';
    let headerBadge = '';
    let todayPct: number | null = null;
    let isCurrentMonthView = false;

    let isActivePeriod = false;
    let isFuturePeriod = false;
    let elapsedDays = 0;
    let daysLeftIncludingToday = 0;
    let daysAfterToday = 0;

    let curCompareExpense = 0;
    let prevCompareExpense = 0;
    let compareLabel = '';
    let compareDetailRange = '';

    const getTxExpense = (tx: Transaction): number => {
      if (tx.type === 'expense') return tx.amount;
      if (tx.type === 'adjustment' && tx.amount < 0) return Math.abs(tx.amount);
      return 0;
    };

    if (sharedActivityFilter === 'monthly') {
      const targetDate = new Date(now.getFullYear(), now.getMonth() + periodMonthOffset, 1);
      const targetMonth = targetDate.getMonth();
      const targetYear = targetDate.getFullYear();
      const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();

      filteredTxs = transactions.filter((tx) => {
        if (!tx.rawDate) return false;
        const d = parseLocalDate(tx.rawDate);
        return d.getMonth() === targetMonth && d.getFullYear() === targetYear;
      });

      periodTitle = targetDate.toLocaleDateString(locale, {
        month: 'long',
        year: 'numeric',
      });
      headerBadge = getMonthBadgeLabel(periodMonthOffset, periodTitle, t);
      isActivePeriod = periodMonthOffset === 0;
      isFuturePeriod = periodMonthOffset > 0;

      if (isActivePeriod) {
        isCurrentMonthView = true;
        const dayOfMonth = now.getDate();
        todayPct = Math.min(100, Math.max(0, (dayOfMonth / daysInMonth) * 100));
        elapsedDays = dayOfMonth;
        daysLeftIncludingToday = Math.max(1, daysInMonth - dayOfMonth + 1);
        daysAfterToday = Math.max(0, daysInMonth - dayOfMonth);
      } else if (!isFuturePeriod) {
        elapsedDays = daysInMonth;
      }

      if (!isFuturePeriod) {
        const prevDate = new Date(targetYear, targetMonth - 1, 1);
        const prevMonth = prevDate.getMonth();
        const prevYear = prevDate.getFullYear();
        const prevDaysInMonth = new Date(prevYear, prevMonth + 1, 0).getDate();
        const curCutoffDay = isActivePeriod ? now.getDate() : daysInMonth;
        const prevCutoffDay = isActivePeriod
          ? Math.min(now.getDate(), prevDaysInMonth)
          : prevDaysInMonth;

        transactions.forEach((tx) => {
          if (!tx.rawDate) return;
          const exp = getTxExpense(tx);
          if (exp <= 0) return;
          const d = parseLocalDate(tx.rawDate);
          if (d.getFullYear() === targetYear && d.getMonth() === targetMonth) {
            if (d.getDate() <= curCutoffDay) curCompareExpense += exp;
          } else if (d.getFullYear() === prevYear && d.getMonth() === prevMonth) {
            if (d.getDate() <= prevCutoffDay) prevCompareExpense += exp;
          }
        });

        const curShortMonth = targetDate.toLocaleDateString(locale, { month: 'short' });
        const prevShortMonth = prevDate.toLocaleDateString(locale, { month: 'short' });
        compareLabel = isActivePeriod
          ? t.dashboard.vsLastMonth
          : lang === 'bn'
          ? `${prevShortMonth}-এর চেয়ে`
          : `vs ${prevShortMonth}`;
        compareDetailRange = isActivePeriod
          ? `${curShortMonth} 1–${curCutoffDay} vs ${prevShortMonth} 1–${prevCutoffDay}`
          : `${curShortMonth} vs ${prevShortMonth}`;
      }
    } else if (sharedActivityFilter === 'yearly') {
      const targetYear = now.getFullYear() + periodYearOffset;
      const startOfYear = new Date(targetYear, 0, 1);
      const endOfYear = new Date(targetYear + 1, 0, 1);
      const daysInYear = Math.max(
        1,
        Math.round((endOfYear.getTime() - startOfYear.getTime()) / 86400000)
      );

      filteredTxs = transactions.filter((tx) => {
        if (!tx.rawDate) return false;
        return parseLocalDate(tx.rawDate).getFullYear() === targetYear;
      });

      const yearDisplay = new Date(targetYear, 0, 1).toLocaleDateString(locale, {
        year: 'numeric',
      });
      periodTitle =
        lang === 'bn' ? `জানুয়ারি – ডিসেম্বর ${yearDisplay}` : `Jan – Dec ${yearDisplay}`;
      headerBadge = periodYearOffset === 0 ? t.common.thisYear : yearDisplay;
      isActivePeriod = periodYearOffset === 0;
      isFuturePeriod = periodYearOffset > 0;

      const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / 86400000) + 1;
      if (isActivePeriod) {
        todayPct = Math.min(100, Math.max(0, (dayOfYear / daysInYear) * 100));
        elapsedDays = Math.max(1, dayOfYear);
        daysLeftIncludingToday = Math.max(1, daysInYear - dayOfYear + 1);
        daysAfterToday = Math.max(0, daysInYear - dayOfYear);
      } else if (!isFuturePeriod) {
        elapsedDays = daysInYear;
      }

      if (!isFuturePeriod) {
        const prevYear = targetYear - 1;
        const prevStart = new Date(prevYear, 0, 1);
        const curCutoffDay = isActivePeriod ? dayOfYear : daysInYear;

        transactions.forEach((tx) => {
          if (!tx.rawDate) return;
          const exp = getTxExpense(tx);
          if (exp <= 0) return;
          const d = parseLocalDate(tx.rawDate);
          const y = d.getFullYear();
          if (y === targetYear) {
            const doy = Math.floor((d.getTime() - startOfYear.getTime()) / 86400000) + 1;
            if (doy <= curCutoffDay) curCompareExpense += exp;
          } else if (y === prevYear) {
            const doy = Math.floor((d.getTime() - prevStart.getTime()) / 86400000) + 1;
            if (!isActivePeriod || doy <= curCutoffDay) prevCompareExpense += exp;
          }
        });

        const prevYearDisplay = new Date(prevYear, 0, 1).toLocaleDateString(locale, {
          year: 'numeric',
        });
        compareLabel = isActivePeriod
          ? t.dashboard.vsLastYear
          : lang === 'bn'
          ? `${prevYearDisplay}-এর চেয়ে`
          : `vs ${prevYearDisplay}`;
        compareDetailRange = `${yearDisplay} vs ${prevYearDisplay}`;
      }
    } else if (sharedActivityFilter === 'custom' && customDateFrom && customDateTo) {
      const { from, to } = getShiftedCustomRange(customDateFrom, customDateTo, periodCustomOffset);
      filteredTxs = transactions.filter(
        (tx) => !tx.rawDate || (tx.rawDate >= from && tx.rawDate <= to)
      );
      periodTitle =
        from === to
          ? formatDisplayDate(from, lang)
          : `${formatDisplayDate(from, lang)} – ${formatDisplayDate(to, lang)}`;
      headerBadge = formatShortRangeLabel(from, to, lang);

      const fromDate = parseLocalDate(from);
      const toDate = parseLocalDate(to);
      const totalDays = Math.max(
        1,
        Math.round((toDate.getTime() - fromDate.getTime()) / 86400000) + 1
      );
      isActivePeriod = todayISO >= from && todayISO <= to;
      isFuturePeriod = todayISO < from;

      if (isActivePeriod) {
        elapsedDays = Math.max(
          1,
          Math.round((todayDate.getTime() - fromDate.getTime()) / 86400000) + 1
        );
        daysLeftIncludingToday = Math.max(
          1,
          Math.round((toDate.getTime() - todayDate.getTime()) / 86400000) + 1
        );
        daysAfterToday = Math.max(0, daysLeftIncludingToday - 1);
        todayPct = Math.min(100, Math.max(0, (elapsedDays / totalDays) * 100));
      } else if (!isFuturePeriod) {
        elapsedDays = totalDays;
      }

      if (!isFuturePeriod) {
        const prevRange = getShiftedCustomRange(
          customDateFrom,
          customDateTo,
          periodCustomOffset - 1
        );
        const prevFromDate = parseLocalDate(prevRange.from);
        const cutoffDays = isActivePeriod ? elapsedDays : totalDays;

        transactions.forEach((tx) => {
          if (!tx.rawDate) return;
          const exp = getTxExpense(tx);
          if (exp <= 0) return;
          if (tx.rawDate >= from && tx.rawDate <= to) {
            const d = parseLocalDate(tx.rawDate);
            const dayIdx = Math.round((d.getTime() - fromDate.getTime()) / 86400000) + 1;
            if (dayIdx <= cutoffDays) curCompareExpense += exp;
          } else if (tx.rawDate >= prevRange.from && tx.rawDate <= prevRange.to) {
            const d = parseLocalDate(tx.rawDate);
            const dayIdx = Math.round((d.getTime() - prevFromDate.getTime()) / 86400000) + 1;
            if (dayIdx <= cutoffDays) prevCompareExpense += exp;
          }
        });

        compareLabel = t.dashboard.vsPrevPeriod;
        compareDetailRange = `${formatShortRangeLabel(from, to, lang)} vs ${formatShortRangeLabel(
          prevRange.from,
          prevRange.to,
          lang
        )}`;
      }
    } else {
      filteredTxs = filterTransactionsByPeriod(
        transactions,
        sharedActivityFilter,
        customDateFrom,
        customDateTo
      );
      headerBadge = getFilterName(sharedActivityFilter, lang);
      periodTitle = getPeriodLabel(sharedActivityFilter, customDateFrom, customDateTo, lang);
      if (sharedActivityFilter === 'previous_month') {
        const targetDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const targetMonth = targetDate.getMonth();
        const targetYear = targetDate.getFullYear();
        const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
        elapsedDays = daysInMonth;
        periodTitle = targetDate.toLocaleDateString(locale, {
          month: 'long',
          year: 'numeric',
        });

        const prevDate = new Date(targetYear, targetMonth - 1, 1);
        const prevMonth = prevDate.getMonth();
        const prevYear = prevDate.getFullYear();
        transactions.forEach((tx) => {
          if (!tx.rawDate) return;
          const exp = getTxExpense(tx);
          if (exp <= 0) return;
          const d = parseLocalDate(tx.rawDate);
          if (d.getFullYear() === targetYear && d.getMonth() === targetMonth) {
            curCompareExpense += exp;
          } else if (d.getFullYear() === prevYear && d.getMonth() === prevMonth) {
            prevCompareExpense += exp;
          }
        });
        const curShortMonth = targetDate.toLocaleDateString(locale, { month: 'short' });
        const prevShortMonth = prevDate.toLocaleDateString(locale, { month: 'short' });
        compareLabel =
          lang === 'bn' ? `${prevShortMonth}-এর চেয়ে` : `vs ${prevShortMonth}`;
        compareDetailRange = `${curShortMonth} vs ${prevShortMonth}`;
      }
    }

    let totalIncome = 0;
    let totalExpense = 0;
    let depositTransfers = 0;
    let todayExpense = 0;
    const savingsSet = new Set(savingsList);

    filteredTxs.forEach((tx) => {
      if (tx.type === 'income') {
        totalIncome += tx.amount;
      } else if (tx.type === 'expense') {
        totalExpense += tx.amount;
        if (tx.rawDate === todayISO) todayExpense += tx.amount;
      } else if (tx.type === 'transfer') {
        const toSav = Boolean(tx.toWallet && savingsSet.has(tx.toWallet));
        const fromSav = Boolean(tx.fromWallet && savingsSet.has(tx.fromWallet));
        if (toSav && !fromSav) {
          depositTransfers += tx.amount;
        }
      } else if (tx.type === 'adjustment') {
        if (tx.amount > 0) {
          totalIncome += tx.amount;
        } else {
          const absAmt = Math.abs(tx.amount);
          totalExpense += absAmt;
          if (tx.rawDate === todayISO) todayExpense += absAmt;
        }
      }
    });

    let filterButtonLabel = headerBadge;
    if (sharedActivityFilter === 'monthly' || sharedActivityFilter === 'previous_month') {
      filterButtonLabel = periodTitle;
    } else if (sharedActivityFilter === 'yearly') {
      const targetYear = now.getFullYear() + periodYearOffset;
      filterButtonLabel = new Date(targetYear, 0, 1).toLocaleDateString(locale, {
        year: 'numeric',
      });
    }

    const netSavings = totalIncome - totalExpense - depositTransfers;
    const expenseRatioPct =
      totalIncome > 0
        ? Math.min(100, Math.max(0, (totalExpense / totalIncome) * 100))
        : totalExpense > 0
        ? 100
        : 0;

    return {
      totalIncome,
      totalExpense,
      depositTransfers,
      netSavings,
      expenseRatioPct,
      periodTitle,
      headerBadge,
      filterButtonLabel,
      todayPct,
      isCurrentMonthView,
      isActivePeriod,
      todayExpense,
      daysLeftIncludingToday,
      daysAfterToday,
    };
  }, [
    transactions,
    savingsList,
    sharedActivityFilter,
    periodMonthOffset,
    periodYearOffset,
    periodCustomOffset,
    customDateFrom,
    customDateTo,
    lang,
    t,
  ]);

  const budgetSummary = useMemo(() => {
    const sortedGoals = [...budgetGoals]
      .map((goal) => {
        const spent = monthlySpentByCategory[goal.category] || 0;
        const pct = goal.monthlyLimit > 0 ? (spent / goal.monthlyLimit) * 100 : 0;
        const isOver = spent > goal.monthlyLimit;
        return { goal, spent, pct, isOver };
      })
      .sort((a, b) => {
        if (a.isOver !== b.isOver) return Number(b.isOver) - Number(a.isOver);
        return b.pct - a.pct;
      });

    const totalLimit = budgetGoals.reduce((sum, g) => sum + g.monthlyLimit, 0);
    const totalSpent = budgetGoals.reduce(
      (sum, g) => sum + (monthlySpentByCategory[g.category] || 0),
      0
    );
    const totalPct = totalLimit > 0 ? (totalSpent / totalLimit) * 100 : 0;
    return { sortedGoals, totalLimit, totalSpent, totalPct };
  }, [budgetGoals, monthlySpentByCategory]);

  const savingSummary = useMemo(() => {
    const progressMap = computeAllSavingGoalProgress(
      savingGoals,
      transactions,
      savingsList,
      lang
    );
    const items = savingGoals
      .map((goal) => {
        const progress =
          progressMap.get(goal.id) ||
          computeSavingGoalProgress(goal, transactions, savingsList, lang);
        const isFulfilled = progress.savedAmount >= goal.targetAmount;
        return { goal, progress, isFulfilled };
      })
      .sort((a, b) => {
        if (a.isFulfilled !== b.isFulfilled) {
          return Number(a.isFulfilled) - Number(b.isFulfilled);
        }
        return b.goal.targetAmount - a.goal.targetAmount;
      });

    const totalTarget = savingGoals.reduce((sum, g) => sum + g.targetAmount, 0);
    const totalSaved = items.reduce((sum, item) => sum + Math.max(0, item.progress.savedAmount), 0);
    const totalPct = totalTarget > 0 ? (totalSaved / totalTarget) * 100 : 0;

    return { items, totalTarget, totalSaved, totalPct };
  }, [savingGoals, transactions, savingsList, lang]);

  const currentMonthSavedTotal = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const savingsSet = new Set(savingsList);
    let total = 0;
    transactions.forEach((tx) => {
      if (!tx.rawDate) return;
      const d = parseLocalDate(tx.rawDate);
      if (d.getFullYear() !== curYear || d.getMonth() !== curMonth) return;
      if (tx.type === 'transfer') {
        const toSav = Boolean(tx.toWallet && savingsSet.has(tx.toWallet));
        const fromSav = Boolean(tx.fromWallet && savingsSet.has(tx.fromWallet));
        if (toSav && !fromSav) total += tx.amount;
      } else if (tx.type === 'income' && tx.wallet && savingsSet.has(tx.wallet)) {
        total += tx.amount;
      }
    });
    return total;
  }, [transactions, savingsList]);

  const todayExpensesCount = useMemo(() => {
    const todayISO = getTodayISO();
    let count = 0;
    transactions.forEach((tx) => {
      if (tx.rawDate !== todayISO) return;
      if (tx.type === 'expense' || (tx.type === 'adjustment' && tx.amount < 0)) {
        count += 1;
      }
    });
    return count;
  }, [transactions]);

  const greetingHeadline = useMemo(() => {
    const hour = new Date().getHours();
    const prefix =
      hour >= 5 && hour < 12
        ? t.dashboard.greetingMorning
        : hour >= 12 && hour < 17
        ? t.dashboard.greetingAfternoon
        : hour >= 17 && hour < 21
        ? t.dashboard.greetingEvening
        : t.dashboard.greetingWelcome;
    const firstName = (userDisplayName || '').trim().split(/\s+/)[0] || '';
    return firstName ? `${prefix}, ${firstName}! 👋` : `${prefix}! 👋`;
  }, [
    userDisplayName,
    t.dashboard.greetingMorning,
    t.dashboard.greetingAfternoon,
    t.dashboard.greetingEvening,
    t.dashboard.greetingWelcome,
  ]);

  const pieReportData = useMemo(
    () =>
      computeCategoryReport(
        transactions,
        sharedActivityFilter,
        periodMonthOffset,
        periodYearOffset,
        periodCustomOffset,
        customDateFrom,
        customDateTo,
        lang
      ),
    [
      transactions,
      sharedActivityFilter,
      periodMonthOffset,
      periodYearOffset,
      periodCustomOffset,
      customDateFrom,
      customDateTo,
      lang,
    ]
  );

  const openCategoryDrilldown = (kind: 'expense' | 'income', categoryName: string) => {
    const filterMode = sharedActivityFilter;
    const periodContext: DrilldownPeriodContext = {
      periodLabel: pieReportData.periodTitle,
      ...(filterMode === 'monthly' ? { monthOffset: periodMonthOffset } : {}),
      ...(filterMode === 'yearly' ? { yearOffset: periodYearOffset } : {}),
      ...(filterMode === 'custom' ? { customOffset: periodCustomOffset } : {}),
    };

    onOpenDrilldown(
      kind === 'expense' ? 'expense_category' : 'income_category',
      categoryName,
      filterMode,
      periodContext
    );
  };

  const txPeriodData = useMemo(() => {
    const now = new Date();
    const locale = lang === 'bn' ? 'bn-BD' : 'en-US';
    const filterMode = sharedActivityFilter;

    let items: Transaction[] = [];
    let periodTitle = '';
    let filterButtonLabel = '';

    if (filterMode === 'monthly') {
      const targetDate = new Date(now.getFullYear(), now.getMonth() + periodMonthOffset, 1);
      const targetMonth = targetDate.getMonth();
      const targetYear = targetDate.getFullYear();

      items = transactions.filter((tx) => {
        if (!tx.rawDate) return false;
        const d = parseLocalDate(tx.rawDate);
        return d.getMonth() === targetMonth && d.getFullYear() === targetYear;
      });
      periodTitle = targetDate.toLocaleDateString(locale, {
        month: 'long',
        year: 'numeric',
      });
      filterButtonLabel = periodTitle;
    } else if (filterMode === 'yearly') {
      const targetYear = now.getFullYear() + periodYearOffset;

      items = transactions.filter((tx) => {
        if (!tx.rawDate) return false;
        return parseLocalDate(tx.rawDate).getFullYear() === targetYear;
      });
      const yearDisplay = new Date(targetYear, 0, 1).toLocaleDateString(locale, {
        year: 'numeric',
      });
      periodTitle =
        lang === 'bn' ? `জানুয়ারি – ডিসেম্বর ${yearDisplay}` : `Jan – Dec ${yearDisplay}`;
      filterButtonLabel = yearDisplay;
    } else if (filterMode === 'custom' && customDateFrom && customDateTo) {
      const { from, to } = getShiftedCustomRange(customDateFrom, customDateTo, periodCustomOffset);

      items = transactions.filter(
        (tx) => !tx.rawDate || (tx.rawDate >= from && tx.rawDate <= to)
      );
      periodTitle =
        from === to
          ? formatDisplayDate(from, lang)
          : `${formatDisplayDate(from, lang)} – ${formatDisplayDate(to, lang)}`;
      filterButtonLabel = formatShortRangeLabel(from, to, lang);
    } else {
      items = filterTransactionsByPeriod(transactions, filterMode, customDateFrom, customDateTo);
      filterButtonLabel = getFilterName(filterMode, lang);
      periodTitle = getPeriodLabel(filterMode, customDateFrom, customDateTo, lang);
      if (filterMode === 'previous_month') {
        periodTitle = new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString(
          locale,
          {
            month: 'long',
            year: 'numeric',
          }
        );
        filterButtonLabel = periodTitle;
      }
    }

    return { items, periodTitle, filterButtonLabel };
  }, [
    transactions,
    sharedActivityFilter,
    periodMonthOffset,
    periodYearOffset,
    periodCustomOffset,
    customDateFrom,
    customDateTo,
    lang,
  ]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return txPeriodData.items;
    return txPeriodData.items.filter(
      (tx) =>
        tx.title.toLowerCase().includes(q) ||
        (tx.category || '').toLowerCase().includes(q) ||
        (tx.subCategory || '').toLowerCase().includes(q) ||
        (tx.wallet || '').toLowerCase().includes(q) ||
        (tx.note || '').toLowerCase().includes(q)
    );
  }, [txPeriodData.items, searchQuery]);

  const renderSection = (key: GridKey) => {
    if (!visibleGrids[key]) return null;

    switch (key) {
      case 'netWorth': {
        const isNegativeNetWorth = metrics.absoluteNetWorth < 0;
        const trendPct = metrics.netWorthTrendPct;
        const isTrendPositive = trendPct !== null && trendPct > 0;
        const formattedTrendPct =
          trendPct !== null
            ? `${trendPct > 0 ? '+' : '-'}${Math.abs(trendPct).toFixed(1)}%`
            : '';
        const formattedTrendDelta = `${metrics.monthlyNetWorthDelta >= 0 ? '+' : '-'}${formatMoney(
          Math.abs(metrics.monthlyNetWorthDelta),
          currency
        )}`;

        const totalAssets =
          metrics.availableCashBalance + metrics.totalSavings + metrics.dispLend;
        const totalLiabilities = metrics.dispBorrow;
        const isSeasonMode = netWorthPrivacyMode === 'season';
        const isHiddenMode = netWorthPrivacyMode === 'hidden';
        const isVisibleMode = netWorthPrivacyMode === 'visible';
        const shouldUseOverlay = isSeasonMode;
        const currentSeason = getBanglaSeason();
        const isNetWorthMasked = !isVisibleMode && !isNetWorthRevealed;
        const showNetWorthValues = !isNetWorthMasked;
        const revealValueClass = hasRevealedOnce && showNetWorthValues ? 'nw-value-reveal' : '';

        const handleRevealNetWorth = () => {
          setHasRevealedOnce(true);
          setIsNetWorthRevealed(true);
        };

        const handleToggleNetWorthPrivacy = (e: React.MouseEvent | React.KeyboardEvent) => {
          e.stopPropagation();
          setShowNetWorthTrendNote(false);
          setIsNetWorthRevealed((prev) => {
            const next = !prev;
            if (next) setHasRevealedOnce(true);
            return next;
          });
        };

        return (
          <div key="netWorth" ref={netWorthCardRef} className="relative">
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                if (isNetWorthMasked) {
                  handleRevealNetWorth();
                  return;
                }
                onOpenDrilldown('netWorth', null, 'all');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (isNetWorthMasked) {
                    handleRevealNetWorth();
                    return;
                  }
                  onOpenDrilldown('netWorth', null, 'all');
                }
              }}
              className="net-worth-card group relative cursor-pointer overflow-hidden rounded-3xl border border-white/[0.06] px-5 py-4 text-white transition-[transform,box-shadow] duration-200 ease-[cubic-bezier(0.4,0,0.2,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70 sm:px-6 sm:py-4.5 dark:border-white/10"
            >
              {/* Ambient decorative radial orbs */}
              <span
                aria-hidden="true"
                className="net-worth-orb-top pointer-events-none absolute -top-20 -right-[60px] z-0 h-[200px] w-[200px] rounded-full"
              />
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute -bottom-[50px] -left-[30px] z-0 h-[140px] w-[140px] rounded-full ${
                  isNegativeNetWorth ? 'net-worth-orb-bottom-neg' : 'net-worth-orb-bottom-pos'
                }`}
              />

              <div className="relative z-10">
                {/* Top Header: Title & Date + Privacy Toggle */}
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] font-bold uppercase tracking-[0.06em] text-emerald-100/90 sm:text-xs">
                    {t.dashboard.netWorth}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="text-[11px] font-medium text-emerald-100/80 sm:text-xs">
                      {formatDisplayDate(getTodayISO(), lang)}
                    </span>
                    {!isVisibleMode && (
                      <button
                        type="button"
                        onClick={handleToggleNetWorthPrivacy}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleToggleNetWorthPrivacy(e);
                          } else {
                            e.stopPropagation();
                          }
                        }}
                        aria-label={
                          showNetWorthValues
                            ? t.dashboard.netWorthHideAria
                            : t.dashboard.netWorthRevealAria
                        }
                        title={
                          showNetWorthValues
                            ? t.dashboard.netWorthHideAria
                            : t.dashboard.netWorthRevealAria
                        }
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-white/15 text-emerald-50 transition-colors hover:bg-white/25 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                      >
                        {showNetWorthValues ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Main Amount + Trend Indicator */}
                <div className="mb-4 flex min-w-0 flex-nowrap items-center gap-2">
                  <div
                    className={`font-mono-num min-w-0 truncate text-[26px] leading-tight font-extrabold tracking-tight tabular-nums sm:text-[30px] ${revealValueClass}`}
                  >
                    {showNetWorthValues ? (
                      <AnimatedMoneyValue
                        value={metrics.absoluteNetWorth}
                        currency={currency}
                        durationMs={800}
                        variant="netWorth"
                      />
                    ) : (
                      <span>{currency} •••,•••</span>
                    )}
                  </div>
                  {showNetWorthValues && trendPct !== null && (
                    <button
                      type="button"
                      aria-label={t.dashboard.netWorthTrendAria}
                      aria-expanded={showNetWorthTrendNote}
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowNetWorthTrendNote((prev) => !prev);
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                      }}
                      className="-m-1.5 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg p-1.5 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                    >
                      <span
                        className={`inline-flex h-5 w-5 items-center justify-center rounded-md text-[10px] leading-none transition-colors ${
                          isTrendPositive
                            ? showNetWorthTrendNote
                              ? 'bg-emerald-300/35 text-emerald-100 ring-1 ring-emerald-200/60'
                              : 'bg-white/15 text-emerald-200 hover:bg-white/25'
                            : showNetWorthTrendNote
                            ? 'bg-rose-400/35 text-rose-100 ring-1 ring-rose-300/60'
                            : 'bg-rose-400/20 text-rose-200 hover:bg-rose-400/30'
                        }`}
                      >
                        {isTrendPositive ? '▲' : '▼'}
                      </span>
                    </button>
                  )}
                </div>

                {/* Card Footer: Clean 3-Column Info Strip (Wallet | Saving/Invest | Liabilities) */}
                <div className="grid grid-cols-3 divide-x divide-white/12 overflow-hidden rounded-2xl border border-white/15 bg-white/[0.09]">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isHiddenMode && isNetWorthMasked) {
                        handleRevealNetWorth();
                        return;
                      }
                      onOpenDrilldown('netWorth', 'wallets', 'all');
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="flex min-w-0 cursor-pointer flex-col items-start px-2.5 py-2 text-left transition-colors hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60 sm:px-3"
                  >
                    <span className="w-full truncate text-[10px] font-semibold leading-tight text-emerald-100/80 sm:text-[11px]">
                      {t.dashboard.netWorthColWallet}
                    </span>
                    <span
                      className={`font-mono-num mt-0.5 w-full truncate text-xs font-extrabold leading-tight tabular-nums text-white sm:text-[13px] ${revealValueClass}`}
                    >
                      {showNetWorthValues
                        ? formatMoney(metrics.availableCashBalance, currency)
                        : `${currency} ••••`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isHiddenMode && isNetWorthMasked) {
                        handleRevealNetWorth();
                        return;
                      }
                      onOpenDrilldown('netWorth', 'savings', 'all');
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="flex min-w-0 cursor-pointer flex-col items-start px-2.5 py-2 text-left transition-colors hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60 sm:px-3"
                  >
                    <span className="w-full truncate text-[10px] font-semibold leading-tight text-emerald-100/80 sm:text-[11px]">
                      {t.dashboard.netWorthColSavingInvest}
                    </span>
                    <span
                      className={`font-mono-num mt-0.5 w-full truncate text-xs font-extrabold leading-tight tabular-nums text-white sm:text-[13px] ${revealValueClass}`}
                    >
                      {showNetWorthValues
                        ? formatMoney(metrics.totalSavings, currency)
                        : `${currency} ••••`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isHiddenMode && isNetWorthMasked) {
                        handleRevealNetWorth();
                        return;
                      }
                      onOpenDrilldown('netWorth', 'liabilities', 'all');
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="flex min-w-0 cursor-pointer flex-col items-start px-2.5 py-2 text-left transition-colors hover:bg-white/10 active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60 sm:px-3"
                  >
                    <span className="w-full truncate text-[10px] font-semibold leading-tight text-rose-100/85 sm:text-[11px]">
                      {t.dashboard.netWorthColLiabilities}
                    </span>
                    <span
                      className={`font-mono-num mt-0.5 w-full truncate text-xs font-extrabold leading-tight tabular-nums sm:text-[13px] ${revealValueClass} ${
                        showNetWorthValues && metrics.dispBorrow > 0
                          ? 'text-rose-200'
                          : 'text-white'
                      }`}
                    >
                      {showNetWorthValues
                        ? formatMoney(metrics.dispBorrow, currency)
                        : `${currency} ••••`}
                    </span>
                  </button>
                </div>
              </div>

              {/* Text-Free Edge-Framed Six-Season Privacy Overlay (only in Season Theme mode) */}
              {shouldUseOverlay && (
                <NetWorthSeasonOverlay
                  season={currentSeason}
                  revealed={showNetWorthValues}
                  ariaLabel={t.dashboard.netWorthRevealAria}
                  onReveal={handleRevealNetWorth}
                />
              )}
            </div>

            {/* Auto-Dismissing Floating Formula Popup (5s) */}
            {showNetWorthValues && trendPct !== null && showNetWorthTrendNote && (
              <div
                role="status"
                aria-live="polite"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowNetWorthTrendNote(false);
                }}
                className="absolute top-[78px] right-3 left-3 z-30 cursor-pointer rounded-2xl border border-white/15 bg-slate-900/95 px-3.5 py-3 text-left text-white shadow-2xl shadow-slate-950/60 backdrop-blur-md sm:right-auto sm:left-5 sm:w-[310px]"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-bold tracking-tight text-white">
                    {t.dashboard.netWorthFormulaTitle}
                  </span>
                  <button
                    type="button"
                    aria-label={t.common.close}
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowNetWorthTrendNote(false);
                    }}
                    className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Assets */}
                <div className="space-y-1 text-[11px]">
                  <div className="flex items-center justify-between font-bold text-emerald-300">
                    <span>{t.dashboard.netWorthAssetsLabel}</span>
                    <span className="font-mono-num tabular-nums">
                      +{formatMoney(totalAssets, currency)}
                    </span>
                  </div>
                  <div className="space-y-0.5 pl-2.5 text-slate-300">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{t.dashboard.netWorthWalletsRow}</span>
                      <span className="font-mono-num shrink-0 tabular-nums text-slate-200">
                        {formatMoney(metrics.availableCashBalance, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{t.dashboard.netWorthSavingsRow}</span>
                      <span className="font-mono-num shrink-0 tabular-nums text-slate-200">
                        {formatMoney(metrics.totalSavings, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{t.dashboard.netWorthLentRow}</span>
                      <span className="font-mono-num shrink-0 tabular-nums text-slate-200">
                        {formatMoney(metrics.dispLend, currency)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Liabilities */}
                <div className="mt-2 space-y-1 border-t border-white/10 pt-2 text-[11px]">
                  <div className="flex items-center justify-between font-bold text-[#ff6b6b]">
                    <span>{t.dashboard.netWorthLiabilitiesLabel}</span>
                    <span className="font-mono-num tabular-nums">
                      -{formatMoney(totalLiabilities, currency)}
                    </span>
                  </div>
                  <div className="pl-2.5 text-slate-300">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{t.dashboard.netWorthBorrowedRow}</span>
                      <span className="font-mono-num shrink-0 tabular-nums text-slate-200">
                        {formatMoney(totalLiabilities, currency)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Monthly Trend Summary */}
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px]">
                  <span className="text-slate-300">
                    {t.dashboard.netWorthThisMonthPrefix}:{' '}
                    <span
                      className={`font-mono-num font-bold tabular-nums ${
                        isTrendPositive ? 'text-emerald-300' : 'text-[#ff6b6b]'
                      }`}
                    >
                      {isTrendPositive ? '▲' : '▼'} {formattedTrendPct} ({formattedTrendDelta})
                    </span>
                  </span>
                </div>
              </div>
            )}
          </div>
        );
      }

      case 'wallets':
        return (
          <SwipeableAccountStrip
            key="wallets"
            title={t.dashboard.wallets}
            icon={<Wallet className="h-4 w-4 shrink-0 text-[#16845B] dark:text-emerald-400" />}
          >
            {(wasDragging) => (
              <>
                {wallets.map((w) => {
                  const style = getCategoryStyle(categoryStyles, 'wal', w);
                  return (
                    <button
                      key={w}
                      type="button"
                      onClick={() => {
                        if (!wasDragging()) onOpenDrilldown('wallet', w, 'all');
                      }}
                      className="w-[calc((100%-16px)/3)] shrink-0 snap-start rounded-2xl border border-slate-200 bg-white p-2.5 text-left shadow-sm transition-colors hover:border-[#16845B]/50 sm:w-[calc((100%-24px)/3)] sm:p-4 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        <CategoryIconBadge style={style} size="xs" />
                        <span className="truncate text-[11px] font-bold text-slate-700 sm:text-xs dark:text-slate-200">
                          {w}
                        </span>
                      </div>
                      <div className="font-mono-num mt-1.5 truncate text-sm font-extrabold text-[#16845B] sm:mt-2 sm:text-base dark:text-emerald-400">
                        {formatMoney(walletBalances[w] || 0, currency)}
                      </div>
                    </button>
                  );
                })}
                {onAddAccount && !isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!wasDragging()) onAddAccount('wallet');
                    }}
                    aria-label={t.dashboard.addWallet}
                    className="flex w-[calc((100%-16px)/3)] shrink-0 snap-start cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-[#16845B]/45 bg-emerald-50/40 p-2.5 text-center transition-colors hover:border-[#16845B] hover:bg-emerald-50 sm:w-[calc((100%-24px)/3)] sm:gap-1.5 sm:p-4 dark:border-emerald-700/60 dark:bg-emerald-950/20 dark:hover:border-emerald-500 dark:hover:bg-emerald-950/40"
                  >
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 text-[#16845B] sm:h-7 sm:w-7 dark:bg-emerald-900/60 dark:text-emerald-300">
                      <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </span>
                    <span className="max-w-full truncate text-[11px] font-bold text-[#16845B] sm:text-xs dark:text-emerald-300">
                      {t.dashboard.addWallet}
                    </span>
                  </button>
                )}
              </>
            )}
          </SwipeableAccountStrip>
        );

      case 'savings':
        return (
          <SwipeableAccountStrip
            key="savings"
            title={t.dashboard.savingsInvestments}
            icon={<PiggyBank className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />}
          >
            {(wasDragging) => (
              <>
                {savingsList.map((s) => {
                  const style = getCategoryStyle(categoryStyles, 'sav', s);
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        if (!wasDragging()) onOpenDrilldown('savings', s, 'all');
                      }}
                      className="w-[calc((100%-16px)/3)] shrink-0 snap-start rounded-2xl border border-slate-200 bg-white p-2.5 text-left shadow-sm transition-colors hover:border-sky-500/50 sm:w-[calc((100%-24px)/3)] sm:p-4 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        <CategoryIconBadge style={style} size="xs" />
                        <span className="truncate text-[11px] font-bold text-slate-700 sm:text-xs dark:text-slate-200">
                          {s}
                        </span>
                      </div>
                      <div className="font-mono-num mt-1.5 truncate text-sm font-extrabold text-sky-700 sm:mt-2 sm:text-base dark:text-sky-400">
                        {formatMoney(walletBalances[s] || 0, currency)}
                      </div>
                    </button>
                  );
                })}
                {onAddAccount && !isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!wasDragging()) onAddAccount('savings');
                    }}
                    aria-label={t.dashboard.addSavingsAccount}
                    className="flex w-[calc((100%-16px)/3)] shrink-0 snap-start cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-sky-500/45 bg-sky-50/40 p-2.5 text-center transition-colors hover:border-sky-500 hover:bg-sky-50 sm:w-[calc((100%-24px)/3)] sm:gap-1.5 sm:p-4 dark:border-sky-700/60 dark:bg-sky-950/20 dark:hover:border-sky-500 dark:hover:bg-sky-950/40"
                  >
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-100 text-sky-700 sm:h-7 sm:w-7 dark:bg-sky-900/60 dark:text-sky-300">
                      <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </span>
                    <span className="max-w-full truncate text-[11px] font-bold text-sky-700 sm:text-xs dark:text-sky-300">
                      {t.dashboard.addSavingsAccount}
                    </span>
                  </button>
                )}
              </>
            )}
          </SwipeableAccountStrip>
        );

      case 'incExp': {
        const incExpPeriodContext: DrilldownPeriodContext = {
          periodLabel: incExpSummary.periodTitle,
          ...(sharedActivityFilter === 'monthly' ? { monthOffset: periodMonthOffset } : {}),
          ...(sharedActivityFilter === 'yearly' ? { yearOffset: periodYearOffset } : {}),
          ...(sharedActivityFilter === 'custom' ? { customOffset: periodCustomOffset } : {}),
        };
        const leftAmount =
          incExpSummary.totalIncome - incExpSummary.totalExpense - incExpSummary.depositTransfers;
        const isOver = leftAmount < 0;
        const isZeroIncome = incExpSummary.totalIncome <= 0;
        const ringAnimKey = `${sharedActivityFilter}-${periodMonthOffset}-${periodYearOffset}-${periodCustomOffset}-${incExpSummary.totalIncome}-${incExpSummary.totalExpense}-${incExpSummary.depositTransfers}`;

        return (
          <div
            key="incExp"
            onTouchStart={(e) => {
              handlePressStart('incExp', e.touches[0].clientX, e.touches[0].clientY);
              handleIncExpSwipeStart(e.touches[0].clientX, e.touches[0].clientY);
            }}
            onTouchMove={(e) => {
              handlePressMove(e.touches[0].clientX, e.touches[0].clientY);
              handleIncExpSwipeMove(e.touches[0].clientX, e.touches[0].clientY);
            }}
            onTouchEnd={() => {
              handlePressEnd();
              handleIncExpSwipeEnd();
            }}
            onTouchCancel={() => {
              handlePressEnd();
              handleIncExpSwipeEnd();
            }}
            onMouseDown={(e) => {
              if (e.button === 0) {
                handlePressStart('incExp', e.clientX, e.clientY);
                handleIncExpSwipeStart(e.clientX, e.clientY);
              }
            }}
            onMouseMove={(e) => {
              if (e.buttons === 1) {
                handlePressMove(e.clientX, e.clientY);
                handleIncExpSwipeMove(e.clientX, e.clientY);
              }
            }}
            onMouseUp={() => {
              handlePressEnd();
              handleIncExpSwipeEnd();
            }}
            onMouseLeave={() => {
              handlePressEnd();
              handleIncExpSwipeEnd();
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              handlePressEnd();
              onOpenFilterCard('incExp');
            }}
            className="select-none overflow-hidden rounded-[24px] border border-emerald-900/10 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div
              style={{
                transform: `translateX(${incExpSwipeX}px)`,
              }}
              className={!isSwipingIncExp ? 'transition-transform duration-200 ease-out' : ''}
            >
              {/* Header: Card Title & Period Filter Button */}
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="shrink-0 whitespace-nowrap text-[15px] font-extrabold text-slate-900 dark:text-slate-100">
                  {t.dashboard.incomeExpenseSummary}
                </h3>
                <button
                  type="button"
                  onTouchStart={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isLongPressRef.current || didIncExpSwipeRef.current) return;
                    onOpenFilterCard('incExp');
                  }}
                  aria-label={t.modals.selectTimePeriod}
                  title={t.modals.selectTimePeriod}
                  className="inline-flex min-h-[32px] min-w-0 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200 bg-[#F4FAF6] px-3 py-1 text-xs font-bold text-[#14532d] transition-colors hover:bg-emerald-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
                >
                  <span className="truncate">{incExpSummary.filterButtonLabel}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                </button>
              </div>

              {/* Left Circular Surplus/Over Ring + Right 4-Row Breakdown */}
              <div className="flex items-center gap-3.5 sm:gap-4">
                <SurplusProgressRing
                  leftAmount={leftAmount}
                  totalIncome={incExpSummary.totalIncome}
                  totalExpense={incExpSummary.totalExpense}
                  currency={currency}
                  leftLabel={t.dashboard.leftLabel}
                  overLabel={t.dashboard.overLabel}
                  animKey={ringAnimKey}
                />

                <div className="min-w-0 flex-1 space-y-1.5 text-[12.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isLongPressRef.current && !didIncExpSwipeRef.current) {
                        onOpenDrilldown('income', null, filters.incExp, incExpPeriodContext);
                      }
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-[#F4FAF6] dark:hover:bg-slate-800/70"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full bg-[#15803d] dark:bg-emerald-400"
                      />
                      <span className="truncate">{t.common.income}</span>
                    </span>
                    <span className="font-mono-num shrink-0 font-extrabold tabular-nums text-slate-800 dark:text-slate-100">
                      {formatMoney(incExpSummary.totalIncome, currency)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!isLongPressRef.current && !didIncExpSwipeRef.current) {
                        onOpenDrilldown('expense', null, filters.incExp, incExpPeriodContext);
                      }
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-rose-50/70 dark:hover:bg-slate-800/70"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full bg-rose-500 dark:bg-rose-400"
                      />
                      <span className="truncate">{t.common.expense}</span>
                    </span>
                    <span className="font-mono-num shrink-0 font-extrabold tabular-nums text-slate-800 dark:text-slate-100">
                      {formatMoney(incExpSummary.totalExpense, currency)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!isLongPressRef.current && !didIncExpSwipeRef.current) {
                        setQuickBalanceTab('savings');
                      }
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-1 py-0.5 text-left text-[11.5px] transition-colors hover:bg-sky-50/70 dark:hover:bg-slate-800/70"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-slate-500 dark:text-slate-400">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full bg-sky-500 dark:bg-sky-400"
                      />
                      <span className="truncate">{t.dashboard.depositTransfersLabel}</span>
                    </span>
                    <span className="font-mono-num shrink-0 text-[12px] font-bold tabular-nums text-slate-600 dark:text-slate-300">
                      {incExpSummary.depositTransfers > 0
                        ? `-${formatMoney(incExpSummary.depositTransfers, currency)}`
                        : formatMoney(0, currency)}
                    </span>
                  </button>

                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-1 pt-1.5 dark:border-slate-800">
                    <span
                      className={`font-bold ${
                        isOver
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-[#14532d] dark:text-emerald-300'
                      }`}
                    >
                      {isOver ? t.dashboard.overLabel : t.dashboard.leftLabel}
                    </span>
                    <span
                      className={`font-mono-num shrink-0 text-[14px] font-extrabold tabular-nums ${
                        isOver
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-[#15803d] dark:text-emerald-400'
                      }`}
                    >
                      {formatMoney(isOver ? Math.abs(leftAmount) : leftAmount, currency)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Zero-income note & + Add Income CTA */}
              {isZeroIncome && (
                <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                  <span className="text-[12px] font-medium text-slate-500 dark:text-slate-400">
                    {t.dashboard.noIncomeAddedNote}
                  </span>
                  {!isReadOnly && (
                    <button
                      type="button"
                      onTouchStart={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isLongPressRef.current || didIncExpSwipeRef.current) return;
                        onStartAddingIncome?.();
                      }}
                      className="shrink-0 cursor-pointer rounded-xl bg-[#15803d] px-3 py-1.5 text-[11.5px] font-bold text-white shadow-xs transition-colors hover:bg-[#14532d] active:scale-[0.98] dark:bg-emerald-600 dark:hover:bg-emerald-500"
                    >
                      {t.dashboard.nudgeAddIncomeBtn}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      }

      case 'lendBorrow':
        return (
          <div key="lendBorrow" className="grid grid-cols-2 gap-3">
            <div
              onClick={() => onOpenDrilldown('lend', null, 'all')}
              className="flex h-full cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white px-3.5 py-3 shadow-sm transition-transform active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="truncate text-xs font-bold text-blue-700 dark:text-blue-400">
                {t.dashboard.lentReceivable}
              </span>
              <div className="font-mono-num mt-1.5 truncate text-base font-extrabold leading-tight text-blue-700 sm:text-lg dark:text-blue-400">
                {formatMoney(metrics.dispLend, currency)}
              </div>
            </div>

            <div
              onClick={() => onOpenDrilldown('borrow', null, 'all')}
              className="flex h-full cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white px-3.5 py-3 shadow-sm transition-transform active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="truncate text-xs font-bold text-purple-700 dark:text-purple-400">
                {t.dashboard.borrowedPayable}
              </span>
              <div className="font-mono-num mt-1.5 truncate text-base font-extrabold leading-tight text-purple-700 sm:text-lg dark:text-purple-400">
                {formatMoney(metrics.dispBorrow, currency)}
              </div>
            </div>
          </div>
        );

      case 'budgetGoals': {
        const overallBudgetLeft = budgetSummary.totalLimit - budgetSummary.totalSpent;
        const budgetOverCount = budgetSummary.sortedGoals.filter((g) => g.isOver).length;
        const budgetIsOver = budgetSummary.totalPct > 100 || budgetOverCount > 0;
        const budgetIsNear = !budgetIsOver && budgetSummary.totalPct >= 80;

        const totalSavingLeft = Math.max(0, savingSummary.totalTarget - savingSummary.totalSaved);
        const remainingSavingGoalsCount = savingSummary.items.filter(
          (item) => !item.isFulfilled
        ).length;
        const allSavingsFulfilled =
          savingSummary.items.length > 0 && remainingSavingGoalsCount === 0;
        const clampedSavingPct = Math.min(100, Math.max(0, Math.round(savingSummary.totalPct)));
        const clampedBudgetPct = Math.min(100, Math.max(0, Math.round(budgetSummary.totalPct)));

        const now = new Date();
        const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        const todayPacePct = Math.min(100, Math.max(0, (now.getDate() / daysInMonth) * 100));

        const openSavingDetails = () => {
          if (onOpenGoalsOverview) {
            onOpenGoalsOverview('saving');
          } else {
            onOpenSavingGoalsModal();
          }
        };

        const openBudgetDetails = () => {
          if (onOpenGoalsOverview) {
            onOpenGoalsOverview('budget');
          } else {
            onOpenBudgetGoalsModal();
          }
        };

        const savingCardEntryClass = goalsCardsSettled
          ? ''
          : goalsCardsEntered
          ? 'animate-goal-card-1'
          : 'opacity-0 translate-y-[18px]';
        const budgetCardEntryClass = goalsCardsSettled
          ? ''
          : goalsCardsEntered
          ? 'animate-goal-card-2'
          : 'opacity-0 translate-y-[18px]';

        return (
          <div key="budgetGoals" ref={goalsCardRef}>
            {/* Side-by-Side Single-Row Total Cards: Savings | Budget */}
            <div className="grid grid-cols-2 items-stretch gap-2.5 sm:gap-3">
              {/* Left Card: Savings Goal Total Row */}
              <div
                role="button"
                tabIndex={0}
                onClick={openSavingDetails}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openSavingDetails();
                  }
                }}
                className={`${savingCardEntryClass} group flex min-w-0 cursor-pointer flex-col rounded-[22px] border border-emerald-900/10 bg-white p-3 text-left shadow-xs transition-all hover:border-emerald-300/80 hover:shadow-sm active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-700/70`}
              >
                {/* Header */}
                <div className="mb-2.5 flex items-center justify-between gap-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#dcfce7] text-[#15803d] dark:bg-emerald-950/75 dark:text-emerald-400">
                      <PiggyBank className="h-3.5 w-3.5" strokeWidth={2.2} />
                    </span>
                    <h3 className="truncate text-[12.5px] font-extrabold text-slate-900 dark:text-slate-100">
                      {t.dashboard.savingsShort}
                    </h3>
                  </div>

                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenSavingGoalsModal();
                      }}
                      className="shrink-0 cursor-pointer whitespace-nowrap rounded-lg border border-emerald-200 bg-[#F4FAF6] px-2 py-0.5 text-[10.5px] font-bold text-[#14532d] transition-all hover:bg-emerald-100 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
                    >
                      {t.dashboard.setBtnShort}
                    </button>
                  )}
                </div>

                {/* Single Total Row Box (same row style) */}
                <div className="flex flex-1 flex-col">
                  {savingSummary.items.length === 0 ? (
                    <div className="flex flex-1 min-h-[76px] items-center justify-center rounded-xl border border-dashed border-emerald-200/90 bg-[#F4FAF6] p-3 text-center text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                      {t.dashboard.noGoalsTapSet}
                    </div>
                  ) : (
                    <div className="flex flex-1 flex-col justify-between rounded-xl border border-emerald-900/5 bg-[#F4FAF6] p-2.5 transition-colors group-hover:border-emerald-300 group-hover:bg-emerald-100/60 dark:border-slate-800 dark:bg-slate-950/60 dark:group-hover:border-emerald-700/70 dark:group-hover:bg-emerald-950/30">
                      {/* 1. Saved / Total */}
                      <div className="font-mono-num flex flex-wrap items-baseline gap-x-1 tabular-nums">
                        <span className="text-[13px] font-extrabold text-slate-900 dark:text-slate-100">
                          {formatMoney(savingSummary.totalSaved, currency)}
                        </span>
                        <span className="truncate text-[10.5px] font-semibold text-slate-400 dark:text-slate-500">
                          /{formatMoney(savingSummary.totalTarget, currency)}
                        </span>
                      </div>

                      {/* 2. Remaining + % */}
                      <div className="font-mono-num mt-1.5 flex items-center justify-between gap-1 text-[10.5px] font-semibold tabular-nums">
                        <span
                          className={`truncate ${
                            allSavingsFulfilled
                              ? 'text-[#15803d] dark:text-emerald-400'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {allSavingsFulfilled
                            ? t.dashboard.goalDoneShort
                            : `${t.dashboard.leftLabel} ${formatMoney(totalSavingLeft, currency)}`}
                        </span>
                        <span className="shrink-0 font-bold text-[#15803d] dark:text-emerald-400">
                          {Math.round(savingSummary.totalPct)}%
                        </span>
                      </div>

                      {/* 3. Progress Bar */}
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={`${
                            savingBarRevealed ? 'goal-bar-fill' : 'transition-none'
                          } h-full rounded-full bg-[#15803d] dark:bg-emerald-500`}
                          style={{ width: `${savingBarRevealed ? clampedSavingPct : 0}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer: Remaining goals count + Details */}
                <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-dashed border-slate-100 pt-2 dark:border-slate-800">
                  <span
                    className={`truncate text-[10.5px] font-bold ${
                      allSavingsFulfilled
                        ? 'text-[#15803d] dark:text-emerald-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {savingSummary.items.length === 0
                      ? `0 ${t.dashboard.goalsLeftCount}`
                      : allSavingsFulfilled
                      ? t.dashboard.allGoalsReached
                      : `${remainingSavingGoalsCount} ${t.dashboard.goalsLeftCount}`}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openSavingDetails();
                    }}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-md px-1 py-0.5 text-[10.5px] font-bold text-[#14532d] transition-colors hover:bg-emerald-50 group-hover:text-[#15803d] dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                  >
                    <span>{t.dashboard.detailsBtn}</span>
                    <ChevronRight className="h-3 w-3 shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </button>
                </div>
              </div>

              {/* Right Card: Monthly Budget Total Row */}
              <div
                id="budget-card-section"
                role="button"
                tabIndex={0}
                onClick={openBudgetDetails}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBudgetDetails();
                  }
                }}
                className={`${budgetCardEntryClass} group flex min-w-0 cursor-pointer flex-col rounded-[22px] border border-emerald-900/10 bg-white p-3 text-left shadow-xs transition-all hover:border-emerald-300/80 hover:shadow-sm active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-700/70`}
              >
                {/* Header */}
                <div className="mb-2.5 flex items-center justify-between gap-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#dcfce7] text-[#15803d] dark:bg-emerald-950/75 dark:text-emerald-400">
                      <Target className="h-3.5 w-3.5" strokeWidth={2.2} />
                    </span>
                    <h3 className="truncate text-[12.5px] font-extrabold text-slate-900 dark:text-slate-100">
                      {t.dashboard.budgetCompactTitle}
                    </h3>
                  </div>

                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenBudgetGoalsModal();
                      }}
                      className="shrink-0 cursor-pointer whitespace-nowrap rounded-lg border border-emerald-200 bg-[#F4FAF6] px-2 py-0.5 text-[10.5px] font-bold text-[#14532d] transition-all hover:bg-emerald-100 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
                    >
                      {t.dashboard.setBtnShort}
                    </button>
                  )}
                </div>

                {/* Single Total Row Box (same row style) */}
                <div className="flex flex-1 flex-col">
                  {budgetSummary.sortedGoals.length === 0 ? (
                    <div className="flex flex-1 min-h-[76px] items-center justify-center rounded-xl border border-dashed border-emerald-200/90 bg-[#F4FAF6] p-3 text-center text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                      {t.dashboard.noBudgetsTapSet}
                    </div>
                  ) : (
                    <div
                      className={`flex flex-1 flex-col justify-between rounded-xl border p-2.5 transition-colors ${
                        budgetIsOver
                          ? 'border-rose-200/80 bg-rose-50/70 group-hover:bg-rose-100/60 dark:border-rose-900/60 dark:bg-rose-950/30 dark:group-hover:bg-rose-950/50'
                          : 'border-emerald-900/5 bg-[#F4FAF6] group-hover:border-emerald-300 group-hover:bg-emerald-100/60 dark:border-slate-800 dark:bg-slate-950/60 dark:group-hover:border-emerald-700/70 dark:group-hover:bg-emerald-950/30'
                      }`}
                    >
                      {/* 1. Spent / Total Limit */}
                      <div className="font-mono-num flex flex-wrap items-baseline gap-x-1 tabular-nums">
                        <span className="text-[13px] font-extrabold text-slate-900 dark:text-slate-100">
                          {formatMoney(budgetSummary.totalSpent, currency)}
                        </span>
                        <span className="truncate text-[10.5px] font-semibold text-slate-400 dark:text-slate-500">
                          /{formatMoney(budgetSummary.totalLimit, currency)}
                        </span>
                      </div>

                      {/* 2. Remaining / Over + % */}
                      <div className="font-mono-num mt-1.5 flex items-center justify-between gap-1 text-[10.5px] font-semibold tabular-nums">
                        <span
                          className={`truncate ${
                            overallBudgetLeft < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {overallBudgetLeft < 0
                            ? `${t.dashboard.budgetOverBadge} ${formatMoney(
                                Math.abs(overallBudgetLeft),
                                currency
                              )}`
                            : `${t.dashboard.leftLabel} ${formatMoney(overallBudgetLeft, currency)}`}
                        </span>
                        <span
                          className={`shrink-0 font-bold ${
                            budgetIsOver
                              ? 'text-rose-600 dark:text-rose-400'
                              : budgetIsNear
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-[#15803d] dark:text-emerald-400'
                          }`}
                        >
                          {Math.round(budgetSummary.totalPct)}%
                        </span>
                      </div>

                      {/* 3. Progress Bar */}
                      <div className="relative mt-2 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={`${
                            budgetBarRevealed ? 'goal-bar-fill' : 'transition-none'
                          } h-full rounded-full ${
                            budgetIsOver
                              ? 'bg-rose-500 dark:bg-rose-500'
                              : budgetIsNear
                              ? 'bg-amber-500 dark:bg-amber-400'
                              : 'bg-[#15803d] dark:bg-emerald-500'
                          }`}
                          style={{ width: `${budgetBarRevealed ? clampedBudgetPct : 0}%` }}
                        />
                        <span
                          aria-hidden="true"
                          style={{ left: `${todayPacePct}%` }}
                          className="pointer-events-none absolute -top-[2px] h-2.5 w-[2px] -translate-x-1/2 rounded-full bg-slate-700/60 dark:bg-slate-300/70"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer: Status count + Details */}
                <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-dashed border-slate-100 pt-2 dark:border-slate-800">
                  <span
                    className={`truncate text-[10.5px] font-bold ${
                      budgetOverCount > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {budgetSummary.sortedGoals.length === 0
                      ? `${t.dashboard.leftLabel} ${formatMoney(0, currency)}`
                      : budgetOverCount > 0
                      ? `${budgetOverCount} ${t.dashboard.overLimitCount}`
                      : `${budgetSummary.sortedGoals.length} ${t.dashboard.onTrackCount}`}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openBudgetDetails();
                    }}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-md px-1 py-0.5 text-[10.5px] font-bold text-[#14532d] transition-colors hover:bg-emerald-50 group-hover:text-[#15803d] dark:text-emerald-300 dark:hover:bg-emerald-950/60"
                  >
                    <span>{t.dashboard.detailsBtn}</span>
                    <ChevronRight className="h-3 w-3 shrink-0 transition-transform group-hover:translate-x-0.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      }

      case 'categoryPieChart': {
        const isExpensePie = pieView === 'expense';
        const activeItems = isExpensePie
          ? pieReportData.sortedExpenses
          : pieReportData.sortedIncomes;
        const activeTotal = isExpensePie ? pieReportData.totalExpense : pieReportData.totalIncome;
        const styleKind = isExpensePie ? 'exp' : 'inc';
        const activeChartCategory = isExpensePie
          ? activeExpenseChartCategory
          : activeIncomeChartCategory;
        const setActiveChartCategory = isExpensePie
          ? setActiveExpenseChartCategory
          : setActiveIncomeChartCategory;

        return (
          <div
            key="categoryPieChart"
            onTouchStart={(e) => {
              handlePressStart('categoryPieChart', e.touches[0].clientX, e.touches[0].clientY);
              handlePieSwipeStart(e.touches[0].clientX, e.touches[0].clientY);
            }}
            onTouchMove={(e) => {
              handlePressMove(e.touches[0].clientX, e.touches[0].clientY);
              handlePieSwipeMove(e.touches[0].clientX, e.touches[0].clientY);
            }}
            onTouchEnd={() => {
              handlePressEnd();
              handlePieSwipeEnd();
            }}
            onTouchCancel={() => {
              handlePressEnd();
              handlePieSwipeEnd();
            }}
            onMouseDown={(e) => {
              if (e.button === 0) {
                handlePressStart('categoryPieChart', e.clientX, e.clientY);
                handlePieSwipeStart(e.clientX, e.clientY);
              }
            }}
            onMouseMove={(e) => {
              if (e.buttons === 1) {
                handlePressMove(e.clientX, e.clientY);
                handlePieSwipeMove(e.clientX, e.clientY);
              }
            }}
            onMouseUp={() => {
              handlePressEnd();
              handlePieSwipeEnd();
            }}
            onMouseLeave={() => {
              handlePressEnd();
              handlePieSwipeEnd();
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              handlePressEnd();
              onOpenFilterCard('categoryPieChart');
            }}
            className={`select-none overflow-hidden rounded-2xl border shadow-sm transition-colors duration-200 ${
              isExpensePie
                ? 'border-rose-200/75 bg-rose-50/45 dark:border-rose-900/40 dark:bg-rose-950/20'
                : 'border-emerald-200/75 bg-emerald-50/45 dark:border-emerald-900/40 dark:bg-emerald-950/20'
            }`}
          >
            <div
              style={{
                transform: `translateX(${pieSwipeX}px)`,
              }}
              className={!isSwipingPie ? 'transition-transform duration-200 ease-out' : ''}
            >
              {/* Header: Title + Period Filter & Top-Right Expense/Income Switch Icon */}
              <div
                className={`flex items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-5 ${
                  isExpensePie
                    ? 'border-rose-200/60 dark:border-rose-900/35'
                    : 'border-emerald-200/60 dark:border-emerald-900/35'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <h3 className="shrink-0 whitespace-nowrap text-[13px] font-bold text-[#102A43] sm:text-sm dark:text-slate-100">
                    {isExpensePie ? t.dashboard.expenseByCategory : t.dashboard.incomeByCategory}
                  </h3>
                  <span aria-hidden="true" className="shrink-0 text-xs text-slate-300 dark:text-slate-600">
                    ·
                  </span>
                  {primaryFilterCard === 'categoryPieChart' ? (
                    <button
                      type="button"
                      onTouchStart={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isLongPressRef.current || didPieSwipeRef.current) return;
                        onOpenFilterCard('incExp');
                      }}
                      aria-label={t.modals.selectTimePeriod}
                      title={t.modals.selectTimePeriod}
                      className="inline-flex min-h-[30px] min-w-0 cursor-pointer items-center gap-0.5 rounded-lg px-1.5 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-white/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-200"
                    >
                      <span className="truncate">{pieReportData.filterButtonLabel}</span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onTouchStart={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isLongPressRef.current || didPieSwipeRef.current) return;
                        onOpenFilterCard('incExp');
                      }}
                      aria-label={t.modals.selectTimePeriod}
                      title={t.modals.selectTimePeriod}
                      className="min-w-0 cursor-pointer truncate rounded-md px-1 py-0.5 text-xs font-medium text-slate-400 transition-colors hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] dark:text-slate-500 dark:hover:text-slate-300"
                    >
                      {pieReportData.filterButtonLabel}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onTouchStart={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isLongPressRef.current || didPieSwipeRef.current) return;
                    setPieView((prev) => (prev === 'expense' ? 'income' : 'expense'));
                    setActiveExpenseChartCategory(null);
                    setActiveIncomeChartCategory(null);
                  }}
                  aria-label={
                    isExpensePie ? t.dashboard.switchToIncome : t.dashboard.switchToExpense
                  }
                  title={isExpensePie ? t.dashboard.switchToIncome : t.dashboard.switchToExpense}
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200/80 bg-white/75 transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] active:scale-95 dark:border-slate-700/80 dark:bg-slate-800/70 dark:hover:bg-slate-800"
                >
                  {isExpensePie ? (
                    <TrendingDown className="h-4 w-4 text-[#D94848] dark:text-rose-400" />
                  ) : (
                    <TrendingUp className="h-4 w-4 text-[#16845B] dark:text-emerald-400" />
                  )}
                </button>
              </div>

              {/* Active Pie Chart + Dual-Click Legend */}
              <div className="p-4 sm:p-5">
                {activeItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-6 text-center">
                    <div
                      className={`mb-2.5 flex h-11 w-11 items-center justify-center rounded-full ${
                        isExpensePie
                          ? 'bg-rose-100/75 text-rose-400 dark:bg-rose-950/50 dark:text-rose-400/70'
                          : 'bg-emerald-100/75 text-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-400/70'
                      }`}
                    >
                      <PieChart className="h-5 w-5" />
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isExpensePie
                        ? t.dashboard.noExpensesRecorded
                        : t.dashboard.noIncomeRecorded}
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
                    <CategoryPieChart
                      items={activeItems}
                      total={activeTotal}
                      palette={isExpensePie ? EXPENSE_CHART_COLORS : INCOME_CHART_COLORS}
                      colorMap={Object.fromEntries(
                        activeItems.map(([cat]) => [
                          cat,
                          getCategoryStyle(categoryStyles, styleKind, cat).color,
                        ])
                      )}
                      currency={currency}
                      totalLabel={
                        isExpensePie
                          ? t.dashboard.totalExpenseLabel
                          : t.dashboard.totalIncomeLabel
                      }
                      activeCategory={activeChartCategory}
                      onSelectCategory={(cat) => {
                        if (!isLongPressRef.current) setActiveChartCategory(cat);
                      }}
                      didSwipeRef={didPieSwipeRef}
                      onEnteredView={() => setPieRevealed(true)}
                    />

                    <div className="w-full min-w-0 flex-1 space-y-2">
                      {(pieLegendExpanded ? activeItems : activeItems.slice(0, 6)).map(
                        ([cat, amount], idx) => {
                          const catStyle = getCategoryStyle(categoryStyles, styleKind, cat);
                          const pctNum = activeTotal > 0 ? (amount / activeTotal) * 100 : 0;
                          const pct = pctNum.toFixed(1);
                          const isHighlighted = activeChartCategory === cat;
                          return (
                            <button
                              key={cat}
                              type="button"
                              onMouseEnter={() => setActiveChartCategory(cat)}
                              onMouseLeave={() => setActiveChartCategory(null)}
                              onClick={() => {
                                if (didPieSwipeRef.current || isLongPressRef.current) return;
                                openCategoryDrilldown(pieView, cat);
                              }}
                              className={`group flex min-h-[44px] w-full cursor-pointer flex-col justify-center gap-1 rounded-xl border px-3 py-2 text-left text-xs transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] ${
                                isHighlighted
                                  ? 'border-slate-300 bg-white/95 shadow-xs dark:border-slate-700 dark:bg-slate-800/95'
                                  : 'border-slate-200/85 bg-white/75 hover:border-slate-300/90 hover:bg-white dark:border-slate-800/90 dark:bg-slate-900/65 dark:hover:border-slate-700 dark:hover:bg-slate-800/65'
                              }`}
                            >
                              <div className="flex w-full items-center justify-between gap-2">
                                <span className="flex min-w-0 items-center gap-2">
                                  <CategoryIconBadge style={catStyle} size="xs" />
                                  <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                                    {cat}
                                  </span>
                                </span>
                                <span className="font-mono-num shrink-0 font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                                  {formatMoney(amount, currency)}{' '}
                                  <span className="text-[11px] font-bold text-slate-400 dark:text-slate-400">
                                    ({pct}%)
                                  </span>
                                </span>
                              </div>
                              <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800/80">
                                <div
                                  key={`${pieView}-${periodMonthOffset}-${periodYearOffset}-${periodCustomOffset}-${cat}-${pieRevealed ? '1' : '0'}`}
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    pieRevealed ? 'animate-share-bar' : 'origin-left scale-x-0'
                                  }`}
                                  style={{
                                    width: `${Math.max(3, Math.min(100, pctNum))}%`,
                                    backgroundColor: catStyle.color,
                                    animationDelay: pieRevealed
                                      ? `${Math.min(idx, 5) * 55}ms`
                                      : undefined,
                                  }}
                                />
                              </div>
                            </button>
                          );
                        }
                      )}

                      {activeItems.length > 6 && (
                        <button
                          type="button"
                          onTouchStart={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPieLegendExpanded((prev) => !prev);
                          }}
                          className="mt-1 flex w-full cursor-pointer items-center justify-center rounded-lg py-1.5 text-xs font-semibold text-slate-500 transition-colors hover:bg-white/70 hover:text-[#102A43] dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
                        >
                          {pieLegendExpanded
                            ? t.dashboard.showLessCategories
                            : t.dashboard.showMoreCategories.replace(
                                '{count}',
                                String(activeItems.length - 6)
                              )}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {canSwipePeriod && (
                  <p className="mt-3 border-t border-slate-200/60 pt-2.5 text-[11px] text-slate-400 dark:border-slate-800/70 dark:text-slate-500">
                    {t.dashboard.swipePrevNextPeriod}
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      }

      case 'transactions':
        return (
          <div
            key="transactions"
            id="recent-transactions-section"
            onTouchStart={(e) => handleTxSwipeStart(e.touches[0].clientX, e.touches[0].clientY)}
            onTouchMove={(e) => handleTxSwipeMove(e.touches[0].clientX, e.touches[0].clientY)}
            onTouchEnd={handleTxSwipeEnd}
            onTouchCancel={handleTxSwipeEnd}
            onMouseDown={(e) => {
              if (e.button === 0) handleTxSwipeStart(e.clientX, e.clientY);
            }}
            onMouseMove={(e) => {
              if (e.buttons === 1) handleTxSwipeMove(e.clientX, e.clientY);
            }}
            onMouseUp={handleTxSwipeEnd}
            onMouseLeave={handleTxSwipeEnd}
            className="scroll-mt-20 space-y-3"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-1.5">
                <h3 className="shrink-0 whitespace-nowrap text-sm font-bold text-[#102A43] dark:text-slate-100">
                  {t.dashboard.recentTransactions} ({filteredTransactions.length})
                </h3>
                <span aria-hidden="true" className="shrink-0 text-xs text-slate-300 dark:text-slate-600">
                  ·
                </span>
                {primaryFilterCard === 'transactions' ? (
                  <button
                    type="button"
                    onTouchStart={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (didTxSwipeRef.current) return;
                      onOpenFilterCard('incExp');
                    }}
                    aria-label={t.modals.selectTimePeriod}
                    title={t.modals.selectTimePeriod}
                    className="inline-flex min-h-[30px] min-w-0 cursor-pointer items-center gap-0.5 rounded-lg px-1.5 py-1 text-xs font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#102A43] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <span className="truncate">{txPeriodData.filterButtonLabel}</span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onTouchStart={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (didTxSwipeRef.current) return;
                      onOpenFilterCard('incExp');
                    }}
                    aria-label={t.modals.selectTimePeriod}
                    title={t.modals.selectTimePeriod}
                    className="min-w-0 cursor-pointer truncate rounded-md px-1 py-0.5 text-xs font-medium text-slate-400 transition-colors hover:text-[#102A43] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16845B] dark:text-slate-500 dark:hover:text-slate-300"
                  >
                    {txPeriodData.filterButtonLabel}
                  </button>
                )}
              </div>
              <div
                className="relative w-full sm:w-64"
                onTouchStart={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  placeholder={t.dashboard.searchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-[#102A43] focus:border-[#16845B] focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="overflow-hidden">
              <div
                style={{
                  transform: `translateX(${txSwipeX}px)`,
                }}
                className={!isSwipingTx ? 'transition-transform duration-200 ease-out' : ''}
              >
                {filteredTransactions.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center select-none dark:border-slate-800 dark:bg-slate-900/60">
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      {transactions.length === 0
                        ? t.dashboard.noTransactionsYet
                        : searchQuery.trim()
                        ? t.dashboard.noTransactionsMatch
                        : `${t.dashboard.noTxInPeriod} ${txPeriodData.periodTitle}`}
                    </p>
                    {transactions.length === 0 && (
                      <button
                        type="button"
                        onClick={onStartAddingTx}
                        className="mt-3 rounded-xl bg-[#16845B] px-4 py-2 text-xs font-bold text-white hover:bg-[#126B4A]"
                      >
                        {t.dashboard.addFirstTransaction}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredTransactions.map((tx) => (
                      <SwipeableTransaction
                        key={tx.id}
                        tx={tx}
                        currency={currency}
                        categoryStyles={categoryStyles}
                        isOpen={openTxId === tx.id}
                        onToggleOpen={setOpenTxId}
                        onDelete={onDeleteTx}
                        onEdit={onEditTx}
                        onResolveDebt={onResolveDebt}
                        onInspectDebt={onInspectDebt}
                        isSwipeBlocked={() => didTxSwipeRef.current}
                        isHighlighted={highlightedTxId === tx.id}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            {canSwipePeriod && (
              <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span>{t.dashboard.swipePrevNextPeriod}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={t.common.previousMonth}
                    onClick={() => stepSharedPeriod(-1)}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-[#102A43] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={t.common.nextMonth}
                    onClick={() => stepSharedPeriod(1)}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-[#102A43] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        );
    }
  };

  const renderPriorityNudgePanel = () => {
    if (!showPriorityNudgeCard) return null;

    const hasOverBudget = budgetSummary.sortedGoals.some((g) => g.isOver);
    const hasGoals = savingGoals.length > 0;
    const hasBudgets = budgetGoals.length > 0;

    let priority: 1 | 2 | 3 | 4 = 4;
    if (todayExpensesCount === 0) priority = 1;
    else if (!hasGoals || !hasBudgets) priority = 2;
    else if (currentMonthSavedTotal <= 0 || hasOverBudget) priority = 3;
    else priority = 4;

    let tagText = t.dashboard.nudgeP4Tag;
    let tagPillClass =
      'border-emerald-200 bg-white text-[#15803d] dark:border-emerald-800/70 dark:bg-slate-900 dark:text-emerald-300';
    let innerPanelClass =
      'border-emerald-200/80 bg-[#F4FAF6] dark:border-emerald-900/50 dark:bg-emerald-950/30';
    let countdownBarClass = 'bg-[#15803d]/35 dark:bg-emerald-400/40';
    let headline = t.dashboard.nudgeP4Head;
    let desc = t.dashboard.nudgeP4Desc;
    let actionContent: React.ReactNode = (
      <div className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#15803d] dark:text-emerald-400">
        <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.6]" />
        <span>{t.dashboard.nudgeP4Foot}</span>
      </div>
    );

    if (priority === 1) {
      tagText = t.dashboard.nudgeP1Tag;
      headline = t.dashboard.nudgeP1Head;
      desc = t.dashboard.nudgeP1Desc;
      actionContent = !isReadOnly ? (
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              hasAutoCollapsedLaunchNudge = true;
              setIsNudgeAutoTimerActive(false);
              if (onStartAddingIncome) onStartAddingIncome();
              else onStartAddingTx();
            }}
            className="min-h-[38px] cursor-pointer rounded-[13px] border border-emerald-200/90 bg-white px-3 py-1.5 text-[12.5px] font-bold text-[#14532d] shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition-colors hover:bg-emerald-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:border-emerald-800/70 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
          >
            {t.dashboard.nudgeAddIncomeBtn}
          </button>
          <button
            type="button"
            onClick={() => {
              hasAutoCollapsedLaunchNudge = true;
              setIsNudgeAutoTimerActive(false);
              if (onStartAddingExpense) onStartAddingExpense();
              else onStartAddingTx();
            }}
            className="min-h-[38px] cursor-pointer rounded-[13px] bg-[#15803d] px-3 py-1.5 text-[12.5px] font-bold text-white shadow-xs transition-colors hover:bg-[#14532d] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            {t.dashboard.nudgeAddExpenseBtn}
          </button>
        </div>
      ) : null;
    } else if (priority === 2) {
      const missingGoal = !hasGoals;
      tagText = t.dashboard.nudgeP2Tag;
      headline = missingGoal ? t.dashboard.nudgeP2GoalHead : t.dashboard.nudgeP2BudgetHead;
      desc = missingGoal ? t.dashboard.nudgeP2GoalDesc : t.dashboard.nudgeP2BudgetDesc;
      actionContent = !isReadOnly ? (
        <button
          type="button"
          onClick={() => {
            hasAutoCollapsedLaunchNudge = true;
            setIsNudgeAutoTimerActive(false);
            if (missingGoal) onOpenSavingGoalsModal();
            else onOpenBudgetGoalsModal();
          }}
          className="min-h-[38px] w-full cursor-pointer rounded-[13px] bg-[#15803d] px-4 py-1.5 text-[12.5px] font-bold text-white shadow-xs transition-colors hover:bg-[#14532d] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:bg-emerald-600 dark:hover:bg-emerald-500"
        >
          {missingGoal ? t.dashboard.nudgeCreateGoalBtn : t.dashboard.nudgeSetBudgetBtn}
        </button>
      ) : null;
    } else if (priority === 3) {
      const showZeroSaving = currentMonthSavedTotal <= 0;
      tagText = showZeroSaving ? t.dashboard.nudgeP3Tag : t.dashboard.nudgeP3OverTag;
      if (!showZeroSaving) {
        tagPillClass =
          'border-amber-200 bg-white text-amber-700 dark:border-amber-800/70 dark:bg-slate-900 dark:text-amber-300';
        innerPanelClass =
          'border-amber-200/90 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/30';
        countdownBarClass = 'bg-amber-600/35 dark:bg-amber-400/40';
      }
      headline = showZeroSaving ? t.dashboard.nudgeP3SaveHead : t.dashboard.nudgeP3OverHead;
      desc = showZeroSaving ? t.dashboard.nudgeP3SaveDesc : t.dashboard.nudgeP3OverDesc;
      const topGoal = savingSummary.items[0]?.goal;
      actionContent = showZeroSaving ? (
        !isReadOnly ? (
          <button
            type="button"
            onClick={() => {
              hasAutoCollapsedLaunchNudge = true;
              setIsNudgeAutoTimerActive(false);
              if (onQuickAddSaving) {
                onQuickAddSaving(topGoal?.account || savingsList[0], topGoal?.title);
              } else {
                onOpenSavingGoalsModal();
              }
            }}
            className="min-h-[38px] w-full cursor-pointer rounded-[13px] bg-[#15803d] px-4 py-1.5 text-[12.5px] font-bold text-white shadow-xs transition-colors hover:bg-[#14532d] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            {t.dashboard.nudgeAddSavingBtn}
          </button>
        ) : null
      ) : (
        <button
          type="button"
          onClick={() => {
            hasAutoCollapsedLaunchNudge = true;
            setIsNudgeAutoTimerActive(false);
            const el = document.getElementById('budget-card-section');
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } else if (onOpenGoalsOverview) {
              onOpenGoalsOverview('budget');
            }
          }}
          className="min-h-[38px] w-full cursor-pointer rounded-[13px] bg-amber-700 px-4 py-1.5 text-[12.5px] font-bold text-white shadow-xs transition-colors hover:bg-amber-800 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 dark:bg-amber-600 dark:hover:bg-amber-500"
        >
          {t.dashboard.nudgeViewBudgetBtn}
        </button>
      );
    }

    return (
      <div
        aria-hidden={!isNudgeExpanded}
        className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isNudgeExpanded ? 'grid-rows-[1fr] opacity-100' : 'pointer-events-none grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          <div
            aria-label={headline}
            onMouseEnter={() => {
              if (isNudgeAutoTimerActive) setIsNudgePaused(true);
            }}
            onMouseLeave={() => {
              if (isNudgeAutoTimerActive) setIsNudgePaused(false);
            }}
            onTouchStart={() => {
              if (isNudgeAutoTimerActive) {
                hasAutoCollapsedLaunchNudge = true;
                setIsNudgeAutoTimerActive(false);
              }
            }}
            className={`relative mt-3 overflow-hidden rounded-[18px] border p-3 ${innerPanelClass}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${tagPillClass}`}
              >
                {tagText}
              </span>
              <h2 className="min-w-0 truncate text-right text-[13.5px] font-extrabold leading-snug text-slate-900 dark:text-slate-100">
                {headline}
              </h2>
            </div>
            <p className="mt-1.5 text-[12px] font-medium leading-snug text-slate-600 dark:text-slate-300">
              {desc}
            </p>
            {actionContent && <div className="mt-2.5">{actionContent}</div>}
            {isNudgeAutoTimerActive && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] overflow-hidden bg-transparent"
              >
                <div
                  className={`nudge-countdown-bar h-full w-full ${countdownBarClass}`}
                  style={{ animationPlayState: isNudgePaused ? 'paused' : 'running' }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4 sm:space-y-5">
      {/* Unified Compact Greeting + Auto-Collapsing Priority Nudge Card (auto-dismisses 1 min after app launch) */}
      {showPriorityNudgeCard && !isGreetingDismissed && (
        <div
          className={`grid transition-[grid-template-rows,opacity,margin] duration-[380ms] ease-out ${
            isGreetingClosing
              ? 'pointer-events-none -mb-4 grid-rows-[0fr] opacity-0 sm:-mb-5'
              : 'grid-rows-[1fr] opacity-100'
          }`}
        >
          <div className={isGreetingClosing ? 'min-h-0 overflow-hidden' : 'min-h-0'}>
            <section className="rounded-[24px] border border-emerald-900/10 bg-white px-4 py-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h1 className="text-[19px] font-extrabold leading-tight tracking-tight text-[#14532d] sm:text-[21px] dark:text-emerald-300">
                    {greetingHeadline}
                  </h1>
                  <p className="mt-0.5 text-[12px] font-medium text-slate-500 dark:text-slate-400">
                    {t.dashboard.greetingSubtitle}
                  </p>
                </div>
                <button
                  type="button"
                  aria-expanded={isNudgeExpanded}
                  aria-label={t.dashboard.showPriorityNudgeLabel}
                  onClick={() => {
                    hasAutoCollapsedLaunchNudge = true;
                    setIsNudgeAutoTimerActive(false);
                    setIsNudgePaused(false);
                    setIsNudgeExpanded((prev) => !prev);
                  }}
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-emerald-900/10 bg-[#F4FAF6] text-[#15803d] transition-colors hover:bg-emerald-100/80 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] dark:border-emerald-900/50 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950"
                >
                  <ChevronDown
                    className={`h-4 w-4 transition-transform duration-300 ${
                      isNudgeExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>
              {renderPriorityNudgePanel()}
            </section>
          </div>
        </div>
      )}

      {gridOrder.map((key, idx) => {
        const content = renderSection(key);
        if (!content) return null;
        if (key === 'netWorth' || key === 'budgetGoals') {
          return <React.Fragment key={key}>{content}</React.Fragment>;
        }
        return (
          <ScrollRevealSection key={key} index={idx}>
            {content}
          </ScrollRevealSection>
        );
      })}

      {/* Quick Balances Sheet (1-tap Wallets / Savings / Lend & Borrow) */}
      {quickBalanceTab && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.dashboard.quickBalancesTitle}
          onClick={() => setQuickBalanceTab(null)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            {/* Mobile Drag Handle */}
            <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
              <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>

            {/* Sheet Header: Total Assets (Wallets + Savings + Lent) OR Total Liabilities (Borrowed) */}
            {(() => {
              const isLiabilitiesSheet = quickBalanceTab === 'liabilities';
              const sheetTotalAssets =
                metrics.availableCashBalance + metrics.totalSavings + metrics.dispLend;

              return (
                <>
                  <div className="flex items-start justify-between gap-2 px-4 pt-2 pb-2.5 sm:px-5 sm:pt-4">
                    <div className="min-w-0">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        {isLiabilitiesSheet
                          ? t.modals.totalLiabilitiesLabel
                          : t.modals.totalAssetsLabel}
                      </h3>
                      <div
                        className={`font-mono-num mt-0.5 truncate text-xl font-extrabold tabular-nums ${
                          isLiabilitiesSheet
                            ? 'text-purple-700 dark:text-purple-400'
                            : 'text-[#16845B] dark:text-emerald-400'
                        }`}
                      >
                        {formatMoney(
                          isLiabilitiesSheet ? metrics.dispBorrow : sheetTotalAssets,
                          currency
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setQuickBalanceTab(null);
                          onOpenDrilldown('netWorth', null, 'all');
                        }}
                        className="inline-flex cursor-pointer items-center gap-0.5 rounded-lg px-2 py-1 text-xs font-semibold text-[#16845B] transition-colors hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                      >
                        <span>{t.dashboard.quickFullBreakdown}</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={t.common.close}
                        onClick={() => setQuickBalanceTab(null)}
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* 3-Tab Switcher for Total Assets: Wallets | Savings | Lent */}
                  {!isLiabilitiesSheet && (
                    <div className="px-4 pb-3 sm:px-5">
                      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80">
                        <button
                          type="button"
                          onClick={() => setQuickBalanceTab('wallets')}
                          className={`flex min-w-0 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-all ${
                            quickBalanceTab === 'wallets'
                              ? 'bg-white text-[#16845B] shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          <Wallet className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{t.dashboard.quickWalletsShort}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setQuickBalanceTab('savings')}
                          className={`flex min-w-0 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-all ${
                            quickBalanceTab === 'savings'
                              ? 'bg-white text-[#16845B] shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          <PiggyBank className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{t.dashboard.quickSavingsShort}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setQuickBalanceTab('lent')}
                          className={`flex min-w-0 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-all ${
                            quickBalanceTab === 'lent'
                              ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-900 dark:text-blue-400'
                              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{t.common.lend}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}

            {/* Scrollable & Horizontally Swipeable Body */}
            <div
              onTouchStart={(e) =>
                handleQuickSheetSwipeStart(e.touches[0].clientX, e.touches[0].clientY)
              }
              onTouchMove={(e) =>
                handleQuickSheetSwipeMove(e.touches[0].clientX, e.touches[0].clientY)
              }
              onTouchEnd={handleQuickSheetSwipeEnd}
              onTouchCancel={handleQuickSheetSwipeEnd}
              onMouseDown={(e) => {
                if (e.button === 0) handleQuickSheetSwipeStart(e.clientX, e.clientY);
              }}
              onMouseMove={(e) => {
                if (e.buttons === 1) handleQuickSheetSwipeMove(e.clientX, e.clientY);
              }}
              onMouseUp={handleQuickSheetSwipeEnd}
              onMouseLeave={handleQuickSheetSwipeEnd}
              className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 pb-5 select-none sm:px-5"
            >
              <div
                style={{ transform: `translateX(${quickSheetSwipeX}px)` }}
                className={!isSwipingQuickSheet ? 'transition-transform duration-200 ease-out' : ''}
              >
              {quickBalanceTab === 'wallets' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200/70 bg-emerald-50/70 px-3.5 py-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-emerald-700/80 dark:text-emerald-300/80">
                        {t.dashboard.quickTotalWallets}
                      </div>
                      <div className="font-mono-num truncate text-lg font-extrabold tabular-nums text-[#16845B] dark:text-emerald-400">
                        {formatMoney(metrics.availableCashBalance, currency)}
                      </div>
                    </div>
                    {onAddAccount && !isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          if (didQuickSheetSwipeRef.current) return;
                          setQuickBalanceTab(null);
                          onAddAccount('wallet');
                        }}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-[#16845B] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#13704D] active:scale-95"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{t.dashboard.addWallet}</span>
                      </button>
                    )}
                  </div>

                  {wallets.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.dashboard.quickNoWallets}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {wallets.map((w) => {
                        const style = getCategoryStyle(categoryStyles, 'wal', w);
                        const bal = walletBalances[w] || 0;
                        return (
                          <button
                            key={w}
                            type="button"
                            onClick={() => {
                              if (didQuickSheetSwipeRef.current) return;
                              setQuickBalanceTab(null);
                              onOpenDrilldown('wallet', w, 'all');
                            }}
                            className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#16845B]/45 hover:bg-slate-50 active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-emerald-700/60 dark:hover:bg-slate-800/70"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <CategoryIconBadge style={style} size="sm" />
                              <span className="truncate text-sm font-bold text-slate-800 dark:text-slate-100">
                                {w}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span
                                className={`font-mono-num text-sm font-extrabold tabular-nums ${
                                  bal < 0
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-[#16845B] dark:text-emerald-400'
                                }`}
                              >
                                {formatMoney(bal, currency)}
                              </span>
                              <ChevronRight className="h-4 w-4 text-slate-300 dark:text-slate-600" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {quickBalanceTab === 'savings' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200/70 bg-emerald-50/70 px-3.5 py-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-emerald-700/80 dark:text-emerald-300/80">
                        {t.dashboard.quickTotalSavings}
                      </div>
                      <div className="font-mono-num truncate text-lg font-extrabold tabular-nums text-[#16845B] dark:text-emerald-400">
                        {formatMoney(metrics.totalSavings, currency)}
                      </div>
                    </div>
                    {onAddAccount && !isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          if (didQuickSheetSwipeRef.current) return;
                          setQuickBalanceTab(null);
                          onAddAccount('savings');
                        }}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-[#16845B] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#13704D] active:scale-95"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{t.dashboard.addSavingsAccount}</span>
                      </button>
                    )}
                  </div>

                  {savingsList.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                      {t.dashboard.quickNoSavings}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {savingsList.map((s) => {
                        const style = getCategoryStyle(categoryStyles, 'sav', s);
                        const bal = walletBalances[s] || 0;
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => {
                              if (didQuickSheetSwipeRef.current) return;
                              setQuickBalanceTab(null);
                              onOpenDrilldown('savings', s, 'all');
                            }}
                            className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-[#16845B]/45 hover:bg-slate-50 active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-emerald-700/60 dark:hover:bg-slate-800/70"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <CategoryIconBadge style={style} size="sm" />
                              <span className="truncate text-sm font-bold text-slate-800 dark:text-slate-100">
                                {s}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span
                                className={`font-mono-num text-sm font-extrabold tabular-nums ${
                                  bal < 0
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-[#16845B] dark:text-emerald-400'
                                }`}
                              >
                                {formatMoney(bal, currency)}
                              </span>
                              <ChevronRight className="h-4 w-4 text-slate-300 dark:text-slate-600" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {(quickBalanceTab === 'lent' || quickBalanceTab === 'liabilities') && (() => {
                const isLendView = quickBalanceTab === 'lent';
                const focusedItems = isLendView ? activeLendItems : activeBorrowItems;

                return (
                  <div className="space-y-2.5">
                    {isLendView ? (
                      <div className="flex items-center justify-between gap-2 rounded-2xl border border-blue-200/70 bg-blue-50/70 px-3.5 py-2.5 dark:border-blue-900/50 dark:bg-blue-950/30">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-blue-700/80 dark:text-blue-300/80">
                            {t.dashboard.quickTotalLent}
                          </div>
                          <div className="font-mono-num truncate text-lg font-extrabold tabular-nums text-blue-700 dark:text-blue-400">
                            {formatMoney(metrics.dispLend, currency)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (didQuickSheetSwipeRef.current) return;
                            setQuickBalanceTab(null);
                            onOpenDrilldown('lend', null, 'all');
                          }}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-xl bg-white/90 px-2.5 py-1.5 text-xs font-bold text-blue-700 shadow-2xs transition-colors hover:bg-white active:scale-95 dark:bg-slate-900/80 dark:text-blue-300 dark:hover:bg-slate-900"
                        >
                          <span>{t.dashboard.quickViewHistory}</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-purple-700 dark:text-purple-400">
                            {t.dashboard.borrowedPayable}
                          </span>
                          <span className="font-mono-num shrink-0 rounded-full bg-purple-100 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-purple-700 dark:bg-purple-950/70 dark:text-purple-300">
                            {activeBorrowItems.length}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (didQuickSheetSwipeRef.current) return;
                            setQuickBalanceTab(null);
                            onOpenDrilldown('borrow', null, 'all');
                          }}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-lg px-2 py-0.5 text-[11px] font-bold text-purple-700 transition-colors hover:bg-purple-50 active:scale-95 dark:text-purple-400 dark:hover:bg-purple-950/40"
                        >
                          <span>{t.dashboard.quickViewHistory}</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Person-Grouped Active List (Matches Lent-Borrow Drilldown Item Design) */}
                    {focusedItems.length === 0 ? (
                      <p className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                        {isLendView ? t.modals.noActiveLent : t.modals.noActiveBorrowed}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {focusedItems.map((group) => (
                          <button
                            key={`${group.type}-${group.personKey}`}
                            type="button"
                            onClick={() => {
                              if (didQuickSheetSwipeRef.current) return;
                              setQuickBalanceTab(null);
                              onInspectDebt(group.representativeTx);
                            }}
                            className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-slate-300 hover:bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-slate-700 dark:hover:bg-slate-800/60"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate text-sm font-bold text-[#102A43] dark:text-slate-100">
                                  {group.personName}
                                </span>
                                {group.entryCount > 1 && (
                                  <span
                                    className={`font-mono-num shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                      isLendView
                                        ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                                        : 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300'
                                    }`}
                                  >
                                    {group.entryCount} {t.modals.entriesBadge}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <span>
                                  {t.modals.original}:{' '}
                                  <span className="font-mono-num font-semibold tabular-nums">
                                    {formatMoney(group.totalOriginal, currency)}
                                  </span>
                                </span>
                                {group.latestRawDate && (
                                  <span>· {formatDisplayDate(group.latestRawDate, lang)}</span>
                                )}
                                <span className="text-slate-400 dark:text-slate-500">
                                  · {t.modals.tapForHistory}
                                </span>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <div className="text-right">
                                <div
                                  className={`font-mono-num text-sm font-extrabold tabular-nums ${
                                    isLendView
                                      ? 'text-blue-700 dark:text-blue-400'
                                      : 'text-purple-700 dark:text-purple-400'
                                  }`}
                                >
                                  {formatMoney(group.totalDue, currency)}
                                </div>
                                {group.totalPaid > 0 && (
                                  <div className="font-mono-num text-[10px] font-semibold tabular-nums text-[#16845B] dark:text-emerald-400">
                                    {isLendView
                                      ? t.modals.totalReceivedLabel
                                      : t.modals.totalPaidLabel}
                                    : {formatMoney(group.totalPaid, currency)}
                                  </div>
                                )}
                              </div>
                              <ChevronRight className="h-4 w-4 text-slate-300 dark:text-slate-600" />
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
