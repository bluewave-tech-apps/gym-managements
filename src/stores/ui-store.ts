import { Store, useStore } from "@tanstack/react-store";

/**
 * UI (client-only) state via TanStack Store.
 *
 * Responsibility boundary:
 * - TanStack Query owns SERVER state (data fetched from server functions).
 * - TanStack Store owns ephemeral CLIENT state (layout, panels, toggles).
 * Never mirror server data into this store — that duplicates Query's cache
 * and creates stale copies.
 */
export interface UiState {
  /** Desktop sidebar collapsed to icon rail. */
  sidebarCollapsed: boolean;
  /** Mobile sidebar (sheet) open. */
  mobileSidebarOpen: boolean;
}

export const uiStore = new Store<UiState>({
  sidebarCollapsed: false,
  mobileSidebarOpen: false,
});

export function setSidebarCollapsed(collapsed: boolean): void {
  uiStore.setState((prev) => ({ ...prev, sidebarCollapsed: collapsed }));
}

export function toggleSidebarCollapsed(): void {
  uiStore.setState((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed }));
}

export function setMobileSidebarOpen(open: boolean): void {
  uiStore.setState((prev) => ({ ...prev, mobileSidebarOpen: open }));
}

/** Subscribe to the full UI state slice used by the shell. */
export function useUiState(): UiState {
  return useStore(uiStore, (state) => state);
}
