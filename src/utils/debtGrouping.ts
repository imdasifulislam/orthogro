import type { Transaction } from '../types';

export interface GroupedDebtPerson {
  personKey: string;
  personName: string;
  type: 'lend' | 'borrow';
  totalOriginal: number;
  totalDue: number;
  totalPaid: number;
  entryCount: number;
  activeEntryCount: number;
  latestRawDate: string;
  latestWallet?: string;
  entries: Transaction[];
  activeEntries: Transaction[];
  representativeTx: Transaction;
  isFullyResolved: boolean;
}

export interface DebtLedgerEvent {
  id: string;
  kind: 'debt' | 'payment';
  amount: number;
  date: string;
  rawDate: string;
  wallet?: string;
  note?: string;
  tx: Transaction;
}

export interface PersonDebtLedger {
  personKey: string;
  personName: string;
  type: 'lend' | 'borrow';
  entries: Transaction[];
  activeEntries: Transaction[];
  payments: Transaction[];
  timeline: DebtLedgerEvent[];
  totalOriginal: number;
  totalDue: number;
  totalPaid: number;
  isFullyResolved: boolean;
}

export interface DebtPersonSuggestion {
  personKey: string;
  name: string;
  activeSameTypeDue: number;
  activeOppositeTypeDue: number;
  totalEntries: number;
  latestRawDate: string;
}

export function normalizeDebtPersonKey(name?: string | null): string {
  return (name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getTxRemainingDue(tx: Transaction): number {
  if (tx.resolved) return 0;
  const raw = tx.remainingBalance !== undefined ? tx.remainingBalance : tx.amount;
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

function compareNewestFirst(a: Transaction, b: Transaction): number {
  const dateDiff = (b.rawDate || '').localeCompare(a.rawDate || '');
  if (dateDiff !== 0) return dateDiff;
  return (b.id || '').localeCompare(a.id || '');
}

function compareOldestFirst(a: Transaction, b: Transaction): number {
  const dateDiff = (a.rawDate || '').localeCompare(b.rawDate || '');
  if (dateDiff !== 0) return dateDiff;
  return (a.id || '').localeCompare(b.id || '');
}

function isGenericFallbackTitle(title: string): boolean {
  const norm = normalizeDebtPersonKey(title);
  return (
    !norm ||
    norm === 'lend' ||
    norm === 'borrow' ||
    norm === 'lent' ||
    norm === 'borrowed' ||
    norm === 'ধার দেওয়া' ||
    norm === 'ধার দেওয়া' ||
    norm === 'ধার নেওয়া' ||
    norm === 'ধার নেওয়া'
  );
}

/**
 * Groups active (unsettled) lend or borrow transactions by normalized person name.
 * Each returned item contains combined totals and a representative Transaction so
 * existing inspect/resolve flows continue working seamlessly.
 */
export function groupActiveDebtsByPerson(
  transactions: Transaction[],
  type: 'lend' | 'borrow',
  fallbackLabel?: string
): GroupedDebtPerson[] {
  const allGroups = groupAllDebtsByPerson(transactions, type, fallbackLabel);
  return allGroups
    .filter((g) => g.totalDue > 0 && !g.isFullyResolved)
    .sort((a, b) => b.totalDue - a.totalDue || b.latestRawDate.localeCompare(a.latestRawDate));
}

/**
 * Groups ALL (active + settled) lend or borrow transactions by normalized person name.
 * Active people appear first (sorted by highest remaining due), followed by settled people
 * (sorted by most recent date).
 */
export function groupAllDebtsByPerson(
  transactions: Transaction[],
  type: 'lend' | 'borrow',
  fallbackLabel?: string
): GroupedDebtPerson[] {
  const map = new Map<string, Transaction[]>();

  transactions.forEach((tx) => {
    if (tx.type !== type) return;
    const rawName = (tx.title || '').trim();
    const key = normalizeDebtPersonKey(rawName) || `__unnamed_${tx.id}`;
    const existing = map.get(key);
    if (existing) {
      existing.push(tx);
    } else {
      map.set(key, [tx]);
    }
  });

  const groups: GroupedDebtPerson[] = [];

  map.forEach((entries, personKey) => {
    const sortedNewest = [...entries].sort(compareNewestFirst);
    const activeEntries = sortedNewest.filter((tx) => !tx.resolved && getTxRemainingDue(tx) > 0);
    const totalOriginal = Number(
      entries.reduce((sum, tx) => sum + (Number.isFinite(tx.amount) ? tx.amount : 0), 0).toPrecision(12)
    );
    const totalDue = Number(
      activeEntries.reduce((sum, tx) => sum + getTxRemainingDue(tx), 0).toPrecision(12)
    );
    const totalPaid = Number(Math.max(0, totalOriginal - totalDue).toPrecision(12));
    const latestTx = activeEntries[0] || sortedNewest[0];
    const displayName =
      (latestTx?.title || '').trim() || fallbackLabel || (type === 'lend' ? 'Lent' : 'Borrowed');

    groups.push({
      personKey,
      personName: displayName,
      type,
      totalOriginal,
      totalDue,
      totalPaid,
      entryCount: entries.length,
      activeEntryCount: activeEntries.length,
      latestRawDate: latestTx?.rawDate || '',
      latestWallet: latestTx?.wallet,
      entries: sortedNewest,
      activeEntries,
      representativeTx: latestTx,
      isFullyResolved: totalDue <= 0,
    });
  });

  return groups.sort((a, b) => {
    if (a.isFullyResolved !== b.isFullyResolved) {
      return a.isFullyResolved ? 1 : -1;
    }
    if (!a.isFullyResolved && b.totalDue !== a.totalDue) {
      return b.totalDue - a.totalDue;
    }
    return b.latestRawDate.localeCompare(a.latestRawDate);
  });
}

/**
 * Returns the full unified ledger for a given person & debt type, combining
 * every lend/borrow entry and every linked partial_payment into a chronological timeline.
 */
export function getPersonDebtLedger(
  allTransactions: Transaction[],
  anchorTx: Transaction
): PersonDebtLedger {
  const type: 'lend' | 'borrow' = anchorTx.type === 'lend' ? 'lend' : 'borrow';
  const anchorKey = normalizeDebtPersonKey(anchorTx.title);

  const matchingEntries = allTransactions
    .filter((tx) => {
      if (tx.type !== type) return false;
      if (!anchorKey) return tx.id === anchorTx.id;
      return normalizeDebtPersonKey(tx.title) === anchorKey;
    })
    .sort(compareNewestFirst);

  const entries = matchingEntries.length > 0 ? matchingEntries : [anchorTx];
  const entryIds = new Set(entries.map((tx) => tx.id));

  const payments = allTransactions
    .filter((tx) => tx.type === 'partial_payment' && tx.parentId && entryIds.has(tx.parentId))
    .sort(compareNewestFirst);

  const activeEntries = entries.filter((tx) => !tx.resolved && getTxRemainingDue(tx) > 0);
  const totalOriginal = Number(
    entries.reduce((sum, tx) => sum + (Number.isFinite(tx.amount) ? tx.amount : 0), 0).toPrecision(12)
  );
  const totalDue = Number(
    activeEntries.reduce((sum, tx) => sum + getTxRemainingDue(tx), 0).toPrecision(12)
  );
  const totalPaid = Number(Math.max(0, totalOriginal - totalDue).toPrecision(12));

  const timeline: DebtLedgerEvent[] = [
    ...entries.map((tx): DebtLedgerEvent => ({
      id: `debt-${tx.id}`,
      kind: 'debt',
      amount: tx.amount,
      date: tx.date,
      rawDate: tx.rawDate || '',
      wallet: tx.wallet,
      note:
        tx.note && normalizeDebtPersonKey(tx.note) !== normalizeDebtPersonKey(tx.title)
          ? tx.note
          : undefined,
      tx,
    })),
    ...payments.map((tx): DebtLedgerEvent => ({
      id: `pay-${tx.id}`,
      kind: 'payment',
      amount: tx.amount,
      date: tx.date,
      rawDate: tx.rawDate || '',
      wallet: tx.wallet,
      note: tx.note,
      tx,
    })),
  ].sort((a, b) => {
    const dateDiff = (b.rawDate || '').localeCompare(a.rawDate || '');
    if (dateDiff !== 0) return dateDiff;
    // Show payments above debt entries if recorded on the exact same date
    if (a.kind !== b.kind) return a.kind === 'payment' ? -1 : 1;
    return (b.tx.id || '').localeCompare(a.tx.id || '');
  });

  return {
    personKey: anchorKey || `__unnamed_${anchorTx.id}`,
    personName: (entries[0]?.title || anchorTx.title || '').trim(),
    type,
    entries,
    activeEntries,
    payments,
    timeline,
    totalOriginal,
    totalDue,
    totalPaid,
    isFullyResolved: totalDue <= 0,
  };
}

/**
 * Returns unresolved entries for a person & type sorted oldest-first (FIFO)
 * so partial/full payments settle the oldest open debt records automatically.
 */
export function getPersonOpenDebtsFIFO(
  allTransactions: Transaction[],
  anchorTx: Transaction
): Transaction[] {
  const type: 'lend' | 'borrow' = anchorTx.type === 'lend' ? 'lend' : 'borrow';
  const anchorKey = normalizeDebtPersonKey(anchorTx.title);

  return allTransactions
    .filter((tx) => {
      if (tx.type !== type || tx.resolved) return false;
      if (getTxRemainingDue(tx) <= 0) return false;
      if (!anchorKey) return tx.id === anchorTx.id;
      return normalizeDebtPersonKey(tx.title) === anchorKey;
    })
    .sort(compareOldestFirst);
}

/**
 * Computes combined remaining due for a person & type.
 */
export function getPersonRemainingDue(
  allTransactions: Transaction[],
  anchorTx: Transaction
): number {
  const open = getPersonOpenDebtsFIFO(allTransactions, anchorTx);
  if (open.length === 0) return getTxRemainingDue(anchorTx);
  return Number(open.reduce((sum, tx) => sum + getTxRemainingDue(tx), 0).toPrecision(12));
}

/**
 * Returns unique previously used person names from lend & borrow transactions
 * for autocomplete/quick-pick during entry creation.
 */
export function getUniqueDebtPersonSuggestions(
  transactions: Transaction[],
  preferredType: 'lend' | 'borrow'
): DebtPersonSuggestion[] {
  const map = new Map<
    string,
    {
      name: string;
      activeSameTypeDue: number;
      activeOppositeTypeDue: number;
      totalEntries: number;
      latestRawDate: string;
    }
  >();

  transactions.forEach((tx) => {
    if (tx.type !== 'lend' && tx.type !== 'borrow') return;
    const rawName = (tx.title || '').trim();
    if (!rawName || isGenericFallbackTitle(rawName)) return;
    const key = normalizeDebtPersonKey(rawName);
    if (!key) return;

    const due = getTxRemainingDue(tx);
    const isSameType = tx.type === preferredType;
    const txDate = tx.rawDate || '';
    const existing = map.get(key);

    if (!existing) {
      map.set(key, {
        name: rawName,
        activeSameTypeDue: isSameType ? due : 0,
        activeOppositeTypeDue: !isSameType ? due : 0,
        totalEntries: 1,
        latestRawDate: txDate,
      });
    } else {
      if (txDate >= existing.latestRawDate) {
        existing.name = rawName;
        existing.latestRawDate = txDate;
      }
      if (isSameType) existing.activeSameTypeDue += due;
      else existing.activeOppositeTypeDue += due;
      existing.totalEntries += 1;
    }
  });

  return Array.from(map.entries())
    .map(([personKey, info]) => ({
      personKey,
      name: info.name,
      activeSameTypeDue: Number(info.activeSameTypeDue.toPrecision(12)),
      activeOppositeTypeDue: Number(info.activeOppositeTypeDue.toPrecision(12)),
      totalEntries: info.totalEntries,
      latestRawDate: info.latestRawDate,
    }))
    .sort((a, b) => {
      // Prioritize contacts with an active balance in the same type, then recent contacts
      const aHasSame = a.activeSameTypeDue > 0 ? 1 : 0;
      const bHasSame = b.activeSameTypeDue > 0 ? 1 : 0;
      if (aHasSame !== bHasSame) return bHasSame - aHasSame;
      if (a.activeSameTypeDue !== b.activeSameTypeDue) {
        return b.activeSameTypeDue - a.activeSameTypeDue;
      }
      const dateDiff = b.latestRawDate.localeCompare(a.latestRawDate);
      if (dateDiff !== 0) return dateDiff;
      return a.name.localeCompare(b.name);
    });
}
