/** A score-only refresh cannot make an old full source snapshot fresh. */
export function scoreRefreshTruth<T extends { fetchedAt: number; meta?: { stale?: boolean; asOf?: string } }>(snapshot: T, matchedEvents: number, observedAt: number) {
  const matched = Number.isSafeInteger(matchedEvents) && matchedEvents > 0 && Number.isFinite(observedAt);
  return {
    fetchedAt: snapshot.fetchedAt,
    meta: {
      ...snapshot.meta,
      stale: snapshot.meta?.stale === true || !matched,
      scoreObservedAt: matched ? new Date(observedAt).toISOString() : null,
    },
  };
}

/** A carry-forward or odds-only set cannot certify a new official fixture refresh. */
export function hasFreshOfficialFixture(matches: readonly { id?: string; kickoff?: string }[], observedAt: number): boolean {
  if (!Number.isFinite(observedAt)) return false;
  return matches.some((m) => {
    const kickoff = Date.parse(m.kickoff ?? "");
    return typeof m.id === "string" && m.id.startsWith("espn-") && Number.isFinite(kickoff) && kickoff >= observedAt - 3 * 864e5 && kickoff <= observedAt + 25 * 864e5;
  });
}
