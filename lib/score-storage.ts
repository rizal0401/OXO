export interface ScoreRecord {
  left: number;
  right: number;
  draw: number;
}

export const SCORE_BUCKETS = {
  classicBot: "oxo_scores_classic_bot",
  classicOnline: "oxo_scores_classic_online",
  ultimateBot: "oxo_scores_ultimate_bot",
  ultimateOnline: "oxo_scores_ultimate_online",
} as const;

const memoryFallback = new Map<string, string>();

export function loadScores(bucketKey: string): ScoreRecord {
  let raw: string | null = null;
  if (typeof window !== "undefined") {
    try {
      raw = window.localStorage.getItem(bucketKey);
    } catch {
      raw = memoryFallback.get(bucketKey) ?? null;
    }
  } else {
    raw = memoryFallback.get(bucketKey) ?? null;
  }

  if (!raw) {
    return { left: 0, right: 0, draw: 0 };
  }

  try {
    const parsed = JSON.parse(raw) as Partial<ScoreRecord>;
    return {
      left: typeof parsed.left === "number" ? Math.trunc(parsed.left) : 0,
      right: typeof parsed.right === "number" ? Math.trunc(parsed.right) : 0,
      draw: typeof parsed.draw === "number" ? Math.trunc(parsed.draw) : 0,
    };
  } catch {
    return { left: 0, right: 0, draw: 0 };
  }
}

export function saveScores(bucketKey: string, record: ScoreRecord): void {
  const serialized = JSON.stringify({
    left: record.left,
    right: record.right,
    draw: record.draw,
  });
  memoryFallback.set(bucketKey, serialized);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(bucketKey, serialized);
    } catch {
      // Fallback already populated.
    }
  }
}

export function resetScores(bucketKey: string): void {
  memoryFallback.delete(bucketKey);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(bucketKey);
    } catch {
      // Ignore storage errors.
    }
  }
}
