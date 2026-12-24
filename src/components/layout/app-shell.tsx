import * as React from "react";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { MobileBottomNav } from "@/components/layout/mobile-bottom-nav";
import { PwaInstallPrompt, PwaUpdateBanner } from "@/components/pwa/pwa-prompts";
import { SyncStatusBanner } from "@/components/sync/sync-status";

/**
 * Dashboard application shell: sidebar + header + scrollable content +
 * PWA update/install banners, offline sync status bar, and mobile bottom nav.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh w-full overflow-x-clip bg-background">
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader />
        <PwaUpdateBanner />
        <PwaInstallPrompt />
        <SyncStatusBanner />
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 pb-24 md:p-6 md:pb-6 lg:p-8">
          {children}
        </main>
        <MobileBottomNav />
      </div>
    </div>
  );
}
