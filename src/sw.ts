/// <reference lib="webworker" />

/*
 * Gym Management System — Service Worker
 *
 * Caching strategies:
 * - Application shell & precached static assets: Cache First
 * - Hashed Vite assets (/assets/*): Cache First (immutable)
 * - Public images (excluding private signed URLs with ?token=): Cache First w/ TTL + max entries
 * - Navigation requests: Network First (short timeout) -> cached shell "/" -> "/offline.html"
 * - Auth endpoints, GoTrue, mutations, _serverFn RPCs: Network Only
 *
 * Safety rules:
 * - Never deletes IndexedDB (outbox & pending operations survive updates).
 * - Never calls skipWaiting() automatically; waits for explicit SKIP_WAITING message
 *   after the UI verifies pending outbox status and prompts the user.
 * - Never caches responses marked `private` or `no-store`, or bearing Authorization headers.
 */

declare const self: ServiceWorkerGlobalScope & {
  __GYM_SW_VERSION__?: string;
  __GYM_PRECACHE_URLS__?: string[];
};

const SW_VERSION = self.__GYM_SW_VERSION__ ?? "dev-v1";
const SHELL_CACHE = `gym-shell-${SW_VERSION}`;
const ASSET_CACHE = `gym-assets-${SW_VERSION}`;
const IMAGE_CACHE = `gym-images-v1`;
const IMAGE_MAX_ENTRIES = 60;
const IMAGE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const NAV_TIMEOUT_MS = 4000;

const BASE_SHELL_URLS = [
  "/offline.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];

const PRECACHE_ASSETS = Array.isArray(self.__GYM_PRECACHE_URLS__)
  ? self.__GYM_PRECACHE_URLS__
  : [];

const AUTH_PATH_PREFIXES = [
  "/auth/",
  "/api/auth/",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/mfa-challenge",
  "/account-suspended",
  "/session-expired",
  "/invitations/",
];

function isAuthOrMutationPath(url: URL, request: Request): boolean {
  if (request.method !== "GET") return true;
  if (url.pathname.startsWith("/_serverFn")) return true;
  if (url.pathname.startsWith("/api/sync/")) return true;
  if (url.pathname.startsWith("/api/")) return true;
  if (url.pathname.includes("/auth/v1/")) return true;
  if (AUTH_PATH_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return true;
  if (request.headers.has("authorization")) return true;
  return false;
}

function isCacheableResponse(response: Response): boolean {
  if (!response || !response.ok) return false;
  if (response.type !== "basic" && response.type !== "cors") return false;
  const cc = (response.headers.get("cache-control") ?? "").toLowerCase();
  if (cc.includes("no-store") || cc.includes("private")) return false;
  return true;
}

function isImageRequest(url: URL, request: Request): boolean {
  if (request.destination === "image") return true;
  return /\.(?:png|jpg|jpeg|webp|gif|svg|ico|avif)$/i.test(url.pathname);
}

function isPrivateSignedUrl(url: URL): boolean {
  return (
    url.searchParams.has("token") ||
    url.searchParams.has("X-Amz-Signature") ||
    url.pathname.includes("/object/sign/")
  );
}

async function trimImageCache(cache: Cache): Promise<void> {
  const keys = await cache.keys();
  const now = Date.now();
  const entries: Array<{ req: Request; cachedAt: number }> = [];

  for (const req of keys) {
    const res = await cache.match(req);
    const tsHeader = res?.headers.get("x-gym-sw-cached-at");
    const cachedAt = tsHeader ? Number(tsHeader) : 0;
    if (cachedAt > 0 && now - cachedAt > IMAGE_MAX_AGE_MS) {
      await cache.delete(req);
    } else {
      entries.push({ req, cachedAt });
    }
  }

  if (entries.length > IMAGE_MAX_ENTRIES) {
    entries.sort((a, b) => a.cachedAt - b.cachedAt);
    const excess = entries.length - IMAGE_MAX_ENTRIES;
    for (let i = 0; i < excess; i++) {
      const target = entries[i];
      if (target) await cache.delete(target.req);
    }
  }
}

async function fetchWithTimeout(request: Request, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const shellCache = await caches.open(SHELL_CACHE);
      await Promise.allSettled(
        BASE_SHELL_URLS.map(async (url) => {
          const res = await fetch(url, { cache: "reload" });
          if (res.ok) await shellCache.put(url, res);
        }),
      );

      // Warm root shell best-effort (skip if redirected to /login)
      try {
        const rootRes = await fetch("/", { credentials: "same-origin" });
        if (rootRes.ok && !rootRes.redirected && isCacheableResponse(rootRes)) {
          await shellCache.put("/", rootRes);
        }
      } catch {
        // Offline or auth redirect during install — offline.html still cached
      }

      if (PRECACHE_ASSETS.length > 0) {
        const assetCache = await caches.open(ASSET_CACHE);
        await Promise.allSettled(
          PRECACHE_ASSETS.map(async (url) => {
            const res = await fetch(url);
            if (isCacheableResponse(res)) await assetCache.put(url, res);
          }),
        );
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, ASSET_CACHE, IMAGE_CACHE]);
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("gym-") && !keep.has(key))
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data as { type?: string } | undefined;
  if (data?.type === "SKIP_WAITING") {
    void self.skipWaiting();
  }
  if (data?.type === "GET_VERSION") {
    event.ports[0]?.postMessage({ version: SW_VERSION });
  }
});

self.addEventListener("sync", (event) => {
  const syncEvent = event as ExtendableEvent & { tag?: string };
  if (syncEvent.tag === "gym-sync-outbox") {
    syncEvent.waitUntil(
      (async () => {
        const allClients = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true,
        });
        for (const client of allClients) {
          client.postMessage({ type: "TRIGGER_SYNC_OUTBOX" });
        }
      })(),
    );
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only handle http/https requests
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Never intercept cross-origin APIs or Supabase auth/realtime/storage signed calls
  if (url.origin !== self.location.origin) return;

  // Auth, API mutations, sync endpoints, serverFns: strictly Network Only
  if (isAuthOrMutationPath(url, request)) return;

  // Navigation requests: Network First with short timeout -> cached shell -> offline.html
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const networkRes = await fetchWithTimeout(request, NAV_TIMEOUT_MS);
          if (networkRes.ok && !networkRes.redirected && isCacheableResponse(networkRes)) {
            const shellCache = await caches.open(SHELL_CACHE);
            // Store non-PII generic shell key; never store query-bearing URLs blindly
            if (url.pathname === "/") {
              void shellCache.put("/", networkRes.clone());
            }
          }
          return networkRes;
        } catch {
          const shellCache = await caches.open(SHELL_CACHE);
          const cachedRoot = await shellCache.match("/");
          if (cachedRoot) return cachedRoot;
          const offlineFallback = await shellCache.match("/offline.html");
          if (offlineFallback) return offlineFallback;
          return new Response("Offline", {
            status: 503,
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
        }
      })(),
    );
    return;
  }

  // Hashed Vite assets & fonts/manifest/icons: Cache First
  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    request.destination === "font" ||
    request.destination === "style" ||
    request.destination === "script"
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSET_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        const networkRes = await fetch(request);
        if (isCacheableResponse(networkRes)) {
          await cache.put(request, networkRes.clone());
        }
        return networkRes;
      })(),
    );
    return;
  }

  // Public images: Cache First with TTL & bounded entries
  if (isImageRequest(url, request) && !isPrivateSignedUrl(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(IMAGE_CACHE);
        const cached = await cache.match(request);
        if (cached) {
          const ts = Number(cached.headers.get("x-gym-sw-cached-at") ?? "0");
          if (ts === 0 || Date.now() - ts <= IMAGE_MAX_AGE_MS) {
            return cached;
          }
        }
        try {
          const networkRes = await fetch(request);
          if (isCacheableResponse(networkRes)) {
            const headers = new Headers(networkRes.headers);
            headers.set("x-gym-sw-cached-at", String(Date.now()));
            const stamped = new Response(await networkRes.clone().blob(), {
              status: networkRes.status,
              statusText: networkRes.statusText,
              headers,
            });
            await cache.put(request, stamped);
            void trimImageCache(cache);
          }
          return networkRes;
        } catch {
          if (cached) return cached;
          return new Response("", { status: 404 });
        }
      })(),
    );
  }
});
