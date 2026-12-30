import * as React from "react";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { MobileBottomNav } from "@/components/layout/mobile-bottom-nav";
import { PwaInstallPrompt, PwaUpdateBanner } from "@/components/pwa/pwa-prompts";
import { SyncStatusBanner } from "@/components/sync/sync-status";
import { useI18n } from "@/lib/i18n";

/**
 * Dashboard application shell: skip link + sidebar + header + scrollable content +
 * PWA update/install banners, offline sync status bar, and mobile bottom nav.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();

  return (
    <div className="flex min-h-svh w-full overflow-x-clip bg-background">
      <a
        href="#main-content"
        className="sr-only print:hidden focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-sm"
      >
        {t("a11y.skipToContent")}
      </a>
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader />
        <PwaUpdateBanner />
        <PwaInstallPrompt />
        <SyncStatusBanner />
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 p-4 pb-24 focus:outline-none sm:p-6 sm:pb-24 md:pb-8 lg:p-8 print:m-0 print:max-w-none print:overflow-visible print:p-0"
        >
          {children}
        </main>
        <MobileBottomNav />
      </div>
    </div>
  );
}
