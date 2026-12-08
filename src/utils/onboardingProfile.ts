import type { CurrencySymbol } from '../types';

export const ONBOARDING_PROFILE_STORAGE_KEY = 'orthogro_onboarding_profile_v1';
export const BD_AVG_LIFE_EXPECTANCY = 73;

export interface OnboardingProfile {
  name: string;
  age?: number;
  currentIncome: number;
  currentExpense: number;
  targetSaving: number;
  targetExpense: number;
  updatedAt: number;
}

export function readOnboardingProfile(): OnboardingProfile | null {
  try {
    const raw = localStorage.getItem(ONBOARDING_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OnboardingProfile>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      name: typeof parsed.name === 'string' ? parsed.name.trim().slice(0, 60) : '',
      age:
        typeof parsed.age === 'number' && Number.isFinite(parsed.age) && parsed.age >= 12 && parsed.age <= 90
          ? Math.round(parsed.age)
          : undefined,
      currentIncome:
        typeof parsed.currentIncome === 'number' && Number.isFinite(parsed.currentIncome) && parsed.currentIncome > 0
          ? parsed.currentIncome
          : 0,
      currentExpense:
        typeof parsed.currentExpense === 'number' && Number.isFinite(parsed.currentExpense) && parsed.currentExpense >= 0
          ? parsed.currentExpense
          : 0,
      targetSaving:
        typeof parsed.targetSaving === 'number' && Number.isFinite(parsed.targetSaving) && parsed.targetSaving >= 0
          ? parsed.targetSaving
          : 0,
      targetExpense:
        typeof parsed.targetExpense === 'number' && Number.isFinite(parsed.targetExpense) && parsed.targetExpense >= 0
          ? parsed.targetExpense
          : 0,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveOnboardingProfile(profile: Omit<OnboardingProfile, 'updatedAt'>): void {
  try {
    const cleanAge =
      typeof profile.age === 'number' && Number.isFinite(profile.age) && profile.age >= 12 && profile.age <= 90
        ? Math.round(profile.age)
        : undefined;
    const clean: OnboardingProfile = {
      name: profile.name.trim().slice(0, 60),
      ...(cleanAge ? { age: cleanAge } : {}),
      currentIncome: Math.max(0, Number.isFinite(profile.currentIncome) ? profile.currentIncome : 0),
      currentExpense: Math.max(0, Number.isFinite(profile.currentExpense) ? profile.currentExpense : 0),
      targetSaving: Math.max(0, Number.isFinite(profile.targetSaving) ? profile.targetSaving : 0),
      targetExpense: Math.max(0, Number.isFinite(profile.targetExpense) ? profile.targetExpense : 0),
      updatedAt: Date.now(),
    };
    localStorage.setItem(ONBOARDING_PROFILE_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
}

export function clearOnboardingProfile(): void {
  try {
    localStorage.removeItem(ONBOARDING_PROFILE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function parsePositiveNumber(raw: string): number {
  const cleaned = raw.replace(/,/g, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

export function parseNonNegativeNumber(raw: string): number {
  const cleaned = raw.replace(/,/g, '').trim();
  if (cleaned === '') return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export function roundCurrencyStep(val: number, currency: CurrencySymbol): number {
  const step =
    currency === '$' || currency === '€' || currency === '£'
      ? 50
      : currency === 'SAR'
      ? 100
      : 500;
  return Math.max(step, Math.round(val / step) * step);
}

export function getCurrencyIncomePresets(currency: CurrencySymbol): number[] {
  if (currency === '$' || currency === '€' || currency === '£') {
    return [2000, 3500, 5000, 8000];
  }
  if (currency === 'SAR') {
    return [4000, 6000, 9000, 14000];
  }
  return [20000, 35000, 50000, 80000];
}

export function getDefaultSampleIncome(currency: CurrencySymbol): number {
  if (currency === '$' || currency === '€' || currency === '£') return 4000;
  if (currency === 'SAR') return 7000;
  return 30000;
}

/**
 * Computes future value of a monthly deposit with monthly compounding at `annualRate`.
 * FV = P * [((1 + r)^n - 1) / r]
 */
export function computeCompoundedSavings(
  monthlySaving: number,
  years: number,
  annualRate = 0.09
): {
  principal: number;
  investedValue: number;
  growthGain: number;
} {
  const safeMonthly = Math.max(0, monthlySaving);
  const months = Math.max(1, Math.round(years * 12));
  const principal = Math.round(safeMonthly * months);
  if (safeMonthly <= 0) {
    return { principal: 0, investedValue: 0, growthGain: 0 };
  }
  const r = annualRate / 12;
  const investedValue = Math.round(safeMonthly * ((Math.pow(1 + r, months) - 1) / r));
  return {
    principal,
    investedValue,
    growthGain: Math.max(0, investedValue - principal),
  };
}
