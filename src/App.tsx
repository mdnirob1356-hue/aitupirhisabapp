import { useEffect, useState } from 'react';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StoreProvider, useStore } from './context/StoreContext';
import { AuthFlow } from './screens/AuthFlow';
import { Calculator } from './screens/Calculator';
import { DailyEntry } from './screens/DailyEntry';
import { History } from './screens/History';
import { HomeDashboard } from './screens/HomeDashboard';
import { MoneyLedger } from './screens/MoneyLedger';
import { ProductCodes } from './screens/ProductCodes';
import { Settings } from './screens/Settings';
import { StaffDirectory } from './screens/StaffDirectory';
import { StaffManagement } from './screens/StaffManagement';
import { StockSummary } from './screens/StockSummary';

function ActiveScreen() {
  const { route } = useStore();

  switch (route) {
    case 'staff-stock':
      return <StaffDirectory />;
    case 'staff-manage':
      return <StaffManagement />;
    case 'daily-entry':
      return <DailyEntry />;
    case 'money-ledger':
      return <MoneyLedger />;
    case 'product-codes':
      return <ProductCodes />;
    case 'stock-summary':
      return <StockSummary />;
    case 'calculator':
      return <Calculator />;
    case 'history':
      return <History />;
    case 'settings':
      return <Settings />;
    case 'home':
    default:
      return <HomeDashboard />;
  }
}

function AuthGate() {
  const { user, authReady, toasts, dismissToast } = useStore();

  if (!authReady) {
    return (
      <div className="auth-canvas min-h-screen w-full flex flex-col items-center justify-center p-page-margin gap-5">
        <div className="auth-squircle w-24 h-24 rounded-[28px] flex items-center justify-center p-4 animate-pulse">
          <img
            src="/icon.svg"
            alt="টুপির হিসাব"
            className="w-full h-full object-contain rounded-[16px]"
          />
        </div>
        <span className="auth-subtle-text font-label text-[13px] font-medium">
          লোড হচ্ছে...
        </span>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthFlow />
        {toasts.length > 0 && (
          <div
            aria-live="polite"
            className="fixed bottom-6 right-4 left-4 sm:left-auto z-50 flex flex-col gap-gutter-xs items-end pointer-events-none"
          >
            {toasts.map((t) => (
              <div
                key={t.id}
                className={`pointer-events-auto max-w-sm w-full sm:w-auto px-gutter-lg py-2.5 rounded-lg border flex items-center justify-between gap-gutter-md font-label text-[13px] font-semibold shadow-lg ${
                  t.tone === 'error'
                    ? 'bg-light-error-container text-light-on-error-container border-light-error/30'
                    : t.tone === 'info'
                      ? 'bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant'
                      : 'bg-light-primary text-light-on-primary border-light-primary'
                }`}
              >
                <span>{t.text}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="বার্তা বন্ধ করুন"
                  className="opacity-80 hover:opacity-100 shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <AppShell>
      <ActiveScreen />
    </AppShell>
  );
}

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  return (
    <ErrorBoundary>
      {mapsQuotaExceeded && (
        <div
          role="alert"
          className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm"
        >
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <StoreProvider>
        <AuthGate />
      </StoreProvider>
    </ErrorBoundary>
  );
}
