import { AsyncLocalStorage } from "node:async_hooks";

export interface LogContext {
  requestId?: string;
  correlationId?: string;
  userId?: string | null;
  organizationId?: string | null;
  branchId?: string | null;
  service?: string;
}

const logStorage = new AsyncLocalStorage<LogContext>();

export function runWithLogContext<T>(context: LogContext, fn: () => T): T {
  const parent = logStorage.getStore();
  return logStorage.run({ ...parent, ...context }, fn);
}

export function getLogContext(): LogContext | undefined {
  return logStorage.getStore();
}

export function mergeLogContext(patch: Partial<LogContext>): void {
  const store = logStorage.getStore();
  if (!store) return;
  Object.assign(store, patch);
}
