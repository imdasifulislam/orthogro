import React, { useEffect } from 'react';
import { Cloud, Lock, ShieldCheck, Smartphone, User } from 'lucide-react';
import { useTranslation } from '../i18n';
import { readOnboardingProfile } from '../utils/onboardingProfile';

interface PostSetupLoginModalProps {
  open: boolean;
  userNameHint?: string | null;
  isSigningIn: boolean;
  onGoogleLogin: () => Promise<void> | void;
  onDismiss: () => void;
}

const GoogleWhiteSquareIcon: React.FC = () => (
  <span
    aria-hidden="true"
    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white"
  >
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]">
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

export const PostSetupLoginModal: React.FC<PostSetupLoginModalProps> = ({
  open,
  userNameHint,
  isSigningIn,
  onGoogleLogin,
  onDismiss,
}) => {
  const { t } = useTranslation();
  const copy = t.auth.postSetupAuth;

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSigningIn) {
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isSigningIn, onDismiss]);

  if (!open) return null;

  const profileName = (readOnboardingProfile()?.name || userNameHint || '').trim();
  const headingText = profileName
    ? copy.titleWithName.replace('{name}', profileName)
    : copy.titleNoName;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="post-setup-auth-title"
      className="animate-onboard-fade-soft fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/55 backdrop-blur-xs sm:p-4"
    >
      <div className="animate-onboard-fade-in flex h-[100dvh] w-full max-w-[430px] flex-col justify-center overflow-y-auto bg-[#f4f7f5] px-5 py-8 text-slate-900 shadow-2xl sm:h-auto sm:max-h-[92dvh] sm:rounded-[24px] sm:border sm:border-slate-200/80 dark:bg-slate-950 dark:text-slate-100 dark:sm:border-slate-800">
        {/* Main Content */}
        <div className="my-auto py-2">
          <div className="mx-auto mb-4 flex h-[54px] w-[54px] items-center justify-center rounded-2xl border border-[#bfe3d2] bg-[#eaf5f0] text-[#147E52] dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300">
            <ShieldCheck className="h-7 w-7" />
          </div>

          <h2
            id="post-setup-auth-title"
            className="text-center text-[24px] font-bold leading-[1.3] tracking-tight text-slate-900 text-balance dark:text-slate-50"
          >
            {headingText}
          </h2>

          <p className="mt-2 text-center text-[14.5px] leading-[1.55] text-slate-600 dark:text-slate-300">
            {copy.subtitle}
          </p>

          {/* 3 Trust Benefits Card */}
          <div className="mt-5 flex flex-col gap-3.5 rounded-[20px] border border-slate-200/90 bg-white p-[18px] shadow-[0_4px_20px_rgba(17,24,39,0.04)] dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <Cloud className="mt-0.5 h-[21px] w-[21px] shrink-0 text-[#147E52] dark:text-emerald-400" />
              <div className="min-w-0">
                <div className="text-[14.5px] font-semibold text-slate-900 dark:text-slate-100">
                  {copy.benefitCloudTitle}
                </div>
                <p className="text-[12.5px] leading-[1.4] text-slate-600 dark:text-slate-400">
                  {copy.benefitCloudDesc}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Smartphone className="mt-0.5 h-[21px] w-[21px] shrink-0 text-[#147E52] dark:text-emerald-400" />
              <div className="min-w-0">
                <div className="text-[14.5px] font-semibold text-slate-900 dark:text-slate-100">
                  {copy.benefitDeviceTitle}
                </div>
                <p className="text-[12.5px] leading-[1.4] text-slate-600 dark:text-slate-400">
                  {copy.benefitDeviceDesc}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-[21px] w-[21px] shrink-0 text-[#147E52] dark:text-emerald-400" />
              <div className="min-w-0">
                <div className="text-[14.5px] font-semibold text-slate-900 dark:text-slate-100">
                  {copy.benefitPrivacyTitle}
                </div>
                <p className="text-[12.5px] leading-[1.4] text-slate-600 dark:text-slate-400">
                  {copy.benefitPrivacyDesc}
                </p>
              </div>
            </div>
          </div>

          {/* Auth Actions */}
          <div className="mt-[22px] flex flex-col gap-3">
            <button
              type="button"
              disabled={isSigningIn}
              onClick={() => void onGoogleLogin()}
              className="flex min-h-[52px] w-full items-center justify-center gap-3 whitespace-nowrap rounded-[14px] bg-[#147E52] px-[18px] py-3 text-[16px] font-semibold text-white shadow-[0_4px_12px_rgba(20,126,82,0.18)] transition-all hover:bg-[#0f6843] active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E52] focus-visible:ring-offset-2"
            >
              <GoogleWhiteSquareIcon />
              <span>{isSigningIn ? t.auth.signingIn : copy.googleBtn}</span>
            </button>

            <button
              type="button"
              disabled={isSigningIn}
              onClick={onDismiss}
              className="flex min-h-[52px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-[14px] border border-slate-300 bg-white px-[18px] py-3 text-[15.5px] font-semibold text-slate-900 transition-all hover:border-slate-400 hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#147E52] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-600 dark:hover:bg-slate-800"
            >
              <User className="h-[18px] w-[18px] shrink-0 text-[#147E52] dark:text-emerald-400" />
              <span>{copy.guestBtn}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
