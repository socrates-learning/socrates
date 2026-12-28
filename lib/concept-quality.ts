export type QualityRow = {
  id: string;
  name: string;
  placements: { libraryId: string; library: string; topicId: string; topic: string }[];
  available: number;
  sample: null | {
    eligible: number;
    coverage: number;
    repetition: number;
    modes: null | { study: number; cram: number };
    historical: number | null;
    interrupted: number | null;
    outcomes: null | { achieved: number; working: number; mean: number; median: number; rate: number };
  };
};

// Editorial guidance only. Reporting privacy is enforced separately in SQL.
export const reviewThresholds = {
  minimumLearners: 30, minimumMedian: 10, maximumAchievement: 70,
  minimumCoverage: 80, highRepetition: 60, smallInventory: 5,
};

export function reviewSuggestion(row: QualityRow, limits = reviewThresholds) {
  const s = row.sample;
  if (!s?.outcomes || s.eligible < limits.minimumLearners) return 'More observations needed';
  if (s.outcomes.median < limits.minimumMedian || s.outcomes.rate > limits.maximumAchievement ||
      s.coverage < limits.minimumCoverage) return 'No review signal';
  if (row.available === 0) return 'Check current Question availability';
  if (row.available <= limits.smallInventory && s.repetition >= limits.highRepetition)
    return 'Consider more Questions. Broad coverage, frequent repeats and a small current pool accompany slow mastery.';
  if (row.available > limits.smallInventory)
    return 'Review Concept scope. Broad coverage and slow mastery warrant checking explanations and prerequisites before considering subdivision.';
  return 'No review signal';
}
