import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CameraQrScanner } from "@/features/access/components/camera-qr-scanner";
import type { AccessDecisionResult } from "@/features/access/types";
import { accessMessages } from "@/lib/i18n/locales/access";
import { useScannerPrefsStore } from "@/stores/scanner-prefs-store";

const playScanSoundMock = vi.fn();
vi.mock("@/features/access/lib/scan-sound", () => ({
  playScanSound: (tone: string) => playScanSoundMock(tone),
}));

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({
    locale: "en" as const,
    dir: "ltr" as const,
    t: (key: string, params?: Record<string, string | number>) => {
      const template = (accessMessages.en as Record<string, string>)[key] ?? key;
      if (!params) return template;
      return Object.entries(params).reduce(
        (acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)),
        template,
      );
    },
  }),
}));

vi.mock("@/stores/sync-store", () => ({
  useSyncState: (selector: (s: { connectivity: string }) => unknown) =>
    selector({ connectivity: "online" }),
}));

let mockStartImpl: (
  cameraIdOrConfig: unknown,
  config: unknown,
  onSuccess: (decoded: string) => void,
  onError: () => void,
) => Promise<null>;
let mockStop = vi.fn(() => Promise.resolve());
let mockClear = vi.fn();
let mockGetCameras = vi.fn(() =>
  Promise.resolve([
    { id: "cam-front", label: "Integrated Webcam" },
    { id: "cam-rear", label: "Back Camera" },
  ]),
);
let lastOnDecode: ((decoded: string) => void) | null = null;
let startViewportWasVisible = false;

vi.mock("html5-qrcode", () => {
  class MockHtml5Qrcode {
    static getCameras() {
      return mockGetCameras();
    }
    containerId: string;
    constructor(containerId: string) {
      this.containerId = containerId;
    }
    start(
      cameraIdOrConfig: unknown,
      config: unknown,
      onSuccess: (decoded: string) => void,
      onError: () => void,
    ) {
      const el = document.getElementById(this.containerId);
      startViewportWasVisible = Boolean(el && !el.classList.contains("hidden"));
      lastOnDecode = onSuccess;
      return mockStartImpl(cameraIdOrConfig, config, onSuccess, onError);
    }
    stop() {
      return mockStop();
    }
    clear() {
      mockClear();
    }
    getRunningTrackSettings() {
      return { deviceId: "cam-front" };
    }
  }
  return { Html5Qrcode: MockHtml5Qrcode };
});

function makeDecision(overrides: Partial<AccessDecisionResult> = {}): AccessDecisionResult {
  return {
    result: "allowed",
    decision: "ALLOWED",
    actionPerformed: "check_in",
    attemptId: "att-1",
    requestId: "req-1",
    denialReasonCode: null,
    legacyDenialReasonCode: null,
    denialReasonMessage: null,
    denialReasonMessageAr: null,
    member: {
      id: "mem-1",
      memberNumber: "MEM-000001",
      fullName: "Nour Mando",
      status: "active",
      photoUrl: null,
      homeBranchName: "Downtown",
    },
    subscription: {
      id: "sub-1",
      planName: "Gold Monthly",
      status: "active",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    },
    branch: { id: "br-1", name: "Downtown" },
    openSessionId: null,
    duplicateOpenSession: false,
    attendanceRecordId: "rec-1",
    attendance: null,
    evaluatedAt: "2026-12-30T20:00:00.000Z",
    ...overrides,
  } as AccessDecisionResult;
}

describe("CameraQrScanner", () => {
  const originalMediaDevices = navigator.mediaDevices;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    useScannerPrefsStore.getState().reset();
    lastOnDecode = null;
    startViewportWasVisible = false;
    mockStop = vi.fn(() => Promise.resolve());
    mockClear = vi.fn();
    mockGetCameras = vi.fn(() =>
      Promise.resolve([
        { id: "cam-front", label: "Integrated Webcam" },
        { id: "cam-rear", label: "Back Camera" },
      ]),
    );
    mockStartImpl = () => Promise.resolve(null);

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });

    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
      return window.setTimeout(() => cb(0), 0);
    };
    globalThis.cancelAnimationFrame = (id: number) => {
      window.clearTimeout(id);
    };
  });

  afterEach(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices,
    });
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCaf;
  });

  it("opens a modal with a visible mirrored viewport and starts scanning", async () => {
    const onScan = vi.fn();
    render(<CameraQrScanner onScan={onScan} />);

    fireEvent.click(screen.getByRole("button", { name: "Start Camera Scanner" }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Live")).toBeInTheDocument());
    expect(startViewportWasVisible).toBe(true);

    const viewport = document.querySelector('[data-slot="camera-viewport"]');
    expect(viewport).toHaveAttribute("data-mirrored", "true");

    // Duplicate scans within cooldown only fire once
    act(() => {
      lastOnDecode?.("gmd_v1.tokenA");
      lastOnDecode?.("gmd_v1.tokenA");
    });
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith("gmd_v1.tokenA");
  });

  it("toggles mirror and sound preferences persistently", async () => {
    render(<CameraQrScanner onScan={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Start Camera Scanner" }));
    await waitFor(() => expect(screen.getByText("Live")).toBeInTheDocument());

    const mirrorBtn = screen.getByRole("button", { name: "Mirror" });
    expect(mirrorBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(mirrorBtn);
    expect(mirrorBtn).toHaveAttribute("aria-pressed", "false");
    expect(document.querySelector('[data-slot="camera-viewport"]')).toHaveAttribute(
      "data-mirrored",
      "false",
    );
    expect(useScannerPrefsStore.getState().mirrorOverride).toBe(false);

    const soundBtn = screen.getByRole("button", { name: "Sound" });
    expect(soundBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(soundBtn);
    expect(soundBtn).toHaveAttribute("aria-pressed", "false");
    expect(useScannerPrefsStore.getState().soundEnabled).toBe(false);
  });

  it("stops the camera cleanly when closed via Stop & Close or Escape", async () => {
    render(<CameraQrScanner onScan={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Start Camera Scanner" }));
    await waitFor(() => expect(screen.getByText("Live")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Stop & Close" }));
    await waitFor(() => expect(mockStop).toHaveBeenCalledTimes(1));
    expect(mockClear).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Start Camera Scanner" }));
    await waitFor(() => expect(screen.getByText("Live")).toBeInTheDocument());

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(mockStop).toHaveBeenCalledTimes(2));
  });

  it("stops a late-resolving camera start if the modal is closed mid-start", async () => {
    let resolveStart!: (value: null) => void;
    mockStartImpl = () =>
      new Promise<null>((resolve) => {
        resolveStart = resolve;
      });

    render(<CameraQrScanner onScan={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Start Camera Scanner" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Stop & Close" }));
    await act(async () => {
      resolveStart(null);
      await Promise.resolve();
    });

    await waitFor(() => expect(mockStop).toHaveBeenCalled());
  });

  it("shows decision banner, plays sound only for new scans, supports Check In Now and dismiss", async () => {
    const onCheckInNow = vi.fn();
    const onClearDecision = vi.fn();
    const { rerender } = render(
      <CameraQrScanner
        onScan={vi.fn()}
        canCheckIn
        onCheckInNow={onCheckInNow}
        onClearDecision={onClearDecision}
        lastDecision={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Start Camera Scanner" }));
    await waitFor(() => expect(screen.getByText("Live")).toBeInTheDocument());
    expect(playScanSoundMock).not.toHaveBeenCalled();

    const allowedDecision = makeDecision({
      attemptId: "att-2",
      actionPerformed: "validate_only",
      evaluatedAt: "2026-12-30T20:01:00.000Z",
    });

    rerender(
      <CameraQrScanner
        onScan={vi.fn()}
        canCheckIn
        onCheckInNow={onCheckInNow}
        onClearDecision={onClearDecision}
        lastDecision={allowedDecision}
      />,
    );

    expect(screen.getByText("Access Allowed")).toBeInTheDocument();
    expect(screen.getByText("Nour Mando")).toBeInTheDocument();
    expect(playScanSoundMock).toHaveBeenCalledWith("allowed");

    fireEvent.click(screen.getByRole("button", { name: "Check In Now" }));
    expect(onCheckInNow).toHaveBeenCalledWith("att-2");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss scan result" }));
    expect(onClearDecision).toHaveBeenCalledTimes(1);

    const deniedDecision = makeDecision({
      attemptId: "att-3",
      result: "denied",
      decision: "DENIED",
      denialReasonCode: "SUBSCRIPTION_EXPIRED",
      denialReasonMessage: "Subscription has expired.",
      evaluatedAt: "2026-12-30T20:02:00.000Z",
    });
    rerender(
      <CameraQrScanner
        onScan={vi.fn()}
        canCheckIn
        onCheckInNow={onCheckInNow}
        onClearDecision={onClearDecision}
        lastDecision={deniedDecision}
      />,
    );
    expect(screen.getByText("Access Denied")).toBeInTheDocument();
    expect(screen.getByText("SUBSCRIPTION_EXPIRED")).toBeInTheDocument();
    expect(playScanSoundMock).toHaveBeenLastCalledWith("denied");
  });

  it("shows unsupported error and retry button when camera API is unavailable", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: undefined,
    });

    render(<CameraQrScanner onScan={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Start Camera Scanner" }));

    expect(
      await screen.findByText(accessMessages.en["access.camera.unsupported"]),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry Camera" })).toBeInTheDocument();
  });
});
