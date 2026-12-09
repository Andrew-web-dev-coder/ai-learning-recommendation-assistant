export type Decision = 'accepted' | 'rejected';

export interface SavedRecommendation {
  recommendation_id: string;
  attempt_id: string;
  learner_decision: Decision;
}

export interface DecisionRepository {
  // Apply the ownership and pending predicates atomically.
  decidePending(learnerId: string, recommendationId: string, decision: Decision):
    Promise<SavedRecommendation | undefined>;
  ownsRecommendation(learnerId: string, recommendationId: string): Promise<boolean>;
}

export async function saveDecision(
  repository: DecisionRepository, learnerId: string, recommendationId: string, decision: Decision,
) {
  const recommendation = await repository.decidePending(learnerId, recommendationId, decision);
  if (recommendation) return { status: 'saved' as const, recommendation };

  const owned = await repository.ownsRecommendation(learnerId, recommendationId);
  return { status: owned ? 'decided' as const : 'missing' as const };
}
