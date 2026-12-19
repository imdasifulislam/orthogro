import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useTranslation } from '../i18n';

const OFFLINE_POPUP_DURATION_MS = 4000;

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { t } = useTranslation();
  const [visible, setVisible] = useState(!isOnline);

  useEffect(() => {
    if (isOnline) {
      setVisible(false);
      return;
    }

    setVisible(true);
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, OFFLINE_POPUP_DURATION_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isOnline]);

  if (!visible || isOnline) return null;

  return (
    <div className="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 justify-center lg:bottom-6">
      <div
        role="status"
        aria-live="polite"
        onClick={() => setVisible(false)}
        className="pointer-events-auto flex w-fit max-w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50/95 px-4 py-2.5 text-center text-xs font-semibold text-amber-900 shadow-lg backdrop-blur-md dark:border-amber-800 dark:bg-amber-950/95 dark:text-amber-200"
      >
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
        <span className="leading-snug">{t.pwa.offlineBanner}</span>
      </div>
    </div>
  );
};
