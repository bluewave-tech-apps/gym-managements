import type { ModificationScope, SessionLifecycleStatus } from "./types";

export interface ScopedSessionCandidate {
  id: string;
  occurrenceDate: string; // YYYY-MM-DD
  startsAt: Date;
  endsAt: Date;
  status: SessionLifecycleStatus;
  isException: boolean;
}

export interface ScopeResolutionResult {
  included: ScopedSessionCandidate[];
  skippedHistorical: ScopedSessionCandidate[];
  skippedTerminal: ScopedSessionCandidate[];
  skippedExceptions: ScopedSessionCandidate[];
}

/**
 * Resolves which sessions are impacted by an explicit recurring-series modification scope.
 * Never returns completed, cancelled, or past sessions.
 * Respects `isException = true` overrides on series-wide edits unless explicitly forced.
 */
export function resolveModificationScope(params: {
  scope: ModificationScope;
  anchorSession: ScopedSessionCandidate;
  seriesSessions: ScopedSessionCandidate[];
  respectExceptions?: boolean;
  now?: Date;
}): ScopeResolutionResult {
  const now = params.now ?? new Date();
  const respectExceptions = params.respectExceptions ?? true;

  const included: ScopedSessionCandidate[] = [];
  const skippedHistorical: ScopedSessionCandidate[] = [];
  const skippedTerminal: ScopedSessionCandidate[] = [];
  const skippedExceptions: ScopedSessionCandidate[] = [];

  const targetCandidates = params.seriesSessions.filter((s) => {
    switch (params.scope) {
      case "this_session_only":
        return s.id === params.anchorSession.id;
      case "this_and_future":
        return (
          s.id === params.anchorSession.id ||
          s.startsAt.getTime() >= params.anchorSession.startsAt.getTime()
        );
      case "all_future_unexecuted":
        return s.startsAt.getTime() > now.getTime();
      case "entire_schedule":
        return true;
    }
  });

  for (const s of targetCandidates) {
    if (s.status === "completed" || s.status === "cancelled") {
      skippedTerminal.push(s);
      continue;
    }
    if (s.status === "in_progress" || (s.endsAt.getTime() <= now.getTime() && s.status !== "draft")) {
      skippedHistorical.push(s);
      continue;
    }
    if (
      respectExceptions &&
      params.scope !== "this_session_only" &&
      s.id !== params.anchorSession.id &&
      s.isException
    ) {
      skippedExceptions.push(s);
      continue;
    }
    included.push(s);
  }

  return { included, skippedHistorical, skippedTerminal, skippedExceptions };
}

export function describeModificationScope(scope: ModificationScope): string {
  switch (scope) {
    case "this_session_only":
      return "Only this single session will be modified. Other occurrences in the series remain unchanged.";
    case "this_and_future":
      return "This session and all future scheduled sessions in the series will be modified. Past, completed, and cancelled sessions are preserved.";
    case "all_future_unexecuted":
      return "All upcoming unexecuted sessions in the series will be modified. Past, in-progress, completed, and cancelled sessions are preserved.";
    case "entire_schedule":
      return "All editable sessions in the series will be modified, while strictly preserving historical, completed, and cancelled records.";
  }
}
