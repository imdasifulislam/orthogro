import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  PiggyBank,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  User,
} from 'lucide-react';
import { useTranslation } from '../i18n';
import type { CurrencySymbol } from '../types';
import {
  BD_AVG_LIFE_EXPECTANCY,
  computeCompoundedSavings,
  getDefaultSampleIncome,
  parsePositiveNumber,
  readOnboardingProfile,
  roundCurrencyStep,
  saveOnboardingProfile,
} from '../utils/onboardingProfile';
import { AnimatedEmoji, preloadAnimatedEmojis } from './AnimatedEmoji';

const GoogleBadgeIcon: React.FC = () => (
  <span
    aria-hidden="true"
    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white shadow-xs"
  >
    <svg viewBox="0 0 24 24" className="h-4 w-4">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  </span>
);


export interface LastUserHint {
  name?: string;
  email?: string;
}

interface AuthScreenProps {
  isReturningUser: boolean;
  lastUserHint: LastUserHint | null;
  currency: CurrencySymbol;
  onCurrencyChange: (currency: CurrencySymbol) => void;
  onClearLastUserHint: () => void;
  onGoogleLogin: (fromNewUserOnboarding?: boolean) => void;
  onGuestLogin: (fromNewUserOnboarding?: boolean) => void;
  isSigningIn: boolean;
}

type FlowBeat =
  | 's2_pain'
  | 's2_help'
  | 's3_solution'
  | 's4_q1_name'
  | 's4_q2_income'
  | 's5_aha_a'
  | 's5_aha_b'
  | 's5_aha_c';

const BEAT_ORDER: FlowBeat[] = [
  's2_pain',
  's2_help',
  's3_solution',
  's4_q1_name',
  's4_q2_income',
  's5_aha_a',
  's5_aha_b',
  's5_aha_c',
];

export const AuthScreen: React.FC<AuthScreenProps> = ({
  isReturningUser,
  lastUserHint,
  currency,
  onClearLastUserHint,
  onGoogleLogin,
  onGuestLogin,
  isSigningIn,
}) => {
  const { lang, t, setLanguage } = useTranslation();
  const ob = t.auth.onboarding;
  const numberLocale = lang === 'bn' ? 'bn-BD' : 'en-US';

  const existingProfile = useMemo(() => readOnboardingProfile(), []);

  const [mode, setMode] = useState<'onboarding' | 'login'>(() =>
    isReturningUser ? 'login' : 'onboarding'
  );
  const [beat, setBeat] = useState<FlowBeat>('s2_pain');

  // Step 4: Quick personal inputs (Name, Age & Monthly Income)
  const [userName, setUserName] = useState(existingProfile?.name || '');
  const [ageInput, setAgeInput] = useState(
    existingProfile?.age ? String(existingProfile.age) : ''
  );
  const [incomeInput, setIncomeInput] = useState(
    existingProfile?.currentIncome ? String(existingProfile.currentIncome) : ''
  );

  // Step 4 Q1: keep background stationary and lift only the form dock when keyboard opens
  const [isNameInputFocused, setIsNameInputFocused] = useState(false);

  // Step 5: Solution horizon selector (5y, 10y, or remaining lifetime)
  const [solutionHorizon, setSolutionHorizon] = useState<'5' | '10' | 'lifetime'>('lifetime');

  useEffect(() => {
    setMode(isReturningUser ? 'login' : 'onboarding');
  }, [isReturningUser]);

  useEffect(() => {
    if (beat === 's4_q1_name' || beat === 's4_q2_income') {
      preloadAnimatedEmojis();
    }
  }, [beat]);

  useEffect(() => {
    if (beat !== 's4_q1_name') {
      setIsNameInputFocused(false);
      return;
    }
    const resetWindowScroll = () => {
      if (window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    };
    resetWindowScroll();
    const vv = window.visualViewport;
    window.addEventListener('scroll', resetWindowScroll, { passive: true });
    vv?.addEventListener('resize', resetWindowScroll);
    vv?.addEventListener('scroll', resetWindowScroll);
    return () => {
      window.removeEventListener('scroll', resetWindowScroll);
      vv?.removeEventListener('resize', resetWindowScroll);
      vv?.removeEventListener('scroll', resetWindowScroll);
    };
  }, [beat]);

  const formatNum = (val: number) => Math.round(val).toLocaleString(numberLocale);
  const formatCurrency = (val: number) => `${currency}${formatNum(val)}`;

  const todayFormatted = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, [lang]);

  const challengeDays = useMemo(
    () => Array.from({ length: 30 }, (_, i) => (i + 1).toLocaleString(numberLocale)),
    [numberLocale]
  );

  const displayName = userName.trim() || ob.defaultName;
  const parsedAge = parsePositiveNumber(ageInput);
  const effectiveAge =
    parsedAge >= 12 && parsedAge <= 90 ? Math.round(parsedAge) : 25;
  const yearsSince18 = Math.max(0, effectiveAge - 18);
  const isUsingLifeExpectancy = effectiveAge < BD_AVG_LIFE_EXPECTANCY;
  const remainingLifeYears = isUsingLifeExpectancy
    ? Math.max(1, BD_AVG_LIFE_EXPECTANCY - effectiveAge)
    : 10;

  const parsedIncome = parsePositiveNumber(incomeInput);
  const effectiveIncome = parsedIncome > 0 ? parsedIncome : getDefaultSampleIncome(currency);
  const effectiveMonthlySaving = roundCurrencyStep(effectiveIncome * 0.2, currency);
  const effectiveTargetExpense = Math.max(0, effectiveIncome - effectiveMonthlySaving);

  const yearlySaving = effectiveMonthlySaving * 12;
  const savingRatePct =
    effectiveIncome > 0
      ? Math.min(100, Math.round((effectiveMonthlySaving / effectiveIncome) * 100))
      : 20;

  // Past missed savings since age 18 & future lifetime potential loss (BD avg life expectancy 73)
  const pastMissedSavings = effectiveMonthlySaving * 12 * yearsSince18;
  const lifetimePotentialLoss = effectiveMonthlySaving * 12 * remainingLifeYears;

  const activeSolutionYears =
    solutionHorizon === '5'
      ? 5
      : solutionHorizon === '10'
      ? 10
      : remainingLifeYears;

  const projection = useMemo(
    () => computeCompoundedSavings(effectiveMonthlySaving, activeSolutionYears, 0.09),
    [effectiveMonthlySaving, activeSolutionYears]
  );

  const persistCurrentProfile = () => {
    saveOnboardingProfile({
      name: userName.trim(),
      age: effectiveAge,
      currentIncome: parsedIncome,
      currentExpense: effectiveTargetExpense,
      targetSaving: effectiveMonthlySaving,
      targetExpense: effectiveTargetExpense,
    });
  };

  const swipeStartRef = useRef<{ x: number; y: number; ignored: boolean } | null>(null);

  const isSwipeIgnoredTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('input, textarea, select, button, a, label'));
  };

  const goBack = () => {
    const idx = BEAT_ORDER.indexOf(beat);
    if (idx > 0) {
      setBeat(BEAT_ORDER[idx - 1]);
    }
  };

  const handleContinueToQuickSetup = () => {
    persistCurrentProfile();
    onGuestLogin(true);
  };

  const goNextBySwipe = () => {
    if (beat === 's2_pain') setBeat('s2_help');
    else if (beat === 's2_help') setBeat('s3_solution');
    else if (beat === 's3_solution') setBeat('s4_q1_name');
    else if (beat === 's4_q1_name') {
      if (userName.trim()) setBeat('s4_q2_income');
    } else if (beat === 's4_q2_income') {
      persistCurrentProfile();
      setBeat('s5_aha_a');
    } else if (beat === 's5_aha_a') setBeat('s5_aha_b');
    else if (beat === 's5_aha_b') setBeat('s5_aha_c');
    else if (beat === 's5_aha_c') handleContinueToQuickSetup();
  };

  const handleSwipeStart = (clientX: number, clientY: number, target: EventTarget | null) => {
    swipeStartRef.current = {
      x: clientX,
      y: clientY,
      ignored: isSwipeIgnoredTarget(target),
    };
  };

  const handleSwipeEnd = (clientX: number, clientY: number) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || start.ignored) return;
    const dx = clientX - start.x;
    const dy = clientY - start.y;
    if (Math.abs(dx) < 56 || Math.abs(dx) <= Math.abs(dy) * 1.25) return;
    if (dx > 0) {
      goBack();
    } else {
      goNextBySwipe();
    }
  };

  // Unified OrthoGro button classes matching PostSetupLoginModal UI style
  const tactilePrimaryBtn =
    'flex min-h-[52px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-[14px] bg-[#147E52] px-5 py-3 text-[16px] font-semibold text-white shadow-[0_4px_12px_rgba(20,126,82,0.18)] transition-all hover:bg-[#0f6843] active:scale-[0.99] disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E52] focus-visible:ring-offset-2';

  const tactileSecondaryBtn =
    'flex min-h-[52px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-[14px] border border-slate-300 bg-white px-5 py-3 text-[15.5px] font-semibold text-slate-900 transition-all hover:border-slate-400 hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E52] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-600 dark:hover:bg-slate-800';

  const tactileCircleNextBtn =
    'flex h-14 w-14 items-center justify-center rounded-full bg-[#147E52] text-white shadow-[0_4px_14px_rgba(20,126,82,0.25)] transition-all hover:bg-[#0f6843] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E52] focus-visible:ring-offset-2';

  // Returning-user Sign In view
  if (mode === 'login') {
    return (
      <div className="flex min-h-[100dvh] flex-col bg-[#f4f7f5] text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <header className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
            <img
              src="/orthogro-mark.png"
              alt="OrthoGro"
              className="h-9 w-9 rounded-xl border border-slate-200/80 bg-white object-contain p-0.5 dark:border-slate-700"
            />
            <span className="text-lg font-extrabold tracking-tight text-[#0E6042] dark:text-emerald-300">
              OrthoGro
            </span>
          </div>

          <div
            role="group"
            aria-label="Language"
            className="flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-900"
          >
            <button
              type="button"
              onClick={() => setLanguage('bn')}
              className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                lang === 'bn'
                  ? 'bg-[#147E52] text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                lang === 'en'
                  ? 'bg-[#147E52] text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              EN
            </button>
          </div>
        </header>

        <main className="animate-onboard-fade-in mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-6">
          <div className="text-center">
            <p className="text-xs font-semibold tracking-wide text-[#147E52] dark:text-emerald-400">
              {t.app.tagline}
            </p>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 text-balance dark:text-slate-100">
              {t.auth.welcomeBack}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              {t.auth.subtitle}
            </p>
          </div>

          <div className="mt-8 space-y-5">
            {lastUserHint?.email && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="min-w-0">
                  <div className="text-slate-400 dark:text-slate-500">{t.auth.lastSignedIn}</div>
                  <div className="mt-0.5 truncate font-bold text-[#102A43] dark:text-slate-200">
                    {lastUserHint.name ? `${lastUserHint.name} · ` : ''}
                    {lastUserHint.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClearLastUserHint}
                  className="shrink-0 font-bold text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {t.auth.clearHint}
                </button>
              </div>
            )}

            <div className="space-y-3">
              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => onGoogleLogin(false)}
                className={tactilePrimaryBtn}
              >
                <GoogleBadgeIcon />
                <span>{isSigningIn ? t.auth.signingIn : t.auth.signInGoogle}</span>
              </button>

              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => onGuestLogin(false)}
                className={tactileSecondaryBtn}
              >
                <User className="h-4 w-4 shrink-0 text-[#16845B] dark:text-emerald-400" />
                <span>{t.auth.continueGuest}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-5 text-xs dark:border-slate-800">
              <span className="text-slate-500 dark:text-slate-400">{t.auth.newToApp}</span>
              <button
                type="button"
                onClick={() => {
                  setBeat('s2_pain');
                  setMode('onboarding');
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-extrabold text-[#16845B] hover:underline dark:text-emerald-400"
              >
                <span>{t.auth.goToOpening}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Soft login-page canvas (#f4f7f5) with gentle atmospheric bottom glow on reveal beats
  const screenBgClass =
    beat === 's5_aha_a'
      ? yearsSince18 > 0
        ? 'bg-gradient-to-b from-[#f4f7f5] via-[#f4f7f5] to-rose-100/75 dark:from-slate-950 dark:via-slate-950 dark:to-rose-950/60'
        : 'bg-gradient-to-b from-[#f4f7f5] via-[#f4f7f5] to-emerald-100/75 dark:from-slate-950 dark:via-slate-950 dark:to-emerald-950/65'
      : beat === 's5_aha_b'
      ? 'bg-gradient-to-b from-[#f4f7f5] via-[#f4f7f5] to-amber-100/75 dark:from-slate-950 dark:via-slate-950 dark:to-amber-950/55'
      : beat === 's5_aha_c'
      ? 'bg-gradient-to-b from-[#f4f7f5] via-[#f4f7f5] to-emerald-100/80 dark:from-slate-950 dark:via-slate-950 dark:to-emerald-950/70'
      : 'bg-[#f4f7f5] dark:bg-slate-950';

  // Show 3-dot progress starting from Slide 2 (index 1) and unified Slide 3 (index 2); hidden on Slide 1
  const storyDotIndex =
    beat === 's2_help' ? 1 : beat === 's3_solution' ? 2 : -1;

  const pillarTiles = [
    {
      label: lang === 'bn' ? 'কম ব্যয়' : 'Less Spend',
      icon: <TrendingDown className="h-4.5 w-4.5" />,
      bg: 'bg-amber-500 text-white',
      posClass: 'top-2 left-0',
    },
    {
      label: lang === 'bn' ? 'ঋণমুক্ত' : 'No Debt',
      icon: <ShieldCheck className="h-4.5 w-4.5" />,
      bg: 'bg-[#16845B] text-white',
      posClass: 'top-2 right-0',
    },
    {
      label: lang === 'bn' ? 'সঞ্চয়' : 'Savings',
      icon: <PiggyBank className="h-4.5 w-4.5" />,
      bg: 'bg-teal-600 text-white',
      posClass: 'bottom-2 left-0',
    },
    {
      label: lang === 'bn' ? 'বিনিয়োগ' : 'Invest',
      icon: <TrendingUp className="h-4.5 w-4.5" />,
      bg: 'bg-slate-900 text-emerald-300 dark:bg-slate-800 dark:text-emerald-300',
      posClass: 'bottom-2 right-0',
    },
  ];

  return (
    <div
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
      className={`touch-pan-y flex flex-col text-[#102A43] transition-colors duration-300 dark:text-slate-100 ${
        beat === 's4_q1_name' ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      } ${screenBgClass}`}
    >
      {/* Ultra-Clean Top Bar (No visual Back button; swipe right/left to navigate) */}
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-5 pt-4 pb-2 sm:px-8">
        <div className="min-w-[76px]" aria-hidden="true" />

        {/* Center: Clean 3-dot narrative indicator (shown from Slide 2 onward) */}
        <div className="flex items-center justify-center">
          {storyDotIndex >= 0 && (
            <div className="flex items-center gap-2" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className={`block h-2 rounded-full transition-all duration-300 ${
                    i === storyDotIndex
                      ? 'w-7 bg-[#147E52] dark:bg-emerald-400'
                      : 'w-2 bg-slate-300/90 dark:bg-slate-700'
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        <div className="flex min-w-[76px] items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setLanguage(lang === 'bn' ? 'en' : 'bn')}
            aria-label={lang === 'bn' ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
            className="min-h-[34px] whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 shadow-2xs transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {lang === 'bn' ? 'EN' : 'বাংলা'}
          </button>
          {beat === 's2_pain' && (
            <button
              type="button"
              onClick={() => setMode('login')}
              className="min-h-[40px] cursor-pointer whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold text-[#147E52] transition-colors hover:bg-[#eaf5f0] dark:text-emerald-400 dark:hover:bg-emerald-950/40"
            >
              {t.auth.goToSignIn}
            </button>
          )}
        </div>
      </header>

      {/* Main Content Stage */}
      <main
        key={beat}
        className={`mx-auto flex w-full max-w-xl flex-1 flex-col justify-between px-5 pt-4 pb-7 sm:max-w-2xl sm:px-8 sm:py-8 ${
          beat === 's4_q1_name' ? 'animate-onboard-fade-soft' : 'animate-onboard-fade-in'
        }`}
      >
        {/* ======================== BEAT 2: PAIN POINT & EMPATHY (Step 2) ======================== */}
        {beat === 's2_pain' && (
          <>
            <div className="my-auto py-6">
              <h1 className="text-3xl font-extrabold leading-snug tracking-tight text-[#102A43] text-balance sm:text-4xl dark:text-slate-100">
                {lang === 'bn' ? (
                  <>
                    ব্যয় বেশি হচ্ছে?{' '}
                    <span className="text-rose-600 dark:text-rose-400">সেভিংস নেই?</span> মাস শেষে
                    টাকা কোথায় যাচ্ছে অজানা?
                  </>
                ) : (
                  <>
                    Spending too much?{' '}
                    <span className="text-rose-600 dark:text-rose-400">No savings left?</span>{' '}
                    Unsure where your money goes?
                  </>
                )}
              </h1>

              {/* Animated Editorial Visual: Money quietly slipping away into thin air */}
              <div className="my-9 flex items-center justify-center">
                <svg
                  viewBox="0 0 340 200"
                  className="h-48 w-full max-w-[340px]"
                  role="img"
                  aria-label={ob.s2Kicker}
                >
                  {/* Soft ambient rose halo */}
                  <circle
                    cx="148"
                    cy="112"
                    r="64"
                    className="animate-onboard-aura fill-rose-100/60 dark:fill-rose-950/35"
                  />
                  {/* Soft ground shadow */}
                  <ellipse
                    cx="154"
                    cy="176"
                    rx="96"
                    ry="11"
                    className="fill-slate-100 dark:fill-slate-900"
                  />

                  {/* Animated Slipping Banknotes & Coins drifting out of the wallet */}
                  <g className="animate-onboard-slip-1">
                    <rect
                      x="92"
                      y="58"
                      width="46"
                      height="26"
                      rx="7"
                      className="fill-rose-100 stroke-rose-500 dark:fill-rose-950 dark:stroke-rose-400"
                      strokeWidth="2.5"
                    />
                    <text
                      x="115"
                      y="76"
                      textAnchor="middle"
                      className="fill-rose-600 text-xs font-extrabold dark:fill-rose-300"
                    >
                      {currency}
                    </text>
                  </g>

                  <g className="animate-onboard-slip-2">
                    <circle
                      cx="148"
                      cy="62"
                      r="14"
                      className="fill-amber-100 stroke-amber-500 dark:fill-amber-950 dark:stroke-amber-400"
                      strokeWidth="2.5"
                    />
                    <text
                      x="148"
                      y="67"
                      textAnchor="middle"
                      className="fill-amber-700 text-xs font-extrabold dark:fill-amber-300"
                    >
                      {currency}
                    </text>
                  </g>

                  <g className="animate-onboard-slip-3">
                    <rect
                      x="120"
                      y="54"
                      width="40"
                      height="24"
                      rx="6"
                      className="fill-rose-50 stroke-rose-400 dark:fill-rose-950/80 dark:stroke-rose-400"
                      strokeWidth="2.2"
                    />
                    <text
                      x="140"
                      y="70"
                      textAnchor="middle"
                      className="fill-rose-500 text-[11px] font-extrabold dark:fill-rose-300"
                    >
                      −{currency}
                    </text>
                  </g>

                  {/* Open Wallet Body */}
                  <g className="animate-onboard-float">
                    <rect
                      x="70"
                      y="92"
                      width="124"
                      height="74"
                      rx="18"
                      className="fill-white stroke-slate-900 dark:fill-slate-900 dark:stroke-slate-200"
                      strokeWidth="3.5"
                    />
                    <path
                      d="M70 112 H194"
                      className="stroke-slate-900/80 dark:stroke-slate-300"
                      strokeWidth="2.2"
                      strokeDasharray="5 5"
                    />
                    {/* Wallet clasp */}
                    <rect
                      x="158"
                      y="118"
                      width="44"
                      height="26"
                      rx="9"
                      className="fill-rose-50 stroke-slate-900 dark:fill-rose-950/70 dark:stroke-slate-200"
                      strokeWidth="3"
                    />
                    <circle cx="172" cy="131" r="4" className="fill-rose-500" />
                  </g>

                  {/* Draining expense downward curve on the right */}
                  <path
                    d="M214 102 L242 122 L262 114 L296 150"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="3.5"
                    className="animate-onboard-line-draw stroke-rose-500 dark:stroke-rose-400"
                  />
                  <path
                    d="M284 150 L296 150 L296 138"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="3.5"
                    className="stroke-rose-500 dark:stroke-rose-400"
                  />

                  {/* Floating Question Mark Bubbles */}
                  <g className="animate-onboard-question-bob">
                    <circle
                      cx="244"
                      cy="62"
                      r="22"
                      className="fill-rose-50 stroke-rose-400 dark:fill-rose-950/60 dark:stroke-rose-400"
                      strokeWidth="2.5"
                      strokeDasharray="5 4"
                    />
                    <text
                      x="244"
                      y="70"
                      textAnchor="middle"
                      className="fill-rose-600 text-xl font-extrabold dark:fill-rose-300"
                    >
                      ?
                    </text>
                  </g>

                  <g className="animate-onboard-question-bob-slow">
                    <circle
                      cx="286"
                      cy="90"
                      r="13"
                      className="fill-white stroke-slate-300 dark:fill-slate-900 dark:stroke-slate-600"
                      strokeWidth="2"
                    />
                    <text
                      x="286"
                      y="95"
                      textAnchor="middle"
                      className="fill-slate-400 text-xs font-extrabold dark:fill-slate-400"
                    >
                      ?
                    </text>
                  </g>
                </svg>
              </div>

              <p className="max-w-lg text-base leading-relaxed font-medium text-slate-600 sm:text-lg dark:text-slate-300">
                {ob.s2Body}
              </p>
            </div>

            <div className="flex justify-end pt-4">
              <button
                type="button"
                aria-label={ob.continueBtn}
                onClick={() => setBeat('s2_help')}
                className={tactileCircleNextBtn}
              >
                <ArrowRight className="h-6 w-6" />
              </button>
            </div>
          </>
        )}

        {/* ======================== BEAT 2B: ORTHOGRO HELPS YOU MASTER MONEY MANAGEMENT ======================== */}
        {beat === 's2_help' && (
          <>
            <div className="my-auto py-6">
              <h1 className="text-3xl font-extrabold leading-snug tracking-tight text-[#102A43] text-balance sm:text-4xl dark:text-slate-100">
                <span className="text-[#16845B] dark:text-emerald-400">OrthoGro</span>{' '}
                {ob.s2HelpTitleRest}
              </h1>

              {/* Animated Editorial Visual: OrthoGro Smart Money Control & Growth Hub */}
              <div className="my-9 flex items-center justify-center">
                <svg
                  viewBox="0 0 340 205"
                  className="h-48 w-full max-w-[340px]"
                  role="img"
                  aria-label={`OrthoGro ${ob.s2HelpTitleRest}`}
                >
                  {/* Soft pulsing emerald aura */}
                  <circle
                    cx="170"
                    cy="112"
                    r="72"
                    className="animate-onboard-aura fill-emerald-100/75 dark:fill-emerald-950/45"
                  />
                  {/* Ground shadow */}
                  <ellipse
                    cx="170"
                    cy="184"
                    rx="104"
                    ry="11"
                    className="fill-slate-100 dark:fill-slate-900"
                  />

                  {/* Coins steadily flowing INTO the OrthoGro hub */}
                  <g className="animate-onboard-coin-in">
                    <circle
                      cx="126"
                      cy="48"
                      r="14"
                      className="fill-amber-100 stroke-amber-500 dark:fill-amber-950 dark:stroke-amber-400"
                      strokeWidth="2.5"
                    />
                    <text
                      x="126"
                      y="53"
                      textAnchor="middle"
                      className="fill-amber-700 text-xs font-extrabold dark:fill-amber-300"
                    >
                      {currency}
                    </text>
                  </g>

                  <g className="animate-onboard-coin-in-delayed">
                    <circle
                      cx="166"
                      cy="44"
                      r="11"
                      className="fill-emerald-100 stroke-[#16845B] dark:fill-emerald-950 dark:stroke-emerald-400"
                      strokeWidth="2.2"
                    />
                    <text
                      x="166"
                      y="48"
                      textAnchor="middle"
                      className="fill-[#0E6042] text-[10px] font-extrabold dark:fill-emerald-300"
                    >
                      {currency}
                    </text>
                  </g>

                  {/* Main Tactile OrthoGro Control Card */}
                  <rect
                    x="74"
                    y="66"
                    width="192"
                    height="108"
                    rx="22"
                    className="fill-white stroke-slate-900 dark:fill-slate-900 dark:stroke-slate-200"
                    strokeWidth="3.5"
                  />
                  {/* Tactile bottom card edge */}
                  <path
                    d="M88 174 H252"
                    className="stroke-slate-900/20 dark:stroke-slate-400/20"
                    strokeWidth="4"
                    strokeLinecap="round"
                  />

                  {/* Top Mini Header Strip inside Card */}
                  <circle cx="96" cy="86" r="5" className="fill-[#16845B] dark:fill-emerald-400" />
                  <rect
                    x="108"
                    y="82"
                    width="54"
                    height="8"
                    rx="4"
                    className="fill-slate-200 dark:fill-slate-700"
                  />
                  <rect
                    x="212"
                    y="80"
                    width="36"
                    height="12"
                    rx="6"
                    className="fill-emerald-100 dark:fill-emerald-950"
                  />
                  <rect
                    x="219"
                    y="84"
                    width="22"
                    height="4"
                    rx="2"
                    className="fill-[#16845B] dark:fill-emerald-400"
                  />

                  {/* Left Mini Protected Wallet Pill inside Card */}
                  <rect
                    x="92"
                    y="108"
                    width="64"
                    height="48"
                    rx="13"
                    className="fill-emerald-50 stroke-[#16845B] dark:fill-emerald-950/60 dark:stroke-emerald-400"
                    strokeWidth="2.5"
                  />
                  <text
                    x="124"
                    y="138"
                    textAnchor="middle"
                    className="fill-[#0E6042] text-xl font-extrabold dark:fill-emerald-300"
                  >
                    {currency}
                  </text>

                  {/* Animated Rising Growth Bars inside Card */}
                  <rect
                    x="174"
                    y="134"
                    width="16"
                    height="22"
                    rx="5"
                    className="animate-onboard-bar-d1 fill-emerald-200 dark:fill-emerald-900"
                  />
                  <rect
                    x="198"
                    y="120"
                    width="16"
                    height="36"
                    rx="5"
                    className="animate-onboard-bar-d2 fill-emerald-400 dark:fill-emerald-600"
                  />
                  <rect
                    x="222"
                    y="104"
                    width="16"
                    height="52"
                    rx="5"
                    className="animate-onboard-bar-d3 fill-[#16845B] dark:fill-emerald-400"
                  />

                  {/* Animated Rising Trend Arrow Curve */}
                  <path
                    d="M172 130 L198 116 L216 121 L248 90"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="3.5"
                    className="animate-onboard-line-draw stroke-[#0E6042] dark:stroke-emerald-300"
                  />
                  <path
                    d="M236 90 L248 90 L248 102"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="3.5"
                    className="stroke-[#0E6042] dark:stroke-emerald-300"
                  />

                  {/* Floating Verified Checkmark Badge (Top Right) */}
                  <g className="animate-onboard-float">
                    <circle
                      cx="266"
                      cy="64"
                      r="20"
                      className="fill-[#16845B] stroke-slate-900 dark:stroke-emerald-200"
                      strokeWidth="3"
                    />
                    <path
                      d="M258 64 L263.5 69.5 L275 58"
                      fill="none"
                      stroke="white"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>

                  {/* Subtle sparkle accent on top-left */}
                  <g className="animate-onboard-question-bob-slow">
                    <circle
                      cx="64"
                      cy="82"
                      r="10"
                      className="fill-emerald-50 stroke-[#16845B]/50 dark:fill-emerald-950 dark:stroke-emerald-400/50"
                      strokeWidth="2"
                    />
                    <circle cx="64" cy="82" r="3.5" className="fill-[#16845B] dark:fill-emerald-400" />
                  </g>
                </svg>
              </div>

              <p className="max-w-lg text-base leading-relaxed font-medium text-slate-600 sm:text-lg dark:text-slate-300">
                {ob.s2HelpBody}
              </p>
            </div>

            <div className="flex justify-end pt-4">
              <button
                type="button"
                aria-label={ob.continueBtn}
                onClick={() => setBeat('s3_solution')}
                className={tactileCircleNextBtn}
              >
                <ArrowRight className="h-6 w-6" />
              </button>
            </div>
          </>
        )}

        {/* ======================== BEAT 3: UNIFIED HABIT -> 4 BIG CHANGES (Hub & Spoke) ======================== */}
        {beat === 's3_solution' && (
          <>
            <div className="my-auto py-6">
              <div>
                <h1 className="text-3xl font-extrabold leading-snug tracking-tight text-[#102A43] text-balance sm:text-4xl dark:text-slate-100">
                  {ob.s3BeatATitlePre}{' '}
                  <span className="text-[#16845B] dark:text-emerald-400">
                    {ob.s3BeatATitleAccent}
                  </span>
                </h1>
                <p className="mt-2.5 text-base font-semibold leading-relaxed text-slate-500 sm:text-lg dark:text-slate-400">
                  {ob.s3UnifiedSub}
                </p>
              </div>

              {/* Animated Hub-and-Spoke Visual: OrthoGro Habit Hub -> 4 Financial Outcomes */}
              <div className="relative mx-auto my-9 h-[284px] w-full max-w-[344px] sm:h-[304px] sm:max-w-[368px]">
                {/* Connector Spokes & Soft Ambient Halo */}
                <svg
                  viewBox="0 0 344 284"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  aria-hidden="true"
                >
                  <circle
                    cx="172"
                    cy="142"
                    r="66"
                    className="animate-onboard-aura fill-emerald-100/75 dark:fill-emerald-950/45"
                  />
                  <circle
                    cx="172"
                    cy="142"
                    r="94"
                    fill="none"
                    strokeDasharray="4 6"
                    strokeWidth="1.5"
                    className="stroke-emerald-200/80 dark:stroke-emerald-900/60"
                  />
                  {/* Diagonal Spoke Lines from Center Hub to the 4 Outcome Cards */}
                  <line
                    x1="148"
                    y1="120"
                    x2="78"
                    y2="60"
                    strokeDasharray="5 5"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    className="stroke-[#16845B]/40 dark:stroke-emerald-400/40"
                  />
                  <line
                    x1="196"
                    y1="120"
                    x2="266"
                    y2="60"
                    strokeDasharray="5 5"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    className="stroke-[#16845B]/40 dark:stroke-emerald-400/40"
                  />
                  <line
                    x1="148"
                    y1="164"
                    x2="78"
                    y2="224"
                    strokeDasharray="5 5"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    className="stroke-[#16845B]/40 dark:stroke-emerald-400/40"
                  />
                  <line
                    x1="196"
                    y1="164"
                    x2="266"
                    y2="224"
                    strokeDasharray="5 5"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    className="stroke-[#16845B]/40 dark:stroke-emerald-400/40"
                  />
                  {/* Subtle Spoke Nodes */}
                  <circle
                    cx="116"
                    cy="92"
                    r="3.5"
                    className="animate-onboard-spark fill-[#16845B] dark:fill-emerald-400"
                  />
                  <circle
                    cx="228"
                    cy="92"
                    r="3.5"
                    className="animate-onboard-spark fill-[#16845B] dark:fill-emerald-400"
                  />
                  <circle
                    cx="116"
                    cy="192"
                    r="3.5"
                    className="animate-onboard-spark fill-[#16845B] dark:fill-emerald-400"
                  />
                  <circle
                    cx="228"
                    cy="192"
                    r="3.5"
                    className="animate-onboard-spark fill-[#16845B] dark:fill-emerald-400"
                  />
                </svg>

                {/* Center Habit Hub */}
                <div className="absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2">
                  <div className="animate-onboard-hub-float flex h-[78px] w-[78px] items-center justify-center overflow-hidden rounded-full border border-[#bfe3d2] bg-white shadow-[0_6px_20px_rgba(20,126,82,0.14)] dark:border-emerald-800/80 dark:bg-slate-900">
                    <img
                      src="/orthogro-mark.png"
                      alt="OrthoGro"
                      className="h-full w-full scale-[1.14] object-cover"
                    />
                  </div>
                </div>

                {/* 4 Radiating Outcome Cards */}
                {pillarTiles.map((tile, idx) => {
                  const staggerClass =
                    idx === 0
                      ? 'animate-onboard-pillar-0'
                      : idx === 1
                      ? 'animate-onboard-pillar-1'
                      : idx === 2
                      ? 'animate-onboard-pillar-2'
                      : 'animate-onboard-pillar-3';
                  const floatClass =
                    idx === 0
                      ? 'animate-onboard-card-float-0'
                      : idx === 1
                      ? 'animate-onboard-card-float-1'
                      : idx === 2
                      ? 'animate-onboard-card-float-2'
                      : 'animate-onboard-card-float-3';
                  const checkClass =
                    idx === 0
                      ? 'animate-onboard-check-0'
                      : idx === 1
                      ? 'animate-onboard-check-1'
                      : idx === 2
                      ? 'animate-onboard-check-2'
                      : 'animate-onboard-check-3';

                  return (
                    <div
                      key={tile.label}
                      className={`absolute z-10 ${tile.posClass} ${staggerClass}`}
                    >
                      <div
                        className={`relative flex w-[134px] items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-3 py-2.5 shadow-[0_4px_20px_rgba(17,24,39,0.06)] sm:w-[148px] dark:border-slate-800 dark:bg-slate-900 ${floatClass}`}
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tile.bg}`}
                        >
                          {tile.icon}
                        </span>
                        <span className="truncate text-xs font-bold text-slate-900 sm:text-[13px] dark:text-slate-100">
                          {tile.label}
                        </span>
                        <span
                          className={`absolute -top-2 -right-2 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#f4f7f5] bg-[#147E52] text-white shadow-xs dark:border-slate-950 ${checkClass}`}
                        >
                          <Check className="h-3 w-3 stroke-[3]" />
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex min-h-[56px] justify-end pt-4">
              <button
                type="button"
                aria-label={ob.continueBtn}
                onClick={() => setBeat('s4_q1_name')}
                className={tactileCircleNextBtn}
              >
                <ArrowRight className="h-6 w-6" />
              </button>
            </div>
          </>
        )}

        {/* ======================== BEAT 4.1: NAME + LIVE COMMITMENT CARD (Step 4 Q1) ======================== */}
        {beat === 's4_q1_name' && (
          <div className="relative flex flex-1 flex-col overflow-hidden">
            {/* Stationary Upper Stage: stays pinned at the top even when mobile keyboard opens */}
            <div className="space-y-5 pt-1 pb-56">
              <h1 className="text-center text-2xl font-extrabold leading-snug tracking-tight text-slate-900 text-balance sm:text-3xl dark:text-slate-100">
                {ob.s4JourneyHeadlinePre}{' '}
                <span className="text-[#147E52] dark:text-emerald-400">
                  {ob.s4JourneyHeadlineAccent}
                </span>
                ?
              </h1>

              {/* Live Personalized OrthoGro 30-Day Money Management Challenge Card */}
              <div className="mx-auto w-full max-w-md overflow-hidden rounded-[22px] border border-emerald-900/20 bg-gradient-to-br from-[#062C1E] via-[#0E563C] to-[#147E52] p-5 text-white shadow-[0_8px_24px_rgba(20,126,82,0.18)] dark:border-emerald-700/40">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-base font-extrabold tracking-tight text-white sm:text-lg">
                      {ob.s4JourneyCardTitle}
                    </div>
                    <div className="font-mono-num mt-0.5 text-xs font-semibold text-emerald-200/85">
                      {ob.s4JourneyComplete}
                    </div>
                  </div>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-emerald-200">
                    <Sparkles className="h-5 w-5" />
                  </span>
                </div>

                {/* 30-Day Challenge Grid Squares (3 rows x 10 days) */}
                <div className="mt-5 grid grid-cols-10 gap-1.5 sm:gap-2">
                  {challengeDays.map((day, idx) => (
                    <div
                      key={idx}
                      className="font-mono-num flex aspect-square items-center justify-center rounded-lg bg-white/12 text-[10px] font-bold text-emerald-100/85 backdrop-blur-xs"
                    >
                      {day}
                    </div>
                  ))}
                </div>

                {/* Live Date & Live User Name */}
                <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/15 pt-3.5 text-xs">
                  <span className="font-mono-num font-semibold text-emerald-100/85">
                    {todayFormatted}
                  </span>
                  <span className="truncate font-extrabold text-white">
                    {userName.trim() || ob.s4JourneyYourName}
                  </span>
                </div>
              </div>
            </div>

            {/* Subtle Backdrop when keyboard lifts ONLY the form card */}
            {isNameInputFocused && (
              <div
                aria-hidden="true"
                onClick={() => {
                  if (document.activeElement instanceof HTMLElement) {
                    document.activeElement.blur();
                  }
                  setIsNameInputFocused(false);
                }}
                className="fixed inset-0 z-10 bg-slate-950/15 backdrop-blur-[1px] transition-opacity duration-200 dark:bg-slate-950/40"
              />
            )}

            {/* Floating Bottom Form Dock: rises independently above the keyboard while top content stays fixed */}
            <div className="fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-xl px-4 pb-5 sm:max-w-2xl sm:px-8 sm:pb-7">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!userName.trim()) return;
                  setIsNameInputFocused(false);
                  setBeat('s4_q2_income');
                }}
                className={`rounded-[20px] border border-slate-200/90 bg-white p-5 transition-shadow duration-200 dark:border-slate-800 dark:bg-slate-900 ${
                  isNameInputFocused
                    ? 'shadow-[0_-6px_30px_rgba(17,24,39,0.14)]'
                    : 'shadow-[0_4px_20px_rgba(17,24,39,0.05)]'
                }`}
              >
                <label
                  htmlFor="ob-user-name-input"
                  className="block text-sm font-semibold text-slate-600 dark:text-slate-300"
                >
                  {ob.s4Q1Title}
                </label>
                <input
                  id="ob-user-name-input"
                  type="text"
                  required
                  maxLength={60}
                  value={userName}
                  onFocus={() => {
                    setIsNameInputFocused(true);
                    window.scrollTo(0, 0);
                  }}
                  onBlur={() => setIsNameInputFocused(false)}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder={ob.s4Q1Placeholder}
                  className="mt-2.5 min-h-[52px] w-full rounded-[14px] border border-slate-300 bg-white px-4 text-base font-semibold text-slate-900 transition-colors placeholder:font-normal placeholder:text-slate-400 focus:border-[#147E52] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-emerald-400"
                />
                <div className="mt-4">
                  <button
                    type="submit"
                    disabled={!userName.trim()}
                    className={tactilePrimaryBtn}
                  >
                    <span>{ob.continueBtn}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ======================== BEAT 4.2: CURRENT AGE & MONTHLY SALARY (Step 4 Q2) ======================== */}
        {beat === 's4_q2_income' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              persistCurrentProfile();
              setBeat('s5_aha_a');
            }}
            className="flex flex-1 flex-col justify-between gap-6"
          >
            <div className="my-auto space-y-6 py-2">
              <div>
                <h1 className="text-2xl font-extrabold leading-snug tracking-tight text-slate-900 text-balance sm:text-3xl dark:text-slate-100">
                  {userName.trim()
                    ? ob.s4Q2AgeSalaryTitle.replace('{name}', userName.trim())
                    : lang === 'bn'
                    ? 'আপনার বর্তমান বয়স এবং মাসিক আয় কত?'
                    : 'What is your current age and monthly salary?'}
                </h1>
              </div>

              <div className="space-y-5 rounded-[20px] border border-slate-200/90 bg-white p-5 shadow-[0_4px_20px_rgba(17,24,39,0.04)] dark:border-slate-800 dark:bg-slate-900">
                {/* Current Age Field */}
                <div>
                  <label
                    htmlFor="ob-q2-age"
                    className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400"
                  >
                    {ob.s4AgeLabel}
                  </label>
                  <div className="flex min-h-[54px] items-center rounded-[14px] border border-slate-300 bg-white px-4 transition-colors focus-within:border-[#147E52] dark:border-slate-700 dark:bg-slate-950 dark:focus-within:border-emerald-400">
                    <input
                      id="ob-q2-age"
                      type="number"
                      inputMode="numeric"
                      min="12"
                      max="90"
                      value={ageInput}
                      onChange={(e) => setAgeInput(e.target.value)}
                      placeholder={ob.s4AgePlaceholder}
                      className="font-mono-num w-full bg-transparent text-2xl font-bold tabular-nums text-slate-900 placeholder:text-slate-300 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-600"
                    />
                    <span className="ml-2 shrink-0 text-sm font-semibold text-slate-400 dark:text-slate-500">
                      {ob.s4AgeUnit}
                    </span>
                  </div>
                </div>

                {/* Monthly Salary / Income Field */}
                <div>
                  <label
                    htmlFor="ob-q2-income"
                    className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400"
                  >
                    {ob.s4SalaryLabel}
                  </label>
                  <div className="flex min-h-[54px] items-center rounded-[14px] border border-slate-300 bg-white px-4 transition-colors focus-within:border-[#147E52] dark:border-slate-700 dark:bg-slate-950 dark:focus-within:border-emerald-400">
                    <span className="font-mono-num mr-2.5 text-lg font-bold text-[#147E52] dark:text-emerald-400">
                      {currency}
                    </span>
                    <input
                      id="ob-q2-income"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      value={incomeInput}
                      onChange={(e) => setIncomeInput(e.target.value)}
                      placeholder={ob.s4IncomePlaceholder}
                      className="font-mono-num w-full bg-transparent text-2xl font-bold tabular-nums text-slate-900 placeholder:text-slate-300 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-600"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2">
              <button type="submit" className={tactilePrimaryBtn}>
                <span>{ob.s4Cta}</span>
              </button>
            </div>
          </form>
        )}

        {/* ======================== BEAT 5A: AHA! — MISSED SAVINGS SINCE AGE 18 ======================== */}
        {beat === 's5_aha_a' && (
          <>
            <div className="my-auto flex flex-col items-center py-8 text-center">
              <AnimatedEmoji
                name={yearsSince18 > 0 ? 'shocked' : 'party'}
                label={yearsSince18 > 0 ? 'Shocked' : 'Celebration'}
              />

              <h1 className="mt-6 max-w-md text-2xl font-extrabold leading-snug tracking-tight text-slate-900 text-balance sm:text-3xl dark:text-slate-100">
                {yearsSince18 > 0
                  ? ob.s5PastLead
                      .replace('{name}', displayName)
                      .replace('{pct}', formatNum(savingRatePct))
                      .replace('{monthly}', formatCurrency(effectiveMonthlySaving))
                  : ob.s5YoungLead
                      .replace('{name}', displayName)
                      .replace('{monthly}', formatCurrency(effectiveMonthlySaving))}
              </h1>

              <div
                className={`font-mono-num mt-5 text-4xl font-extrabold tracking-tight tabular-nums sm:text-6xl ${
                  yearsSince18 > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-[#147E52] dark:text-emerald-400'
                }`}
              >
                {formatCurrency(yearsSince18 > 0 ? pastMissedSavings : yearlySaving)}
              </div>
            </div>

            <div className="pt-4">
              <button
                type="button"
                onClick={() => setBeat('s5_aha_b')}
                className={tactilePrimaryBtn}
              >
                <span>{ob.continueBtn}</span>
              </button>
            </div>
          </>
        )}

        {/* ======================== BEAT 5B: AHA! — LIFETIME LOSS RISK (BD AVG LIFE EXPECTANCY 73) ======================== */}
        {beat === 's5_aha_b' && (
          <>
            <div className="my-auto flex flex-col items-center py-8 text-center">
              <AnimatedEmoji name="mindblown" label="Mind blown" />

              <h1 className="mt-6 max-w-md text-2xl font-extrabold leading-snug tracking-tight text-slate-900 text-balance sm:text-3xl dark:text-slate-100">
                {ob.s5LifeLead}
              </h1>

              <div className="font-mono-num mt-5 text-4xl font-extrabold tracking-tight tabular-nums text-rose-600 sm:text-6xl dark:text-rose-400">
                {formatCurrency(lifetimePotentialLoss)}
              </div>
            </div>

            <div className="pt-4">
              <button
                type="button"
                onClick={() => setBeat('s5_aha_c')}
                className={tactilePrimaryBtn}
              >
                <span>{ob.continueBtn}</span>
              </button>
            </div>
          </>
        )}

        {/* ======================== BEAT 5C: AHA! — THE ORTHOGRO SOLUTION (RECLAIM & GROW) ======================== */}
        {beat === 's5_aha_c' && (
          <>
            <div className="my-auto flex flex-col items-center py-6 text-center">
              <AnimatedEmoji name="starstruck" label="Excited" />

              <h1 className="mt-6 max-w-md text-2xl font-extrabold leading-snug tracking-tight text-slate-900 text-balance sm:text-3xl dark:text-slate-100">
                {ob.s5SolutionLead}
              </h1>

              <div className="font-mono-num mt-4 text-4xl font-extrabold tracking-tight tabular-nums text-[#147E52] sm:text-6xl dark:text-emerald-400">
                {formatCurrency(projection.principal)}
              </div>

              {/* Clean Horizon Switcher: 5y / 10y / Rest of Life */}
              <div className="mt-6 inline-flex items-center gap-1 rounded-[14px] border border-slate-200 bg-white p-1 shadow-[0_4px_16px_rgba(17,24,39,0.04)] dark:border-slate-800 dark:bg-slate-900">
                {(
                  [
                    { key: '5' as const, label: ob.s5Years5 },
                    { key: '10' as const, label: ob.s5Years10 },
                    {
                      key: 'lifetime' as const,
                      label: ob.s5SolutionHorizonLifetime.replace(
                        '{years}',
                        formatNum(remainingLifeYears)
                      ),
                    },
                  ]
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setSolutionHorizon(tab.key)}
                    className={`min-h-[38px] whitespace-nowrap rounded-[10px] px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      solutionHorizon === tab.key
                        ? 'bg-[#147E52] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Investing Upside Note */}
              <p className="mt-6 max-w-sm text-sm font-semibold leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                {ob.s5SolutionInvestLine1}{' '}
                <span className="font-bold text-[#147E52] dark:text-emerald-400">
                  {ob.s5SolutionInvestLine2}
                </span>
              </p>
            </div>

            <div className="pt-4">
              <button
                type="button"
                onClick={handleContinueToQuickSetup}
                className={tactilePrimaryBtn}
              >
                <span>{ob.continueBtn}</span>
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
};
