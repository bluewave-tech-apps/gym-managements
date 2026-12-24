import { expect, test } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

test.describe("PWA manifest, service worker & mobile viewport resilience", () => {
  test("manifest.webmanifest and generated icons are valid", () => {
    const manifestPath = path.resolve(process.cwd(), "public/manifest.webmanifest");
    expect(existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      display: string;
      start_url: string;
      icons: Array<{ src: string; sizes: string }>;
    };
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);
    for (const icon of manifest.icons) {
      expect(existsSync(path.resolve(process.cwd(), "public", icon.src.replace(/^\//, "")))).toBe(true);
    }
  });

  test("offline fallback page renders cleanly on mobile viewport without horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const offlineHtml = path.resolve(process.cwd(), "public/offline.html");
    await page.setContent(readFileSync(offlineHtml, "utf8"));
    await expect(page.getByText("You are currently offline")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test("login route fits smartphone (390x844) and tablet (768x1024) without horizontal overflow", async ({
    page,
  }) => {
    for (const vp of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/login");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }
  });
});
