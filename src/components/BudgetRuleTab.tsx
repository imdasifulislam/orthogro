import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  History,
  Home,
  Lock,
  Pencil,
  PiggyBank,
  Plus,
  ShoppingBag,
  SlidersHorizontal,
  Target,
} from 'lucide-react';
import { useTranslation } from '../i18n';
import type {
  BudgetGoal,
  BudgetRuleBucket,
  BudgetRuleConfig,
  BudgetRulePresetId,
  CategoryStyle,
  CurrencySymbol,
  SavingGoal,
  Transaction,
} from '../types';
import { CategoryIconBadge, getCategoryStyle } from '../utils/categoryVisuals';
import {
  computeAllSavingGoalProgress,
  computeSavingGoalProgress,
  formatMoney,
  parseLocalDate,
} from '../utils/format';

export const DEFAULT_BUDGET_RULE: BudgetRuleConfig = {
  presetId: 'custom',
  needsPct: 50,
  wantsPct: 30,
  savingsPct: 20,
  expectedIncome: 0,
  categoryBuckets: {},
};

export const BUDGET_RULE_PRESETS: Array<{
  id: Exclude<BudgetRulePresetId, 'custom'>;
  label: string;
  needsPct: number;
  wantsPct: number;
  savingsPct: number;
}> = [
  { id: '50_30_20', label: '50/30/20', needsPct: 50, wantsPct: 30, savingsPct: 20 },
  { id: '60_20_20', label: '60/20/20', needsPct: 60, wantsPct: 20, savingsPct: 20 },
  { id: '70_20_10', label: '70/20/10', needsPct: 70, wantsPct: 20, savingsPct: 10 },
];

const WANTS_KEYWORDS = [
  'shopping',
  'shop',
  'friends',
  'friend',
  'dining',
  'restaurant',
  'cafe',
  'coffee',
  'entertain',
  'movie',
  'cinema',
  'game',
  'gaming',
  'travel',
  'trip',
  'tour',
  'vacation',
  'hobbies',
  'hobby',
  'gift',
  'fashion',
  'cloth',
  'beauty',
  'salon',
  'gym',
  'fitness',
  'netflix',
  'spotify',
  'outing',
  'snack',
  'treat',
  'luxury',
  'gadget',
  'fun',
  'hangout',
  'leisure',
  'শখ',
  'হবি',
  'শপিং',
  'কেনাকাটা',
  'ঘুরাঘুরি',
  'ভ্রমণ',
  'বিনোদন',
  'রেস্টুরেন্ট',
  'উপহার',
  'পোশাক',
  'সিনেমা',
  'আড্ডা',
  'বন্ধু',
  'গিফট',
  'গ্যাজেট',
];

export function inferBudgetRuleBucket(categoryName: string): BudgetRuleBucket {
  const normalized = categoryName.trim().toLowerCase();
  if (!normalized) return 'needs';
  for (const kw of WANTS_KEYWORDS) {
    if (normalized.includes(kw)) return 'wants';
  }
  return 'needs';
}

export function getCategoryRuleBucket(
  categoryName: string,
  rule?: BudgetRuleConfig | null
): BudgetRuleBucket {
  const explicit = rule?.categoryBuckets?.[categoryName];
  if (explicit === 'needs' || explicit === 'wants') return explicit;
  return inferBudgetRuleBucket(categoryName);
}

export function normalizeBudgetRule(raw: unknown): BudgetRuleConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BUDGET_RULE, categoryBuckets: {} };
  }
  const r = raw as Record<string, unknown>;
  const presetId: BudgetRulePresetId =
    r.presetId === '50_30_20' ||
    r.presetId === '60_20_20' ||
    r.presetId === '70_20_10' ||
    r.presetId === 'custom'
      ? r.presetId
      : 'custom';

  const matchedPreset = BUDGET_RULE_PRESETS.find((p) => p.id === presetId);
  const toPct = (v: unknown, fallback: number) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : fallback;
    return Math.min(100, Math.max(0, n));
  };

  let needsPct = matchedPreset ? matchedPreset.needsPct : toPct(r.needsPct, 50);
  let wantsPct = matchedPreset ? matchedPreset.wantsPct : toPct(r.wantsPct, 30);
  let savingsPct = matchedPreset ? matchedPreset.savingsPct : toPct(r.savingsPct, 20);
  if (needsPct + wantsPct + savingsPct !== 100) {
    needsPct = 50;
    wantsPct = 30;
    savingsPct = 20;
  }

  const expectedIncome =
    typeof r.expectedIncome === 'number' && Number.isFinite(r.expectedIncome) && r.expectedIncome >= 0
      ? Math.round(r.expectedIncome * 100) / 100
      : 0;

  const categoryBuckets: Record<string, BudgetRuleBucket> = {};
  if (r.categoryBuckets && typeof r.categoryBuckets === 'object') {
    const entries = Object.entries(r.categoryBuckets as Record<string, unknown>).slice(0, 100);
    for (const [key, val] of entries) {
      if (key && (val === 'needs' || val === 'wants')) {
        categoryBuckets[key] = val;
      }
    }
  }

  return {
    presetId,
    needsPct,
    wantsPct,
    savingsPct,
    expectedIncome,
    categoryBuckets,
  };
}

export function isStructuredRuleActive(rule?: BudgetRuleConfig | null): boolean {
  if (!rule) return false;
  return (
    rule.presetId === '50_30_20' ||
    rule.presetId === '60_20_20' ||
    rule.presetId === '70_20_10'
  );
}

export function getCurrentMonthIncomeTotal(transactions: Transaction[]): number {
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  let total = 0;
  transactions.forEach((tx) => {
    if (!tx.rawDate || tx.type !== 'income') return;
    const d = parseLocalDate(tx.rawDate);
    if (d.getFullYear() === curYear && d.getMonth() === curMonth) {
      total += tx.amount;
    }
  });
  return Math.round(total * 100) / 100;
}

export function getRuleEnforcementIncomeBasis(
  rule: BudgetRuleConfig,
  transactions: Transaction[]
): number {
  if (rule.expectedIncome > 0) return rule.expectedIncome;
  return getCurrentMonthIncomeTotal(transactions);
}

type FullBucketKey = 'budget' | 'needs' | 'wants' | 'savings';

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutSlice(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startAngle: number,
  endAngle: number
): string {
  const outerStart = polarToCartesian(cx, cy, rOuter, endAngle);
  const outerEnd = polarToCartesian(cx, cy, rOuter, startAngle);
  const innerStart = polarToCartesian(cx, cy, rInner, endAngle);
  const innerEnd = polarToCartesian(cx, cy, rInner, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 0 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 1 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

interface BudgetRuleTabProps {
  budgetRule?: BudgetRuleConfig;
  budgetGoals: BudgetGoal[];
  savingGoals: SavingGoal[];
  monthlySpentByCategory: Record<string, number>;
  transactions: Transaction[];
  savingsList: string[];
  expenseCategories: string[];
  categoryStyles?: Record<string, CategoryStyle>;
  currency: CurrencySymbol;
  isReadOnly?: boolean;
  barsReady: boolean;
  initialExpandedBucket?: FullBucketKey | null;
  onUpdateBudgetRule?: (next: BudgetRuleConfig) => void;
  onEditBudgetGoal?: () => void;
  onSetBudgetForCategory?: (category: string, existingGoal?: BudgetGoal) => void;
  onSetSavingGoalForAccount?: (goal?: SavingGoal, account?: string) => void;
  onInspectExpenseCategory?: (category: string, budgetGoal?: BudgetGoal) => void;
  onInspectSavingGoal?: (
    goal: SavingGoal,
    progress: ReturnType<typeof computeSavingGoalProgress>
  ) => void;
  onInspectSavingsAccount?: (accountName: string) => void;
}

export const BudgetRuleTab: React.FC<BudgetRuleTabProps> = ({
  budgetRule,
  budgetGoals,
  savingGoals,
  monthlySpentByCategory,
  transactions,
  savingsList,
  expenseCategories,
  categoryStyles,
  currency,
  isReadOnly = false,
  barsReady,
  initialExpandedBucket = null,
  onUpdateBudgetRule,
  onEditBudgetGoal,
  onSetBudgetForCategory,
  onSetSavingGoalForAccount,
  onInspectExpenseCategory,
  onInspectSavingGoal,
  onInspectSavingsAccount,
}) => {
  const { lang, t } = useTranslation();
  const rawUid = useId();
  const pieUid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const rule = useMemo(() => normalizeBudgetRule(budgetRule), [budgetRule]);
  const isRuleMode = isStructuredRuleActive(rule);

  const hasPlannedTargets = budgetGoals.length > 0 || savingGoals.length > 0;
  const [viewMode, setViewMode] = useState<'plan' | 'actual'>(
    hasPlannedTargets ? 'plan' : 'actual'
  );
  const [selectedBucket, setSelectedBucket] = useState<FullBucketKey | null>(
    initialExpandedBucket
  );
  const [hoveredBucket, setHoveredBucket] = useState<FullBucketKey | null>(null);
  const [incomeDraft, setIncomeDraft] = useState(
    rule.expectedIncome > 0 ? String(rule.expectedIncome) : ''
  );
  const [showExtraCategories, setShowExtraCategories] = useState(false);
  const [showCategoryMapper, setShowCategoryMapper] = useState(false);

  useEffect(() => {
    setSelectedBucket(initialExpandedBucket);
  }, [initialExpandedBucket]);

  useEffect(() => {
    setHoveredBucket(null);
    setSelectedBucket((prev) => {
      if (!prev) return null;
      if (isRuleMode && prev === 'budget') return null;
      if (!isRuleMode && (prev === 'needs' || prev === 'wants')) return 'budget';
      return prev;
    });
  }, [isRuleMode]);

  useEffect(() => {
    setIncomeDraft(rule.expectedIncome > 0 ? String(rule.expectedIncome) : '');
  }, [rule.expectedIncome]);

  const getBucketForCategory = (cat: string): BudgetRuleBucket =>
    getCategoryRuleBucket(cat, rule);

  const budgetByCategoryMap = useMemo(() => {
    const map = new Map<string, BudgetGoal>();
    budgetGoals.forEach((g) => map.set(g.category, g));
    return map;
  }, [budgetGoals]);

  // Current month actual income, savings by account, and tx count by expense category
  const {
    currentMonthIncome,
    currentMonthSaved,
    currentMonthSavedByAccount,
    currentMonthExpTxCount,
  } = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const savingsSet = new Set(savingsList);
    let inc = 0;
    let saved = 0;
    const savedByAcct = new Map<string, { amount: number; txCount: number }>();
    const expCounts = new Map<string, number>();

    transactions.forEach((tx) => {
      if (!tx.rawDate) return;
      const d = parseLocalDate(tx.rawDate);
      if (d.getFullYear() !== curYear || d.getMonth() !== curMonth) return;

      if (tx.type === 'expense') {
        const cat = tx.category || 'Others';
        expCounts.set(cat, (expCounts.get(cat) || 0) + 1);
      } else if (tx.type === 'income') {
        inc += tx.amount;
        if (tx.wallet && savingsSet.has(tx.wallet)) {
          saved += tx.amount;
          const prev = savedByAcct.get(tx.wallet) || { amount: 0, txCount: 0 };
          savedByAcct.set(tx.wallet, {
            amount: prev.amount + tx.amount,
            txCount: prev.txCount + 1,
          });
        }
      } else if (tx.type === 'transfer') {
        const toSav = Boolean(tx.toWallet && savingsSet.has(tx.toWallet));
        const fromSav = Boolean(tx.fromWallet && savingsSet.has(tx.fromWallet));
        if (toSav && !fromSav && tx.toWallet) {
          saved += tx.amount;
          const prev = savedByAcct.get(tx.toWallet) || { amount: 0, txCount: 0 };
          savedByAcct.set(tx.toWallet, {
            amount: prev.amount + tx.amount,
            txCount: prev.txCount + 1,
          });
        }
      }
    });

    return {
      currentMonthIncome: inc,
      currentMonthSaved: saved,
      currentMonthSavedByAccount: savedByAcct,
      currentMonthExpTxCount: expCounts,
    };
  }, [transactions, savingsList]);

  const savingProgressMap = useMemo(
    () => computeAllSavingGoalProgress(savingGoals, transactions, savingsList, lang),
    [savingGoals, transactions, savingsList, lang]
  );

  // Planned totals (from Budget Goals + Saving Goals)
  const plannedBreakdown = useMemo(() => {
    let needs = 0;
    let wants = 0;
    budgetGoals.forEach((g) => {
      const bucket = getBucketForCategory(g.category);
      if (bucket === 'wants') wants += g.monthlyLimit;
      else needs += g.monthlyLimit;
    });
    const savings = savingGoals.reduce((sum, g) => sum + Math.max(0, g.targetAmount), 0);
    return { needs, wants, savings, total: needs + wants + savings };
  }, [budgetGoals, savingGoals, rule.categoryBuckets]);

  // Actual this-month totals (from monthlySpentByCategory + currentMonthSaved)
  const actualBreakdown = useMemo(() => {
    let needs = 0;
    let wants = 0;
    Object.entries(monthlySpentByCategory).forEach(([cat, amount]) => {
      if (!amount || amount <= 0) return;
      const bucket = getBucketForCategory(cat);
      if (bucket === 'wants') wants += amount;
      else needs += amount;
    });
    const savings = Math.max(0, currentMonthSaved);
    return { needs, wants, savings, total: needs + wants + savings };
  }, [monthlySpentByCategory, currentMonthSaved, rule.categoryBuckets]);

  const activeData = viewMode === 'plan' ? plannedBreakdown : actualBreakdown;
  const incomeBasisForLock =
    rule.expectedIncome > 0 ? rule.expectedIncome : currentMonthIncome;

  // Determine monetary basis for calculating target currency amounts
  const { basisAmount, basisNote } = useMemo(() => {
    if (rule.expectedIncome > 0) {
      return {
        basisAmount: rule.expectedIncome,
        basisNote: t.dashboard.budgetRuleBasisCustom,
      };
    }
    if (currentMonthIncome > 0) {
      return {
        basisAmount: currentMonthIncome,
        basisNote: t.dashboard.budgetRuleBasisActualIncome,
      };
    }
    if (viewMode === 'plan' && plannedBreakdown.total > 0) {
      return {
        basisAmount: plannedBreakdown.total,
        basisNote: t.dashboard.budgetRuleBasisPlanned,
      };
    }
    if (actualBreakdown.total > 0) {
      return {
        basisAmount: actualBreakdown.total,
        basisNote: t.dashboard.budgetRuleBasisSpent,
      };
    }
    if (plannedBreakdown.total > 0) {
      return {
        basisAmount: plannedBreakdown.total,
        basisNote: t.dashboard.budgetRuleBasisPlanned,
      };
    }
    return { basisAmount: 0, basisNote: '' };
  }, [
    rule.expectedIncome,
    currentMonthIncome,
    viewMode,
    plannedBreakdown.total,
    actualBreakdown.total,
    t.dashboard,
  ]);

  // Share % for the Current stacked ratio bar
  const hasActualOrPlanData = activeData.total > 0;
  const rawNeedsShare = hasActualOrPlanData ? (activeData.needs / activeData.total) * 100 : 0;
  const rawWantsShare = hasActualOrPlanData ? (activeData.wants / activeData.total) * 100 : 0;
  const rawSavingsShare = hasActualOrPlanData ? (activeData.savings / activeData.total) * 100 : 0;

  const displayShares = useMemo(() => {
    if (!hasActualOrPlanData) return { needs: 0, wants: 0, savings: 0 };
    const n = Math.round(rawNeedsShare);
    const w = Math.round(rawWantsShare);
    const s = Math.max(0, 100 - n - w);
    return { needs: n, wants: w, savings: s };
  }, [hasActualOrPlanData, rawNeedsShare, rawWantsShare]);

  // Target currency amounts from basisAmount
  const targetAmounts = {
    needs: (basisAmount * rule.needsPct) / 100,
    wants: (basisAmount * rule.wantsPct) / 100,
    savings: (basisAmount * rule.savingsPct) / 100,
  };

  // Detailed items inside each bucket for inline accordion drilldown & goal setup
  const bucketDrilldownItems = useMemo(() => {
    const buildExpenseItems = (targetBucket?: BudgetRuleBucket) => {
      const seen = new Set<string>();
      const rows: Array<{
        category: string;
        budgetLimit: number;
        spentAmount: number;
        txCount: number;
        budgetGoal?: BudgetGoal;
      }> = [];

      budgetGoals.forEach((g) => {
        if (targetBucket && getBucketForCategory(g.category) !== targetBucket) return;
        if (seen.has(g.category)) return;
        seen.add(g.category);
        rows.push({
          category: g.category,
          budgetLimit: g.monthlyLimit,
          spentAmount: monthlySpentByCategory[g.category] || 0,
          txCount: currentMonthExpTxCount.get(g.category) || 0,
          budgetGoal: g,
        });
      });

      Object.entries(monthlySpentByCategory).forEach(([cat, spent]) => {
        if (spent <= 0 || seen.has(cat)) return;
        if (targetBucket && getBucketForCategory(cat) !== targetBucket) return;
        seen.add(cat);
        rows.push({
          category: cat,
          budgetLimit: 0,
          spentAmount: spent,
          txCount: currentMonthExpTxCount.get(cat) || 0,
          budgetGoal: budgetByCategoryMap.get(cat),
        });
      });

      expenseCategories.forEach((cat) => {
        if (!cat || seen.has(cat)) return;
        if (targetBucket && getBucketForCategory(cat) !== targetBucket) return;
        seen.add(cat);
        rows.push({
          category: cat,
          budgetLimit: 0,
          spentAmount: monthlySpentByCategory[cat] || 0,
          txCount: currentMonthExpTxCount.get(cat) || 0,
          budgetGoal: budgetByCategoryMap.get(cat),
        });
      });

      rows.sort((a, b) => {
        if (viewMode === 'actual') {
          return (
            b.spentAmount - a.spentAmount ||
            b.budgetLimit - a.budgetLimit ||
            a.category.localeCompare(b.category)
          );
        }
        return (
          b.budgetLimit - a.budgetLimit ||
          b.spentAmount - a.spentAmount ||
          a.category.localeCompare(b.category)
        );
      });
      return rows;
    };

    const savingsGoalRows = savingGoals
      .map((goal) => {
        const progress =
          savingProgressMap.get(goal.id) ||
          computeSavingGoalProgress(goal, transactions, savingsList, lang);
        return { goal, progress };
      })
      .sort((a, b) => b.goal.targetAmount - a.goal.targetAmount);

    const accountsWithGoals = new Set(
      savingGoals.map((g) => g.account).filter((a): a is string => Boolean(a))
    );

    const extraSavingsAccounts = savingsList
      .filter((acct) => !accountsWithGoals.has(acct))
      .map((account) => {
        const stats = currentMonthSavedByAccount.get(account);
        return {
          account,
          amount: stats?.amount || 0,
          txCount: stats?.txCount || 0,
        };
      })
      .sort((a, b) => b.amount - a.amount);

    return {
      allBudget: buildExpenseItems(),
      needs: buildExpenseItems('needs'),
      wants: buildExpenseItems('wants'),
      savingsGoals: savingsGoalRows,
      extraSavingsAccounts,
    };
  }, [
    viewMode,
    budgetGoals,
    monthlySpentByCategory,
    currentMonthExpTxCount,
    budgetByCategoryMap,
    expenseCategories,
    savingGoals,
    savingProgressMap,
    transactions,
    savingsList,
    lang,
    currentMonthSavedByAccount,
    rule.categoryBuckets,
  ]);

  // Categories for tagging: prioritized list (budgeted + spent first, then unused expense categories)
  const { primaryCategories, extraCategories } = useMemo(() => {
    const primarySet = new Set<string>();
    const primary: Array<{ name: string; amount: number; source: 'budget' | 'spent' }> = [];

    budgetGoals.forEach((g) => {
      if (!primarySet.has(g.category)) {
        primarySet.add(g.category);
        primary.push({ name: g.category, amount: g.monthlyLimit, source: 'budget' });
      }
    });

    Object.entries(monthlySpentByCategory).forEach(([cat, amt]) => {
      if (amt > 0 && !primarySet.has(cat)) {
        primarySet.add(cat);
        primary.push({ name: cat, amount: amt, source: 'spent' });
      }
    });

    primary.sort((a, b) => b.amount - a.amount);

    const extra = expenseCategories.filter((c) => !primarySet.has(c));
    return { primaryCategories: primary, extraCategories: extra };
  }, [budgetGoals, monthlySpentByCategory, expenseCategories]);

  // Persistence helpers (zero keystroke spam)
  const commitRule = (patch: Partial<BudgetRuleConfig>) => {
    if (isReadOnly || !onUpdateBudgetRule) return;
    const next: BudgetRuleConfig = {
      presetId: patch.presetId ?? rule.presetId,
      needsPct: patch.needsPct ?? rule.needsPct,
      wantsPct: patch.wantsPct ?? rule.wantsPct,
      savingsPct: patch.savingsPct ?? rule.savingsPct,
      expectedIncome: patch.expectedIncome ?? rule.expectedIncome,
      categoryBuckets: patch.categoryBuckets ?? (rule.categoryBuckets || {}),
    };
    onUpdateBudgetRule(next);
  };

  const handleCommitIncome = () => {
    if (isReadOnly) return;
    const trimmed = incomeDraft.trim();
    const parsed = trimmed === '' ? 0 : Math.max(0, Math.round(Number(trimmed) * 100) / 100);
    if (!Number.isFinite(parsed)) return;
    if (parsed === rule.expectedIncome) return;
    commitRule({ expectedIncome: parsed });
  };

  const handleToggleCategoryBucket = (cat: string, nextBucket: BudgetRuleBucket) => {
    if (isReadOnly) return;
    if (getBucketForCategory(cat) === nextBucket && rule.categoryBuckets?.[cat] === nextBucket) {
      return;
    }
    const nextMap: Record<string, BudgetRuleBucket> = {
      ...(rule.categoryBuckets || {}),
      [cat]: nextBucket,
    };
    const keys = Object.keys(nextMap);
    if (keys.length > 100) {
      delete nextMap[keys[0]];
    }
    commitRule({ categoryBuckets: nextMap });
  };

  const toggleBucketSelection = (bucket: FullBucketKey) => {
    setSelectedBucket((prev) => (prev === bucket ? null : bucket));
  };

  // Custom mode totals (2-part: Budget + Savings, free with no ratio lock)
  const customBudgetLimit = plannedBreakdown.needs + plannedBreakdown.wants;
  const customBudgetSpent = actualBreakdown.needs + actualBreakdown.wants;
  const customSavingTarget = plannedBreakdown.savings;
  const customSavingGoalsSaved = bucketDrilldownItems.savingsGoals.reduce(
    (sum, item) => sum + Math.max(0, item.progress.savedAmount),
    0
  );
  const customSavingActual =
    savingGoals.length > 0 ? customSavingGoalsSaved : actualBreakdown.savings;
  const customBudgetActiveVal = activeData.needs + activeData.wants;
  const customSavingsActiveVal = activeData.savings;
  const customBudgetSharePct = hasActualOrPlanData
    ? Math.round((customBudgetActiveVal / activeData.total) * 100)
    : 0;
  const customSavingsSharePct = hasActualOrPlanData
    ? Math.max(0, 100 - customBudgetSharePct)
    : 0;

  // Fixed serial order:
  // Rule Mode: Needs -> Wants -> Savings
  // Custom Mode: Budget -> Savings
  type BucketRowItem = {
    key: FullBucketKey;
    label: string;
    hexColor: string;
    icon: React.ReactNode;
    iconBgClass: string;
    dotClass: string;
    barClass: string;
    ringActiveClass: string;
    targetPct: number;
    currentPct: number;
    rawCurrentPct: number;
    currentAmount: number;
    targetAmount: number;
    actualProgressAmount: number;
    itemCount: number;
    isSavings: boolean;
  };

  const bucketRows: BucketRowItem[] = isRuleMode
    ? [
        {
          key: 'needs',
          label: t.dashboard.budgetRuleNeeds,
          hexColor: '#f59e0b',
          icon: <Home className="h-3.5 w-3.5" strokeWidth={2.3} />,
          iconBgClass:
            'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-400',
          dotClass: 'bg-amber-500 dark:bg-amber-400',
          barClass: 'bg-amber-500 dark:bg-amber-400',
          ringActiveClass:
            'border-amber-400/90 bg-amber-50/70 shadow-xs dark:border-amber-500/70 dark:bg-amber-950/30',
          targetPct: rule.needsPct,
          currentPct: displayShares.needs,
          rawCurrentPct: rawNeedsShare,
          currentAmount: activeData.needs,
          targetAmount: targetAmounts.needs,
          actualProgressAmount: activeData.needs,
          itemCount: bucketDrilldownItems.needs.length,
          isSavings: false,
        },
        {
          key: 'wants',
          label: t.dashboard.budgetRuleWants,
          hexColor: '#0891b2',
          icon: <ShoppingBag className="h-3.5 w-3.5" strokeWidth={2.3} />,
          iconBgClass:
            'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-400',
          dotClass: 'bg-cyan-600 dark:bg-cyan-400',
          barClass: 'bg-cyan-600 dark:bg-cyan-400',
          ringActiveClass:
            'border-cyan-500/80 bg-cyan-50/70 shadow-xs dark:border-cyan-500/70 dark:bg-cyan-950/30',
          targetPct: rule.wantsPct,
          currentPct: displayShares.wants,
          rawCurrentPct: rawWantsShare,
          currentAmount: activeData.wants,
          targetAmount: targetAmounts.wants,
          actualProgressAmount: activeData.wants,
          itemCount: bucketDrilldownItems.wants.length,
          isSavings: false,
        },
        {
          key: 'savings',
          label: t.dashboard.budgetRuleSavings,
          hexColor: '#15803d',
          icon: <PiggyBank className="h-3.5 w-3.5" strokeWidth={2.3} />,
          iconBgClass:
            'bg-[#dcfce7] text-[#15803d] dark:bg-emerald-950/75 dark:text-emerald-400',
          dotClass: 'bg-[#15803d] dark:bg-emerald-400',
          barClass: 'bg-[#15803d] dark:bg-emerald-500',
          ringActiveClass:
            'border-[#15803d]/70 bg-emerald-50/80 shadow-xs dark:border-emerald-500/70 dark:bg-emerald-950/35',
          targetPct: rule.savingsPct,
          currentPct: displayShares.savings,
          rawCurrentPct: rawSavingsShare,
          currentAmount: activeData.savings,
          targetAmount: targetAmounts.savings,
          actualProgressAmount: activeData.savings,
          itemCount:
            bucketDrilldownItems.savingsGoals.length +
            bucketDrilldownItems.extraSavingsAccounts.length,
          isSavings: true,
        },
      ]
    : [
        {
          key: 'budget',
          label: t.dashboard.budgetCompactTitle,
          hexColor: '#f59e0b',
          icon: <Target className="h-3.5 w-3.5" strokeWidth={2.3} />,
          iconBgClass:
            'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-400',
          dotClass: 'bg-amber-500 dark:bg-amber-400',
          barClass: 'bg-amber-500 dark:bg-amber-400',
          ringActiveClass:
            'border-amber-400/90 bg-amber-50/70 shadow-xs dark:border-amber-500/70 dark:bg-amber-950/30',
          targetPct: 50,
          currentPct: customBudgetSharePct,
          rawCurrentPct: hasActualOrPlanData
            ? (customBudgetActiveVal / activeData.total) * 100
            : 0,
          currentAmount: customBudgetActiveVal,
          targetAmount: customBudgetLimit,
          actualProgressAmount: customBudgetSpent,
          itemCount: bucketDrilldownItems.allBudget.length,
          isSavings: false,
        },
        {
          key: 'savings',
          label: t.dashboard.budgetRuleSavings,
          hexColor: '#15803d',
          icon: <PiggyBank className="h-3.5 w-3.5" strokeWidth={2.3} />,
          iconBgClass:
            'bg-[#dcfce7] text-[#15803d] dark:bg-emerald-950/75 dark:text-emerald-400',
          dotClass: 'bg-[#15803d] dark:bg-emerald-400',
          barClass: 'bg-[#15803d] dark:bg-emerald-500',
          ringActiveClass:
            'border-[#15803d]/70 bg-emerald-50/80 shadow-xs dark:border-emerald-500/70 dark:bg-emerald-950/35',
          targetPct: 50,
          currentPct: customSavingsSharePct,
          rawCurrentPct: hasActualOrPlanData
            ? (customSavingsActiveVal / activeData.total) * 100
            : 0,
          currentAmount: customSavingsActiveVal,
          targetAmount: customSavingTarget,
          actualProgressAmount: customSavingActual,
          itemCount:
            bucketDrilldownItems.savingsGoals.length +
            bucketDrilldownItems.extraSavingsAccounts.length,
          isSavings: true,
        },
      ];

  // Pie Chart data (matches CategoryPieChart visual design)
  const pieUsesTargetPreview = !hasActualOrPlanData;
  const pieEntries = bucketRows
    .map((row) => ({
      row,
      value: pieUsesTargetPreview ? row.targetPct : row.currentAmount,
    }))
    .filter((entry) => entry.value > 0);
  const pieTotalValue = pieEntries.reduce((sum, entry) => sum + entry.value, 0);
  const activePieKey = hoveredBucket ?? selectedBucket;
  const activePieRow = activePieKey
    ? bucketRows.find((r) => r.key === activePieKey) || null
    : null;
  const pieSheenId = `rule-pie-sheen-${pieUid}`;
  const pieShadowId = `rule-pie-shadow-${pieUid}`;
  const pieMaskId = `rule-pie-mask-${pieUid}`;
  const pieAnimKey = `${rule.presetId}-${viewMode}-${pieUsesTargetPreview ? 't' : 'd'}-${Math.round(
    activeData.total
  )}`;

  const renderCategoryTagRow = (name: string, amount?: number) => {
    const bucket = getBucketForCategory(name);
    return (
      <div
        key={name}
        className="flex items-center justify-between gap-2 rounded-xl border border-emerald-900/8 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900/70"
      >
        <div className="flex min-w-0 items-center gap-2">
          <CategoryIconBadge
            style={getCategoryStyle(categoryStyles, 'exp', name)}
            size="xs"
          />
          <div className="min-w-0">
            <span className="block truncate text-xs font-bold text-slate-800 dark:text-slate-100">
              {name}
            </span>
            {amount !== undefined && amount > 0 && (
              <span className="font-mono-num block text-[10px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                {formatMoney(amount, currency)}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
          <button
            type="button"
            disabled={isReadOnly}
            onClick={() => handleToggleCategoryBucket(name, 'needs')}
            className={`cursor-pointer rounded-md px-2 py-1 text-[10.5px] font-bold transition-all disabled:cursor-default ${
              bucket === 'needs'
                ? 'bg-amber-500 text-white shadow-xs dark:bg-amber-500'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {t.dashboard.budgetRuleNeeds}
          </button>
          <button
            type="button"
            disabled={isReadOnly}
            onClick={() => handleToggleCategoryBucket(name, 'wants')}
            className={`cursor-pointer rounded-md px-2 py-1 text-[10.5px] font-bold transition-all disabled:cursor-default ${
              bucket === 'wants'
                ? 'bg-cyan-600 text-white shadow-xs dark:bg-cyan-500'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {t.dashboard.budgetRuleWants}
          </button>
        </div>
      </div>
    );
  };

  const renderInlineBucketCategories = (bucketKey: FullBucketKey) => {
    const isSavingsBucket = bucketKey === 'savings';
    const expenseItems =
      bucketKey === 'budget'
        ? bucketDrilldownItems.allBudget
        : bucketKey === 'needs'
        ? bucketDrilldownItems.needs
        : bucketKey === 'wants'
        ? bucketDrilldownItems.wants
        : [];

    return (
      <div className="mt-1.5 rounded-xl border border-slate-200/85 bg-white p-2.5 shadow-2xs dark:border-slate-700/80 dark:bg-slate-900/90">
        <p className="mb-2 px-0.5 text-[10px] font-medium text-slate-400 dark:text-slate-500">
          {isSavingsBucket
            ? t.dashboard.budgetRuleTapSavingHint
            : t.dashboard.budgetRuleTapCategoryHint}
        </p>

        {!isSavingsBucket ? (
          expenseItems.length === 0 ? (
            <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-center text-[11px] text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
              {t.dashboard.budgetRuleBucketEmptyPlan}
            </p>
          ) : (
            <div className="space-y-1.5">
              {expenseItems.map((item) => {
                const hasBudget = Boolean(item.budgetGoal && item.budgetLimit > 0);
                return (
                  <div
                    key={item.category}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-100 bg-slate-50/80 pr-1.5 transition-all hover:border-emerald-300 hover:bg-[#F4FAF6] dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-emerald-700/70 dark:hover:bg-emerald-950/30"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isReadOnly || !onSetBudgetForCategory) {
                          onInspectExpenseCategory?.(item.category, item.budgetGoal);
                          return;
                        }
                        onSetBudgetForCategory(item.category, item.budgetGoal);
                      }}
                      className="group flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-left active:scale-[0.99]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <CategoryIconBadge
                          style={getCategoryStyle(categoryStyles, 'exp', item.category)}
                          size="xs"
                        />
                        <div className="min-w-0">
                          <span className="block truncate text-xs font-bold text-slate-800 group-hover:text-[#14532d] dark:text-slate-100 dark:group-hover:text-emerald-300">
                            {item.category}
                          </span>
                          <span className="font-mono-num block text-[10px] font-medium tabular-nums text-slate-400 dark:text-slate-500">
                            {hasBudget
                              ? `${formatMoney(item.spentAmount, currency)} / ${formatMoney(item.budgetLimit, currency)}`
                              : item.spentAmount > 0
                              ? `${formatMoney(item.spentAmount, currency)} · ${item.txCount} ${t.dashboard.budgetRuleTxCountSuffix}`
                              : `${item.txCount} ${t.dashboard.budgetRuleTxCountSuffix}`}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {hasBudget ? (
                          <>
                            <span className="font-mono-num text-xs font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                              {formatMoney(item.budgetLimit, currency)}
                            </span>
                            {!isReadOnly && (
                              <Pencil className="h-3 w-3 text-slate-400 group-hover:text-[#15803d] dark:group-hover:text-emerald-400" />
                            )}
                          </>
                        ) : !isReadOnly ? (
                          <span className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-bold text-[#15803d] dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                            + {t.dashboard.budgetRuleSetBudgetCta}
                          </span>
                        ) : (
                          <span className="font-mono-num text-xs font-bold tabular-nums text-slate-500 dark:text-slate-400">
                            {formatMoney(item.spentAmount, currency)}
                          </span>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectExpenseCategory?.(item.category, item.budgetGoal);
                      }}
                      aria-label={t.dashboard.budgetRuleViewTxsAria}
                      title={t.dashboard.budgetRuleViewTxsAria}
                      className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white hover:text-[#15803d] dark:hover:bg-slate-800 dark:hover:text-emerald-400"
                    >
                      <History className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
              {bucketKey === 'budget' && !isReadOnly && onEditBudgetGoal && (
                <button
                  type="button"
                  onClick={() => onEditBudgetGoal()}
                  className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-xl border border-dashed border-emerald-300/80 py-1.5 text-[11px] font-bold text-[#15803d] transition-colors hover:bg-[#F4FAF6] dark:border-emerald-800/70 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                  <span>{t.modals.addBudgetBtn}</span>
                </button>
              )}
            </div>
          )
        ) : bucketDrilldownItems.savingsGoals.length === 0 &&
          bucketDrilldownItems.extraSavingsAccounts.length === 0 ? (
          <div className="py-2 text-center">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t.dashboard.budgetRuleBucketEmptySavings}
            </p>
            {!isReadOnly && onSetSavingGoalForAccount && (
              <button
                type="button"
                onClick={() => onSetSavingGoalForAccount()}
                className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#15803d] px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#14532d]"
              >
                <Plus className="h-3 w-3 stroke-[2.5]" />
                <span>{t.dashboard.addGoalShort}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            {bucketDrilldownItems.savingsGoals.map(({ goal, progress }) => {
              const saved = Math.max(0, progress.savedAmount);
              return (
                <div
                  key={goal.id}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-100 bg-slate-50/80 pr-1.5 transition-all hover:border-emerald-300 hover:bg-[#F4FAF6] dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-emerald-700/70 dark:hover:bg-emerald-950/30"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (isReadOnly || !onSetSavingGoalForAccount) {
                        onInspectSavingGoal?.(goal, progress);
                        return;
                      }
                      onSetSavingGoalForAccount(goal, goal.account);
                    }}
                    className="group flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-left active:scale-[0.99]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <CategoryIconBadge
                        style={getCategoryStyle(
                          categoryStyles,
                          'sav',
                          goal.account || savingsList[0] || 'Savings'
                        )}
                        size="xs"
                      />
                      <div className="min-w-0">
                        <span className="block truncate text-xs font-bold text-slate-800 group-hover:text-[#14532d] dark:text-slate-100 dark:group-hover:text-emerald-300">
                          {goal.title}
                        </span>
                        <span className="font-mono-num block text-[10px] font-medium tabular-nums text-slate-400 dark:text-slate-500">
                          {formatMoney(saved, currency)} / {formatMoney(goal.targetAmount, currency)}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="font-mono-num text-xs font-extrabold tabular-nums text-[#15803d] dark:text-emerald-400">
                        {formatMoney(goal.targetAmount, currency)}
                      </span>
                      {!isReadOnly && (
                        <Pencil className="h-3 w-3 text-slate-400 group-hover:text-[#15803d] dark:group-hover:text-emerald-400" />
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectSavingGoal?.(goal, progress);
                    }}
                    aria-label={t.dashboard.budgetRuleViewTxsAria}
                    title={t.dashboard.budgetRuleViewTxsAria}
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white hover:text-[#15803d] dark:hover:bg-slate-800 dark:hover:text-emerald-400"
                  >
                    <History className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}

            {bucketDrilldownItems.extraSavingsAccounts.map((acct) => (
              <div
                key={acct.account}
                className="flex items-center gap-1.5 rounded-xl border border-slate-100 bg-slate-50/80 pr-1.5 transition-all hover:border-emerald-300 hover:bg-[#F4FAF6] dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-emerald-700/70 dark:hover:bg-emerald-950/30"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isReadOnly || !onSetSavingGoalForAccount) {
                      onInspectSavingsAccount?.(acct.account);
                      return;
                    }
                    onSetSavingGoalForAccount(undefined, acct.account);
                  }}
                  className="group flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-left active:scale-[0.99]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <CategoryIconBadge
                      style={getCategoryStyle(categoryStyles, 'sav', acct.account)}
                      size="xs"
                    />
                    <div className="min-w-0">
                      <span className="block truncate text-xs font-bold text-slate-800 group-hover:text-[#14532d] dark:text-slate-100 dark:group-hover:text-emerald-300">
                        {acct.account}
                      </span>
                      <span className="font-mono-num block text-[10px] font-medium tabular-nums text-slate-400 dark:text-slate-500">
                        {acct.amount > 0
                          ? `${formatMoney(acct.amount, currency)} · ${acct.txCount} ${t.dashboard.budgetRuleTxCountSuffix}`
                          : `${acct.txCount} ${t.dashboard.budgetRuleTxCountSuffix}`}
                      </span>
                    </div>
                  </div>
                  {!isReadOnly ? (
                    <span className="shrink-0 rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-bold text-[#15803d] dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
                      + {t.dashboard.budgetRuleSetGoalCta}
                    </span>
                  ) : (
                    <span className="font-mono-num shrink-0 text-xs font-bold tabular-nums text-[#15803d] dark:text-emerald-400">
                      {formatMoney(acct.amount, currency)}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onInspectSavingsAccount?.(acct.account);
                  }}
                  aria-label={t.dashboard.budgetRuleViewTxsAria}
                  title={t.dashboard.budgetRuleViewTxsAria}
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white hover:text-[#15803d] dark:hover:bg-slate-800 dark:hover:text-emerald-400"
                >
                  <History className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}

            {!isReadOnly && onSetSavingGoalForAccount && (
              <button
                type="button"
                onClick={() => onSetSavingGoalForAccount()}
                className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-xl border border-dashed border-emerald-300/80 py-1.5 text-[11px] font-bold text-[#15803d] transition-colors hover:bg-[#F4FAF6] dark:border-emerald-800/70 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
              >
                <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                <span>{t.dashboard.addGoalShort}</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 pb-1">
      {/* 1. Interactive Donut Pie Chart Hero Card + Serial Accordion List */}
      <div className="rounded-2xl border border-emerald-900/10 bg-[#F4FAF6] p-3.5 dark:border-slate-800 dark:bg-slate-800/60">
        {/* Header: Mode Summary + Planned/Actual Switcher */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            {isRuleMode ? (
              <>
                <div className="flex items-center gap-1.5">
                  <Lock className="h-3 w-3 shrink-0 text-[#15803d] dark:text-emerald-400" />
                  <span className="font-mono-num truncate text-xs font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                    {rule.needsPct}/{rule.wantsPct}/{rule.savingsPct}{' '}
                    {t.dashboard.budgetRuleTargetRatioLabel}
                  </span>
                </div>
                {basisNote && (
                  <span className="block truncate text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {basisNote} · {formatMoney(basisAmount, currency)}
                  </span>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3 w-3 shrink-0 text-[#15803d] dark:text-emerald-400" />
                  <span className="truncate text-xs font-extrabold text-slate-900 dark:text-slate-100">
                    {t.dashboard.budgetRulePresetCustom} · {t.dashboard.budgetCompactTitle} &amp;{' '}
                    {t.dashboard.budgetRuleSavings}
                  </span>
                </div>
                <span className="font-mono-num block truncate text-[10px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                  {viewMode === 'plan'
                    ? t.dashboard.budgetRuleModePlan
                    : t.dashboard.budgetRuleModeActual}{' '}
                  · {formatMoney(activeData.total, currency)}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center rounded-lg bg-white/90 p-0.5 shadow-2xs ring-1 ring-emerald-900/10 dark:bg-slate-900 dark:ring-slate-700">
            <button
              type="button"
              onClick={() => setViewMode('plan')}
              className={`cursor-pointer rounded-md px-2 py-1 text-[10.5px] font-bold transition-all ${
                viewMode === 'plan'
                  ? 'bg-[#15803d] text-white dark:bg-emerald-600'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t.dashboard.budgetRuleModePlan}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('actual')}
              className={`cursor-pointer rounded-md px-2 py-1 text-[10.5px] font-bold transition-all ${
                viewMode === 'actual'
                  ? 'bg-[#15803d] text-white dark:bg-emerald-600'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t.dashboard.budgetRuleModeActual}
            </button>
          </div>
        </div>

        {/* Interactive Donut Pie Chart (Matching Income/Expense Pie Chart Style) */}
        <div className="rounded-xl border border-emerald-900/8 bg-white/90 px-3 py-3 dark:border-slate-700/70 dark:bg-slate-900/75">
          <div className="relative mx-auto flex h-44 w-44 shrink-0 items-center justify-center sm:h-48 sm:w-48">
            <svg
              viewBox="0 0 220 220"
              role="img"
              aria-label={`${rule.needsPct}/${rule.wantsPct}/${rule.savingsPct} ${t.dashboard.pieAriaSuffix}`}
              className="h-full w-full overflow-visible"
            >
              <defs>
                <radialGradient id={pieSheenId} cx="35%" cy="28%" r="72%">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
                  <stop offset="55%" stopColor="#ffffff" stopOpacity="0.04" />
                  <stop offset="100%" stopColor="#0f172a" stopOpacity="0.14" />
                </radialGradient>
                <filter id={pieShadowId} x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow
                    dx="0"
                    dy="4"
                    stdDeviation="4"
                    floodColor="#0f172a"
                    floodOpacity="0.22"
                  />
                </filter>
                <mask id={pieMaskId} maskUnits="userSpaceOnUse">
                  <circle
                    key={pieAnimKey}
                    cx={110}
                    cy={110}
                    r={71}
                    fill="none"
                    stroke="white"
                    strokeWidth={56}
                    transform="rotate(-90 110 110)"
                    strokeDasharray={447}
                    strokeDashoffset={barsReady ? undefined : 447}
                    className={barsReady ? 'animate-pie-sweep' : undefined}
                  />
                </mask>
              </defs>

              {/* Subtle ambient track ring */}
              <circle
                cx={110}
                cy={110}
                r={71}
                fill="none"
                stroke="currentColor"
                strokeWidth={34}
                className="text-slate-200/55 dark:text-slate-800/70"
              />

              <g mask={`url(#${pieMaskId})`}>
                {pieEntries.length === 1 ? (
                  (() => {
                    const { row } = pieEntries[0];
                    const isActive = activePieKey === row.key;
                    return (
                      <g
                        role="button"
                        tabIndex={0}
                        aria-label={row.label}
                        onMouseEnter={() => setHoveredBucket(row.key)}
                        onMouseLeave={() => setHoveredBucket(null)}
                        onClick={() => toggleBucketSelection(row.key)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleBucketSelection(row.key);
                          }
                        }}
                        style={{
                          transform: isActive ? 'scale(1.03)' : 'scale(1)',
                          transformOrigin: '110px 110px',
                          opacity: pieUsesTargetPreview && !isActive ? 0.72 : 1,
                          transition:
                            'transform 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 180ms ease-out',
                        }}
                        className="cursor-pointer focus:outline-none"
                      >
                        {isActive && (
                          <circle
                            cx={110}
                            cy={110}
                            r={94}
                            fill="none"
                            stroke={row.hexColor}
                            strokeWidth={3}
                            strokeOpacity={0.4}
                          />
                        )}
                        <circle
                          cx={110}
                          cy={110}
                          r={71}
                          fill="none"
                          stroke={row.hexColor}
                          strokeWidth={34}
                          filter={isActive ? `url(#${pieShadowId})` : undefined}
                        />
                        <circle
                          cx={110}
                          cy={110}
                          r={71}
                          fill="none"
                          stroke={`url(#${pieSheenId})`}
                          strokeWidth={34}
                          className="pointer-events-none"
                        />
                      </g>
                    );
                  })()
                ) : (
                  (() => {
                    let currentAngle = 0;
                    return pieEntries.map(({ row, value }) => {
                      const rawAngle = pieTotalValue > 0 ? (value / pieTotalValue) * 360 : 0;
                      const halfGap = Math.min(1.35, rawAngle * 0.22);
                      const startAngle = currentAngle + halfGap;
                      const endAngle = currentAngle + rawAngle - halfGap;
                      currentAngle += rawAngle;

                      const isActive = activePieKey === row.key;
                      const isDimmed = activePieKey !== null && !isActive;
                      const baseOpacity = pieUsesTargetPreview ? 0.78 : 1;
                      const slicePath = describeDonutSlice(
                        110,
                        110,
                        88,
                        54,
                        startAngle,
                        endAngle
                      );

                      return (
                        <g
                          key={row.key}
                          role="button"
                          tabIndex={0}
                          aria-label={`${row.label} ${
                            pieUsesTargetPreview ? row.targetPct : row.currentPct
                          }%`}
                          onMouseEnter={() => setHoveredBucket(row.key)}
                          onMouseLeave={() => setHoveredBucket(null)}
                          onClick={() => toggleBucketSelection(row.key)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleBucketSelection(row.key);
                            }
                          }}
                          style={{
                            transform: isActive
                              ? 'scale(1.055)'
                              : isDimmed
                              ? 'scale(0.985)'
                              : 'scale(1)',
                            transformOrigin: '110px 110px',
                            opacity: isDimmed ? 0.42 : isActive ? 1 : baseOpacity,
                            transition:
                              'transform 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 180ms ease-out',
                          }}
                          className="cursor-pointer focus:outline-none"
                        >
                          {isActive && (
                            <path
                              d={describeArc(110, 110, 93.5, startAngle, endAngle)}
                              fill="none"
                              stroke={row.hexColor}
                              strokeWidth={3}
                              strokeLinecap="round"
                              strokeOpacity={0.45}
                            />
                          )}
                          <path
                            d={slicePath}
                            fill={row.hexColor}
                            filter={isActive ? `url(#${pieShadowId})` : undefined}
                          />
                          <path
                            d={slicePath}
                            fill={`url(#${pieSheenId})`}
                            className="pointer-events-none"
                          />
                        </g>
                      );
                    });
                  })()
                )}
              </g>
            </svg>

            {/* Center Elevated Readout Disc */}
            <div
              key={`center-${pieAnimKey}`}
              role={activePieRow ? 'button' : undefined}
              tabIndex={activePieRow ? 0 : undefined}
              aria-label={activePieRow ? activePieRow.label : undefined}
              onClick={
                activePieRow
                  ? (e) => {
                      e.stopPropagation();
                      setHoveredBucket(null);
                      setSelectedBucket(null);
                    }
                  : undefined
              }
              onKeyDown={
                activePieRow
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        setHoveredBucket(null);
                        setSelectedBucket(null);
                      }
                    }
                  : undefined
              }
              className={`absolute flex h-[92px] w-[92px] flex-col items-center justify-center rounded-full border border-slate-200/80 bg-white/95 px-2 text-center shadow-sm backdrop-blur-xs sm:h-[98px] sm:w-[98px] dark:border-slate-700/80 dark:bg-slate-900/95 ${
                activePieRow
                  ? 'pointer-events-auto cursor-pointer focus:outline-none'
                  : 'pointer-events-none'
              } ${barsReady ? 'animate-pie-center' : 'opacity-0'}`}
            >
              {activePieRow ? (
                <>
                  <span className="flex max-w-full items-center justify-center gap-1">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: activePieRow.hexColor }}
                    />
                    <span className="truncate text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      {activePieRow.label}
                    </span>
                  </span>
                  <span className="font-mono-num mt-0.5 text-xs font-extrabold tabular-nums text-[#102A43] dark:text-slate-100">
                    {formatMoney(
                      pieUsesTargetPreview
                        ? isRuleMode
                          ? activePieRow.targetAmount
                          : 0
                        : activePieRow.currentAmount,
                      currency
                    )}
                  </span>
                  <span
                    className="font-mono-num mt-0.5 text-[10px] font-extrabold tabular-nums"
                    style={{ color: activePieRow.hexColor }}
                  >
                    {pieUsesTargetPreview
                      ? isRuleMode
                        ? `${activePieRow.targetPct}%`
                        : '0%'
                      : `${activePieRow.currentPct}%`}
                    {isRuleMode && !pieUsesTargetPreview && (
                      <span className="font-semibold text-slate-400 dark:text-slate-500">
                        /{activePieRow.targetPct}%
                      </span>
                    )}
                  </span>
                </>
              ) : (
                <>
                  <span className="max-w-full truncate text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    {pieUsesTargetPreview && isRuleMode
                      ? t.dashboard.budgetRuleTargetLabel
                      : viewMode === 'plan'
                      ? t.dashboard.budgetRuleModePlan
                      : t.dashboard.budgetRuleModeActual}
                  </span>
                  <span className="font-mono-num mt-0.5 text-xs font-extrabold tabular-nums text-[#102A43] dark:text-slate-100">
                    {formatMoney(
                      pieUsesTargetPreview && isRuleMode ? basisAmount : activeData.total,
                      currency
                    )}
                  </span>
                  <span className="font-mono-num mt-0.5 text-[9.5px] font-bold tabular-nums text-slate-400 dark:text-slate-500">
                    {isRuleMode
                      ? pieUsesTargetPreview
                        ? `${rule.needsPct}/${rule.wantsPct}/${rule.savingsPct}`
                        : `${displayShares.needs}/${displayShares.wants}/${displayShares.savings}%`
                      : hasActualOrPlanData
                      ? `${customBudgetSharePct}/${customSavingsSharePct}%`
                      : '0/0%'}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Compact Legend Row */}
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[10.5px]">
            {bucketRows.map((row) => (
              <button
                key={`leg-${row.key}`}
                type="button"
                onClick={() => toggleBucketSelection(row.key)}
                className={`flex cursor-pointer items-center gap-1 font-bold transition-opacity ${
                  activePieKey && activePieKey !== row.key
                    ? 'opacity-50'
                    : 'opacity-100'
                } text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white`}
              >
                <span className={`h-2 w-2 rounded-full ${row.dotClass}`} />
                <span>{row.label}</span>
                <span className="font-mono-num text-slate-400 dark:text-slate-500">
                  {pieUsesTargetPreview
                    ? isRuleMode
                      ? `${row.targetPct}%`
                      : '0%'
                    : `${row.currentPct}%`}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Rule Lock Hint (Structured Rules Only) */}
        {isRuleMode && (
          <p className="mt-2 px-0.5 text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
            {incomeBasisForLock > 0
              ? t.dashboard.budgetRuleLockedHint
              : t.dashboard.budgetRuleEnterIncomeHint}
          </p>
        )}

        {/* Clickable Accordion Rows — Rule Mode: Needs -> Wants -> Savings | Custom Mode: Budget -> Savings */}
        <div className="mt-2.5 space-y-2">
          {bucketRows.map((row) => {
            const isSelected = selectedBucket === row.key;
            const compareActual = isRuleMode ? row.currentAmount : row.actualProgressAmount;
            const diff = compareActual - row.targetAmount;
            const absDiff = Math.abs(diff);
            const isOverExpense = !row.isSavings && row.targetAmount > 0 && diff > 1;
            const isShortSavings =
              isRuleMode && row.isSavings && row.targetAmount > 0 && diff < -1;
            const isOnTarget = row.targetAmount > 0 && absDiff <= 1;

            const fillPct =
              row.targetAmount > 0
                ? Math.min(100, Math.max(0, (compareActual / row.targetAmount) * 100))
                : compareActual > 0
                ? 100
                : 0;

            let statusText = '';
            let statusColor = 'text-slate-500 dark:text-slate-400';

            if (isRuleMode) {
              if (row.targetAmount > 0) {
                if (isOnTarget) {
                  statusText = t.dashboard.budgetRuleOnTarget;
                  statusColor = 'text-[#15803d] dark:text-emerald-400';
                } else if (row.isSavings) {
                  if (diff > 1) {
                    statusText = `${t.dashboard.budgetRuleExtraSaved} +${formatMoney(absDiff, currency)}`;
                    statusColor = 'text-[#15803d] dark:text-emerald-400';
                  } else {
                    statusText = `${t.dashboard.budgetRuleShortBy} ${formatMoney(absDiff, currency)}`;
                    statusColor = 'text-amber-600 dark:text-amber-400';
                  }
                } else if (diff > 1) {
                  statusText = `${t.dashboard.budgetRuleOverBy} ${formatMoney(absDiff, currency)}`;
                  statusColor = 'text-rose-600 dark:text-rose-400';
                } else {
                  statusText = `${formatMoney(absDiff, currency)} ${t.dashboard.budgetRuleRoomLeft}`;
                  statusColor = 'text-slate-500 dark:text-slate-400';
                }
              }
            } else if (row.isSavings) {
              if (row.targetAmount > 0) {
                if (compareActual >= row.targetAmount) {
                  statusText = t.dashboard.goalDoneShort;
                  statusColor = 'text-[#15803d] dark:text-emerald-400';
                } else {
                  statusText = `${formatMoney(row.targetAmount - compareActual, currency)} ${t.modals.remainingShort}`;
                  statusColor = 'text-slate-500 dark:text-slate-400';
                }
              }
            } else if (row.targetAmount > 0) {
              if (diff > 1) {
                statusText = `${t.dashboard.budgetOverBadge} ${formatMoney(absDiff, currency)}`;
                statusColor = 'text-rose-600 dark:text-rose-400';
              } else {
                statusText = `${t.dashboard.leftLabel} ${formatMoney(absDiff, currency)}`;
                statusColor = 'text-slate-500 dark:text-slate-400';
              }
            }

            return (
              <div key={row.key}>
                <button
                  type="button"
                  onClick={() => toggleBucketSelection(row.key)}
                  className={`w-full cursor-pointer rounded-xl border p-2.5 text-left transition-all active:scale-[0.99] ${
                    isSelected
                      ? row.ringActiveClass
                      : 'border-emerald-900/8 bg-white/85 hover:border-emerald-300 hover:bg-white dark:border-slate-700/70 dark:bg-slate-900/55 dark:hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${row.iconBgClass}`}
                      >
                        {row.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-extrabold text-slate-800 dark:text-slate-100">
                            {row.label}
                          </span>
                          <span className="font-mono-num shrink-0 text-[10.5px] font-bold tabular-nums text-slate-500 dark:text-slate-400">
                            {row.currentPct}%
                            {isRuleMode && (
                              <span className="font-normal text-slate-400 dark:text-slate-500">
                                /{row.targetPct}%
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {statusText && (
                        <span
                          className={`font-mono-num text-[10.5px] font-bold tabular-nums ${statusColor}`}
                        >
                          {statusText}
                        </span>
                      )}
                      <ChevronDown
                        className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                          isSelected ? 'rotate-180 text-slate-700 dark:text-slate-200' : ''
                        }`}
                      />
                    </div>
                  </div>

                  <div className="my-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                    <div
                      className={`goal-bar-fill h-full rounded-full ${
                        isOverExpense
                          ? 'bg-rose-500 dark:bg-rose-400'
                          : isShortSavings
                          ? 'bg-amber-500 dark:bg-amber-400'
                          : row.barClass
                      }`}
                      style={{ width: `${barsReady ? fillPct : 0}%` }}
                    />
                  </div>

                  <div className="font-mono-num flex items-center justify-between gap-2 text-[10.5px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                    <span>{formatMoney(compareActual, currency)}</span>
                    <span>
                      {!isRuleMode && !row.isSavings
                        ? t.dashboard.budgetCompactTitle
                        : t.dashboard.budgetRuleTargetLabel}
                      : {formatMoney(row.targetAmount, currency)}
                    </span>
                  </div>
                </button>

                {/* Inline Expanded Categories / Saving Goals directly beneath the clicked bucket */}
                {isSelected && renderInlineBucketCategories(row.key)}
              </div>
            );
          })}
        </div>
      </div>

      {/* 2 & 3. Monthly Income Basis + Category Classification (Structured Rules Only) */}
      {isRuleMode && (
        <>
          <div
            className={`rounded-2xl border p-3.5 ${
              incomeBasisForLock <= 0
                ? 'border-amber-300/90 bg-amber-50/60 dark:border-amber-700/60 dark:bg-amber-950/20'
                : 'border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-950/50'
            }`}
          >
        <label className="mb-1.5 block text-xs font-extrabold text-slate-800 dark:text-slate-100">
          {t.dashboard.budgetRuleMonthlyIncomeLabel}
        </label>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs font-bold text-slate-400">
              {currency}
            </span>
            <input
              type="number"
              min={0}
              inputMode="decimal"
              disabled={isReadOnly}
              value={incomeDraft}
              onChange={(e) => setIncomeDraft(e.target.value)}
              onBlur={handleCommitIncome}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              placeholder={t.dashboard.budgetRuleMonthlyIncomePlaceholder}
              className="font-mono-num w-full rounded-xl border border-slate-200 bg-white py-1.5 pr-3 pl-7 text-xs font-bold text-slate-900 tabular-nums placeholder:font-sans placeholder:font-medium placeholder:text-slate-400 focus:border-[#15803d] focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          {!isReadOnly && Number(incomeDraft || 0) !== rule.expectedIncome && (
            <button
              type="button"
              onClick={handleCommitIncome}
              className="shrink-0 cursor-pointer rounded-xl bg-[#15803d] px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#14532d] dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              {t.dashboard.budgetRuleSaveBtn}
            </button>
          )}
        </div>
      </div>

      {/* 3. Collapsible Category Classification (Needs vs Wants) */}
      <div className="rounded-2xl border border-slate-200/80 bg-[#F4FAF6]/70 p-3 dark:border-slate-800 dark:bg-slate-950/40">
        <button
          type="button"
          onClick={() => setShowCategoryMapper((prev) => !prev)}
          className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
        >
          <div className="min-w-0">
            <span className="block text-xs font-extrabold text-slate-800 dark:text-slate-100">
              {t.dashboard.budgetRuleCategoryMapTitle}
            </span>
            <span className="block truncate text-[10.5px] text-slate-500 dark:text-slate-400">
              {t.dashboard.budgetRuleCategoryMapHint}
            </span>
          </div>
          {showCategoryMapper ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>

        {showCategoryMapper && (
          <div className="mt-2.5 border-t border-emerald-900/8 pt-2.5 dark:border-slate-800">
            {primaryCategories.length === 0 && extraCategories.length === 0 ? (
              <p className="py-2 text-center text-xs text-slate-400 dark:text-slate-500">
                {t.dashboard.budgetRuleNoCategoriesHint}
              </p>
            ) : (
              <div className="space-y-1.5">
                {primaryCategories.map((item) => renderCategoryTagRow(item.name, item.amount))}

                {extraCategories.length > 0 && (
                  <>
                    {primaryCategories.length > 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowExtraCategories((prev) => !prev)}
                          className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-bold text-slate-500 transition-colors hover:bg-white/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
                        >
                          <span>
                            +{extraCategories.length}{' '}
                            {lang === 'bn' ? 'টি আরও খাত' : 'more categories'}
                          </span>
                          {showExtraCategories ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                        {showExtraCategories &&
                          extraCategories.map((cat) => renderCategoryTagRow(cat))}
                      </>
                    ) : (
                      extraCategories.map((cat) => renderCategoryTagRow(cat))
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
};
