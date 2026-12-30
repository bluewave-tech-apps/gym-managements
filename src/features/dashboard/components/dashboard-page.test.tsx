import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { DashboardSummary } from "@/server/functions/dashboard";

const mockGetDashboardSummary = vi.fn<() => Promise<DashboardSummary>>();
let mockPermissions = new Set<string>();

vi.mock("@/server/functions/dashboard", () => ({
  getDashboardSummary: () => mockGetDashboardSummary(),
}));

vi.mock("@/hooks/use-permission", () => ({
  useAuthorization: () => ({
    hasPermission: (code: string) => mockPermissions.has(code),
    hasAnyPermission: (codes: string[]) => codes.some((c) => mockPermissions.has(c)),
  }),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="recharts-responsive">{children}</div>
  ),
  BarChart: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="recharts-barchart">{children}</div>
  ),
  Bar: () => <div />,
  CartesianGrid: () => <div />,
  XAxis: () => <div />,
  YAxis: () => <div />,
  Tooltip: () => <div />,
}));

import { DashboardPage } from "@/features/dashboard/components/dashboard-page";
import { I18nProvider } from "@/lib/i18n";

function renderDashboard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <DashboardPage />
      </QueryClientProvider>
    </I18nProvider>,
  );
}

describe("DashboardPage", () => {
  beforeEach(() => {
    mockPermissions = new Set();
    mockGetDashboardSummary.mockReset();
    window.localStorage.clear();
  });

  it("shows loading skeleton state before data resolves", () => {
    mockGetDashboardSummary.mockReturnValue(new Promise(() => {}));
    renderDashboard();
    expect(screen.getByText("Loading your gym overview…")).toBeInTheDocument();
  });

  it("renders error recovery state when fetch fails", async () => {
    mockGetDashboardSummary.mockRejectedValue(new Error("Network error"));
    renderDashboard();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("renders empty states when zero KPIs, check-ins, and activity exist", async () => {
    mockGetDashboardSummary.mockResolvedValue({
      stats: [],
      weeklyCheckIns: [{ day: "Mon", checkIns: 0 }],
      recentActivity: [],
    });
    renderDashboard();
    expect(await screen.findByText("No KPIs available")).toBeInTheDocument();
    expect(screen.getByText("No check-ins recorded")).toBeInTheDocument();
    expect(screen.getByText("No recent activity")).toBeInTheDocument();
  });

  it("renders live data without stale mock copy and gates primary CTA by permission", async () => {
    mockPermissions = new Set(["membership_access.validate", "members.create"]);
    mockGetDashboardSummary.mockResolvedValue({
      stats: [
        {
          id: "active-members",
          label: "Active members",
          value: "142",
          delta: "Live",
          deltaTone: "neutral",
        },
      ],
      weeklyCheckIns: [
        { day: "Mon", checkIns: 12 },
        { day: "Tue", checkIns: 19 },
      ],
      recentActivity: [
        { id: "a1", label: "member created", detail: "member", time: "10:15 AM" },
      ],
    });
    renderDashboard();

    expect(await screen.findByText("142")).toBeInTheDocument();
    expect(screen.queryByText(/mock data/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/foundation phase/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Scan \/ Check in/i })).toHaveAttribute(
      "href",
      "/access",
    );
    expect(screen.getByRole("button", { name: /Quick actions/i })).toBeInTheDocument();
    expect(screen.getByTestId("recharts-barchart")).toBeInTheDocument();
    expect(screen.getByText("member created")).toBeInTheDocument();
  });
});
