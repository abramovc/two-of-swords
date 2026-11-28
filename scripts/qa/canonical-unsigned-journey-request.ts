import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";

const localRequire = createRequire(import.meta.url);
const serverOnlyPath = localRequire.resolve("server-only");
localRequire.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
  children: [],
  paths: [],
} as unknown as NodeJS.Module;
Object.assign(globalThis, { AsyncLocalStorage });

// Match the real Next action request boundary, following the existing 728 test.
export async function journeyRequest<T>(path: string, task: () => Promise<T>, cookie = "", requestHeaders: Record<string, string> = {}) {
  const { NextRequest } = localRequire(
    "next/server",
  ) as typeof import("next/server");
  const { createRequestStoreForAPI } = localRequire(
    "next/dist/server/async-storage/request-store.js",
  ) as typeof import("next/dist/server/async-storage/request-store.js");
  const { workAsyncStorage } = localRequire(
    "next/dist/server/app-render/work-async-storage.external.js",
  ) as typeof import("next/dist/server/app-render/work-async-storage.external.js");
  const { workUnitAsyncStorage } = localRequire(
    "next/dist/server/app-render/work-unit-async-storage.external.js",
  ) as typeof import("next/dist/server/app-render/work-unit-async-storage.external.js");
  const store = createRequestStoreForAPI(
    new NextRequest(`http://localhost${path}`, { headers: { ...requestHeaders, cookie } }),
    { pathname: path, search: "" },
    { tags: [], expirationsByCacheKind: new Map() },
    undefined,
    undefined,
  );
  const work = {
    route: "/forms/[slug]",
    page: "/forms/[slug]/page",
    isStaticGeneration: false,
    cacheComponentsEnabled: false,
    dev: false,
    incrementalCache: {},
    previouslyRevalidatedTags: [],
    refreshTagsByCacheKind: new Map(),
    shouldTrackFetchMetrics: false,
    buildId: "qa",
    runInCleanSnapshot: <TResult, TArgs extends unknown[]>(
      callback: (...args: TArgs) => TResult,
      ...args: TArgs
    ) => callback(...args),
    afterContext: {},
  } as unknown as Parameters<typeof workAsyncStorage.run>[0];
  return workAsyncStorage.run(work, () =>
    workUnitAsyncStorage.run(store, task),
  );
}
