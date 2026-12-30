import { beforeEach, describe, expect, it } from "vitest";
import { inferDefaultMirror, useScannerPrefsStore } from "@/stores/scanner-prefs-store";

describe("inferDefaultMirror", () => {
  it("mirrors front/integrated desktop webcams by default", () => {
    expect(inferDefaultMirror("Integrated Webcam (0c45:672e)", false)).toBe(true);
    expect(inferDefaultMirror("FaceTime HD Camera", false)).toBe(true);
    expect(inferDefaultMirror("User Camera", true)).toBe(true);
  });

  it("does not mirror rear/environment cameras", () => {
    expect(inferDefaultMirror("Back Camera", true)).toBe(false);
    expect(inferDefaultMirror("Rear Dual Camera", false)).toBe(false);
    expect(inferDefaultMirror("environment", true)).toBe(false);
  });

  it("falls back to pointer type when camera label is empty or unknown", () => {
    expect(inferDefaultMirror(undefined, false)).toBe(true);
    expect(inferDefaultMirror("USB Video Device", false)).toBe(true);
    expect(inferDefaultMirror(undefined, true)).toBe(false);
    expect(inferDefaultMirror("", true)).toBe(false);
  });
});

describe("useScannerPrefsStore", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useScannerPrefsStore.getState().reset();
  });

  it("starts with expected defaults", () => {
    const state = useScannerPrefsStore.getState();
    expect(state.preferredCameraId).toBeNull();
    expect(state.mirrorOverride).toBeNull();
    expect(state.soundEnabled).toBe(true);
  });

  it("updates and persists camera, mirror, and sound preferences", () => {
    const store = useScannerPrefsStore.getState();
    store.setPreferredCameraId("cam-usb-1");
    store.setMirrorOverride(false);
    store.setSoundEnabled(false);

    const updated = useScannerPrefsStore.getState();
    expect(updated.preferredCameraId).toBe("cam-usb-1");
    expect(updated.mirrorOverride).toBe(false);
    expect(updated.soundEnabled).toBe(false);

    const raw = window.localStorage.getItem("gym.scanner-prefs.v1");
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!) as { state: Record<string, unknown> };
    expect(parsed.state).toEqual({
      preferredCameraId: "cam-usb-1",
      mirrorOverride: false,
      soundEnabled: false,
    });
  });

  it("resets back to default preferences", () => {
    useScannerPrefsStore.getState().setPreferredCameraId("cam-2");
    useScannerPrefsStore.getState().setMirrorOverride(true);
    useScannerPrefsStore.getState().setSoundEnabled(false);

    useScannerPrefsStore.getState().reset();
    expect(useScannerPrefsStore.getState().preferredCameraId).toBeNull();
    expect(useScannerPrefsStore.getState().mirrorOverride).toBeNull();
    expect(useScannerPrefsStore.getState().soundEnabled).toBe(true);
  });
});
