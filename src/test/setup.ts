import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Unmount React trees between tests (RTL auto-cleanup needs globals off in
// some configs; doing it explicitly keeps component tests deterministic).
afterEach(() => {
  cleanup();
});
