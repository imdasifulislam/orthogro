import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslation } from '../i18n';
import type { CurrencySymbol, DrilldownType, Transaction } from '../types';
import { formatDisplayDate, formatMoney, getTodayISO } from '../utils/format';

export interface NetWorthSummaryData {
  availableCashBalance: number;
  totalSavings: number;
  totalLend: number;
  totalBorrow: number;
  lendCount: number;
  borrowCount: number;
  activeLendItems: Array<{
    tx: Transaction;
    due: number;
    personName?: string;
    entryCount?: number;
  }>;
  activeBorrowItems: Array<{
    tx: Transaction;
    due: number;
    personName?: string;
    entryCount?: number;
  }>;
  totalAssets: number;
  netWorth: number;
  grossMagnitude: number;
}

export type NetWorthFocusSection = 'wallets' | 'savings' | 'liabilities';

interface NetWorthOverviewPanelProps {
  summary: NetWorthSummaryData;
  transactions: Transaction[];
  wallets: string[];
  savingsList: string[];
  walletBalances: Record<string, number>;
  currency: CurrencySymbol;
  focusSection?: NetWorthFocusSection | null;
  onSelectDrilldown?: (type: DrilldownType, key?: string | null) => void;
  onInspectDebt: (tx: Transaction) => void;
  onClose: () => void;
}

export const NetWorthOverviewPanel: React.FC<NetWorthOverviewPanelProps> = ({
  summary,
  wallets,
  savingsList,
  walletBalances,
  currency,
  focusSection = null,
  onSelectDrilldown,
  onInspectDebt,
  onClose,
}) => {
  const { lang, t } = useTranslation();
  const tooltipId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const todayISO = getTodayISO();

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>((): Record<string, boolean> => {
    if (focusSection === 'wallets') return { wallets: true };
    if (focusSection === 'savings') return { savings_investments: true };
    if (focusSection === 'liabilities') return { borrowed_main: true };
    return {};
  });
  const [highlightedSection, setHighlightedSection] = useState<NetWorthFocusSection | null>(null);
  const [ratioHoverOpen, setRatioHoverOpen] = useState(false);
  const [ratioPinnedOpen, setRatioPinnedOpen] = useState(false);
  const ratioBadgeRef = useRef<HTMLButtonElement | null>(null);
  const ratioPopoverRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const walletsGroupRef = useRef<HTMLDivElement | null>(null);
  const savingsGroupRef = useRef<HTMLDivElement | null>(null);
  const liabilitiesSectionRef = useRef<HTMLElement | null>(null);
  const showRatioPopup = ratioHoverOpen || ratioPinnedOpen;

  useEffect(() => {
    if (!focusSection) return;
    const expandKey =
      focusSection === 'wallets'
        ? 'wallets'
        : focusSection === 'savings'
        ? 'savings_investments'
        : 'borrowed_main';
    setExpandedIds((prev) => ({ ...prev, [expandKey]: true }));
    setHighlightedSection(focusSection);

    const scrollTimer = window.setTimeout(() => {
      const container = scrollContainerRef.current;
      const targetEl =
        focusSection === 'wallets'
          ? walletsGroupRef.current
          : focusSection === 'savings'
          ? savingsGroupRef.current
          : liabilitiesSectionRef.current;
      if (container && targetEl) {
        const containerRect = container.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const topOffset = container.scrollTop + (targetRect.top - containerRect.top) - 8;
        container.scrollTo({ top: Math.max(0, topOffset), behavior: 'smooth' });
      }
    }, 80);

    const clearHighlightTimer = window.setTimeout(() => {
      setHighlightedSection(null);
    }, 1300);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearHighlightTimer);
    };
  }, [focusSection]);

  useEffect(() => {
    if (!showRatioPopup) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (ratioBadgeRef.current?.contains(target) || ratioPopoverRef.current?.contains(target))
      ) {
        return;
      }
      setRatioPinnedOpen(false);
      setRatioHoverOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRatioPinnedOpen(false);
        setRatioHoverOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showRatioPopup]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Ratio calculations for hero card
  const positiveAssets = Math.max(0, summary.totalAssets);
  const positiveLiabilities = Math.max(0, summary.totalBorrow);
  const combinedMagnitude = positiveAssets + positiveLiabilities;
  const assetPct =
    combinedMagnitude > 0 ? Math.round((positiveAssets / combinedMagnitude) * 100) : 50;
  const liabilityPct = combinedMagnitude > 0 ? 100 - assetPct : 0;

  // Asset breakdown items: Wallets & Cash first, then Savings & Investments, then Lent
  const assetGroups = useMemo(() => {
    return [
      {
        id: 'wallets',
        name: t.modals.walletsAndCash,
        amount: summary.availableCashBalance,
        emptyText: '',
        subHint: t.modals.tapToViewAccounts,
        children: wallets.map((w) => ({
          key: `wal-${w}`,
          label: w,
          value: walletBalances[w] || 0,
          onClick: () => onSelectDrilldown?.('wallet', w),
        })),
      },
      {
        id: 'savings_investments',
        name: t.dashboard.savingsInvestments,
        amount: summary.totalSavings,
        emptyText: t.modals.noSavingsAccounts,
        subHint: t.modals.tapToViewAccounts,
        children: savingsList.map((s) => ({
          key: `sav-${s}`,
          label: s,
          value: walletBalances[s] || 0,
          onClick: () => onSelectDrilldown?.('savings', s),
        })),
      },
      {
        id: 'lent',
        name: t.dashboard.lentReceivable,
        amount: summary.totalLend,
        emptyText: t.modals.noActiveLent,
        subHint: t.modals.tapToViewRecords,
        children: summary.activeLendItems.map(({ tx, due, personName, entryCount }) => ({
          key: `lend-${tx.id}`,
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
      },
    ];
  }, [
    summary.totalSavings,
    summary.availableCashBalance,
    summary.totalLend,
    summary.activeLendItems,
    savingsList,
    wallets,
    walletBalances,
    onSelectDrilldown,
    onInspectDebt,
    onClose,
    t.dashboard.savingsInvestments,
    t.dashboard.lentReceivable,
    t.modals.walletsAndCash,
    t.modals.noSavingsAccounts,
    t.modals.noActiveLent,
    t.modals.tapToViewAccounts,
    t.modals.tapToViewRecords,
  ]);

  const positiveAssetsSum = useMemo(
    () => assetGroups.reduce((sum, g) => sum + Math.max(0, g.amount), 0),
    [assetGroups]
  );

  const isNegativeNetWorth = summary.netWorth < 0;

  return (
    <div
      ref={scrollContainerRef}
      className="no-scrollbar min-h-0 flex-1 space-y-3.5 overflow-y-auto pr-0.5 pb-1"
    >
      {/* 1. Hero Net Worth, Assets & Liabilities Overview */}
      <div className="relative">
        <section className="net-worth-card relative overflow-hidden rounded-[20px] px-4 py-3.5 text-white sm:px-5">
          <div className="relative z-10">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400 sm:text-xs">
                {t.dashboard.netWorth}
              </span>
              <span className="shrink-0 text-[11px] font-medium text-slate-400/80 sm:text-xs">
                {formatDisplayDate(todayISO, lang)}
              </span>
            </div>

            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono-num min-w-0 truncate text-[24px] leading-tight font-bold tracking-tight tabular-nums sm:text-[28px]">
                {formatMoney(summary.netWorth, currency)}
              </div>
              {combinedMagnitude > 0 && (
                <button
                  ref={ratioBadgeRef}
                  type="button"
                  aria-expanded={showRatioPopup}
                  aria-describedby={showRatioPopup ? `nw-ratio-tip-${tooltipId}` : undefined}
                  onMouseEnter={() => setRatioHoverOpen(true)}
                  onMouseLeave={() => setRatioHoverOpen(false)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRatioPinnedOpen((prev) => !prev);
                  }}
                  className={`font-mono-num inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                    isNegativeNetWorth
                      ? 'bg-rose-400/20 text-rose-200 hover:bg-rose-400/30'
                      : 'bg-emerald-400/20 text-emerald-200 hover:bg-emerald-400/30'
                  }`}
                >
                  <span aria-hidden="true">{isNegativeNetWorth ? '▼' : '▲'}</span>
                  <span>
                    {isNegativeNetWorth
                      ? `${t.modals.debtRatioPrefix} ${liabilityPct}%`
                      : `${t.modals.assetsRatioPrefix} ${assetPct}%`}
                  </span>
                </button>
              )}
            </div>

            {/* 2-Color Assets vs Liabilities Ratio Bar */}
            <div
              className="mb-2.5 flex h-[3px] w-full overflow-hidden rounded-full bg-white/14"
              aria-label={`${t.modals.totalAssetsLabel} ${assetPct}%, ${t.modals.totalLiabilitiesLabel} ${liabilityPct}%`}
            >
              {combinedMagnitude > 0 ? (
                <>
                  {positiveAssets > 0 && (
                    <div
                      style={{ width: `${assetPct}%` }}
                      className="h-full bg-[#22C55E] transition-all duration-300"
                    />
                  )}
                  {positiveLiabilities > 0 && (
                    <div
                      style={{ width: `${liabilityPct}%` }}
                      className="h-full bg-[#F87171] transition-all duration-300"
                    />
                  )}
                </>
              ) : (
                <div className="h-full w-full bg-white/15" />
              )}
            </div>

            {/* 2-Column Compact Stat Boxes */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-white/12 bg-white/[0.08] px-2.5 py-1.5">
                <div className="text-[10px] font-medium leading-tight text-slate-300">
                  {t.modals.totalAssetsLabel}
                </div>
                <div className="font-mono-num mt-0.5 truncate text-[13px] font-bold leading-tight tabular-nums text-white sm:text-sm">
                  {formatMoney(summary.totalAssets, currency)}
                </div>
              </div>
              <div className="rounded-xl border border-white/12 bg-white/[0.08] px-2.5 py-1.5">
                <div className="text-[10px] font-medium leading-tight text-slate-300">
                  {t.modals.totalLiabilitiesLabel}
                </div>
                <div className="font-mono-num mt-0.5 truncate text-[13px] font-bold leading-tight tabular-nums text-white sm:text-sm">
                  {formatMoney(summary.totalBorrow, currency)}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Ratio Explanation Popover (Hover + Tap) */}
        {showRatioPopup && combinedMagnitude > 0 && (
          <div
            ref={ratioPopoverRef}
            id={`nw-ratio-tip-${tooltipId}`}
            role="tooltip"
            onMouseEnter={() => setRatioHoverOpen(true)}
            onMouseLeave={() => setRatioHoverOpen(false)}
            className="absolute top-[66px] right-4 z-30 w-64 rounded-xl border border-slate-200/95 bg-white/98 p-3 text-left shadow-xl ring-1 ring-black/5 backdrop-blur-md sm:right-5 dark:border-slate-700 dark:bg-slate-900/98 dark:ring-white/10"
          >
            <div className="text-xs font-bold text-[#102A43] dark:text-slate-100">
              {t.modals.balanceSheetRatioTitle}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
              {t.modals.balanceSheetRatioDesc}
            </p>
            <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-[11px] dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  {t.modals.totalAssetsLabel}
                </span>
                <span className="font-mono-num font-bold tabular-nums text-[#146C43] dark:text-emerald-400">
                  {assetPct}% · {formatMoney(summary.totalAssets, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  {t.modals.totalLiabilitiesLabel}
                </span>
                <span className="font-mono-num font-bold tabular-nums text-[#D94848] dark:text-rose-400">
                  {liabilityPct}% · {formatMoney(summary.totalBorrow, currency)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Asset Breakdown */}
      <section className="rounded-[18px] border border-slate-200/90 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h4 className="truncate text-sm font-bold text-[#102A43] dark:text-slate-100">
            {t.modals.assetBreakdownTitle}
          </h4>
          <span className="font-mono-num shrink-0 text-xs font-bold tabular-nums text-[#146C43] dark:text-emerald-400">
            {formatMoney(summary.totalAssets, currency)}
          </span>
        </div>

        <div className="space-y-2">
          {assetGroups.map((group) => {
            const pctNum =
              positiveAssetsSum > 0 && group.amount > 0
                ? (group.amount / positiveAssetsSum) * 100
                : 0;
            const pctLabel = pctNum.toFixed(1);
            const isExpanded = Boolean(expandedIds[group.id]);

            const isHighlighted =
              (group.id === 'wallets' && highlightedSection === 'wallets') ||
              (group.id === 'savings_investments' && highlightedSection === 'savings');

            return (
              <div
                key={group.id}
                ref={
                  group.id === 'wallets'
                    ? walletsGroupRef
                    : group.id === 'savings_investments'
                    ? savingsGroupRef
                    : undefined
                }
                className={`overflow-hidden rounded-xl border bg-[#F8FAF9] transition-all duration-300 dark:bg-slate-950/60 ${
                  isHighlighted
                    ? 'border-[#16845B] ring-2 ring-[#16845B]/30 dark:border-emerald-400 dark:ring-emerald-400/30'
                    : 'border-slate-200/80 hover:border-emerald-300/70 dark:border-slate-800 dark:hover:border-emerald-500/35'
                }`}
              >
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => toggleExpand(group.id)}
                  className="w-full cursor-pointer px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#16845B]"
                >
                  <div className="flex items-center justify-between gap-2 text-[13px] font-bold text-[#102A43] dark:text-slate-100">
                    <span className="truncate">{group.name}</span>
                    <span className="font-mono-num shrink-0 tabular-nums">
                      {formatMoney(group.amount, currency)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                      <span>
                        {group.subHint} ({group.children.length})
                      </span>
                    </span>
                    <span className="font-mono-num font-semibold tabular-nums">
                      {pctLabel}%
                    </span>
                  </div>
                  <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-[#146C43] transition-all duration-300 dark:bg-emerald-500"
                      style={{ width: `${Math.min(100, Math.max(0, pctNum))}%` }}
                    />
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-dashed border-slate-200/90 px-3 py-2 dark:border-slate-800">
                    {group.children.length === 0 ? (
                      <p className="py-1 text-[11px] text-slate-400 dark:text-slate-500">
                        {group.emptyText}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {group.children.map((ch) => (
                          <button
                            key={ch.key}
                            type="button"
                            onClick={ch.onClick}
                            className="flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-left text-xs shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition-colors hover:border-emerald-300/80 hover:bg-emerald-50/20 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-emerald-700/60 dark:hover:bg-slate-800/80"
                          >
                            <span className="truncate text-slate-600 dark:text-slate-300">
                              {ch.label}
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <span className="font-mono-num font-semibold tabular-nums text-[#102A43] dark:text-slate-100">
                                {formatMoney(ch.value, currency)}
                              </span>
                              <ChevronRight className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Liabilities Breakdown */}
      <section
        ref={liabilitiesSectionRef}
        className={`rounded-[18px] border bg-white p-3.5 shadow-xs transition-all duration-300 dark:bg-slate-900 ${
          highlightedSection === 'liabilities'
            ? 'border-rose-400 ring-2 ring-rose-500/25 dark:border-rose-500 dark:ring-rose-500/30'
            : 'border-slate-200/90 dark:border-slate-800'
        }`}
      >
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h4 className="truncate text-sm font-bold text-[#102A43] dark:text-slate-100">
            {t.modals.liabilitiesBreakdownTitle}
          </h4>
          <span className="font-mono-num shrink-0 text-xs font-bold tabular-nums text-[#D94848] dark:text-rose-400">
            {formatMoney(summary.totalBorrow, currency)}
          </span>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-[#F8FAF9] transition-colors hover:border-rose-300/70 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-rose-500/35">
          <button
            type="button"
            aria-expanded={Boolean(expandedIds.borrowed_main)}
            onClick={() => toggleExpand('borrowed_main')}
            className="w-full cursor-pointer px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-500"
          >
            <div className="flex items-center justify-between gap-2 text-[13px] font-bold text-[#102A43] dark:text-slate-100">
              <span className="truncate">{t.modals.borrowedDues}</span>
              <span className="font-mono-num shrink-0 tabular-nums">
                {formatMoney(summary.totalBorrow, currency)}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                    expandedIds.borrowed_main ? 'rotate-180' : ''
                  }`}
                />
                <span>
                  {t.modals.tapToViewRecords} ({summary.borrowCount})
                </span>
              </span>
              <span className="font-mono-num font-semibold tabular-nums">
                {summary.totalBorrow > 0 ? '100.0%' : '0.0%'}
              </span>
            </div>
            <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-[#DC2626] transition-all duration-300 dark:bg-rose-500"
                style={{ width: summary.totalBorrow > 0 ? '100%' : '0%' }}
              />
            </div>
          </button>

          {expandedIds.borrowed_main && (
            <div className="border-t border-dashed border-slate-200/90 px-3 py-2 dark:border-slate-800">
              {summary.activeBorrowItems.length === 0 ? (
                <p className="py-1 text-[11px] text-slate-400 dark:text-slate-500">
                  {t.modals.noActiveBorrowed}
                </p>
              ) : (
                <div className="space-y-2">
                  {summary.activeBorrowItems.map(({ tx, due, personName, entryCount }) => (
                    <button
                      key={`borrow-${tx.id}`}
                      type="button"
                      onClick={() => {
                        onClose();
                        onInspectDebt(tx);
                      }}
                      className="flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-left text-xs shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition-colors hover:border-rose-300/80 hover:bg-rose-50/20 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-rose-700/60 dark:hover:bg-slate-800/80"
                    >
                      <span className="truncate text-slate-600 dark:text-slate-300">
                        {personName || tx.title || t.dashboard.borrowedPayable}
                        {entryCount && entryCount > 1 ? (
                          <span className="ml-1.5 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                            ({entryCount})
                          </span>
                        ) : null}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <span className="font-mono-num font-semibold tabular-nums text-[#D94848] dark:text-rose-400">
                          {formatMoney(due, currency)}
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
