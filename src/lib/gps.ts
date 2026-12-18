// GPS fix helpers: keep the most accurate fresh fix and grade its accuracy.
export type GpsFix = { lat: number; lng: number; accuracy: number | null; at: number; speed: number | null };

export type AccuracyQuality = { label: string; tone: "good" | "ok" | "weak" | "none" };

export function accuracyQuality(meters: number | null | undefined): AccuracyQuality {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return { label: "No fix", tone: "none" };
  if (meters <= 10) return { label: "High accuracy", tone: "good" };
  if (meters <= 30) return { label: "Good accuracy", tone: "ok" };
  if (meters <= 100) return { label: "Fair accuracy", tone: "ok" };
  return { label: "Low accuracy", tone: "weak" };
}

// Use the newest fix while moving fast. While still, use the most accurate fix from the last 15 seconds.
export function pickBestFix(fixes: GpsFix[], maxAgeMs = 15_000): GpsFix | null {
  if (!fixes.length) return null;
  const cutoff = Date.now() - maxAgeMs;
  const fresh = fixes.filter((f) => f.at >= cutoff);
  const pool = fresh.length ? fresh : [fixes[fixes.length - 1]];
  const latest = pool[pool.length - 1];
  if (latest.speed !== null && latest.speed > 3) return latest;
  let best = pool[0];
  for (const f of pool) {
    const fa = f.accuracy ?? Number.POSITIVE_INFINITY;
    const ba = best.accuracy ?? Number.POSITIVE_INFINITY;
    if (fa < ba || (fa === ba && f.at > best.at)) best = f;
  }
  return best;
}

export function pruneFixes(fixes: GpsFix[], maxAgeMs = 60_000): GpsFix[] {
  const cutoff = Date.now() - maxAgeMs;
  const kept = fixes.filter((f) => f.at >= cutoff);
  return kept.length ? kept.slice(-30) : fixes.slice(-3);
}
