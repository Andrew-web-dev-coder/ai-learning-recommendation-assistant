import { describe, expect, it, vi } from 'vitest';
import { saveDecision, type DecisionRepository } from './recommendations.ts';

function fixture() {
  return {
    decidePending: vi.fn<DecisionRepository['decidePending']>(),
    ownsRecommendation: vi.fn<DecisionRepository['ownsRecommendation']>(),
  };
}

const learnerId = '9';
const recommendationId = '9007199254740993';

describe('saveDecision', () => {
  it.each(['accepted', 'rejected'] as const)('returns the saved %s decision', async decision => {
    const repository = fixture();
    const recommendation = { recommendation_id: recommendationId, attempt_id: '12', learner_decision: decision };
    repository.decidePending.mockResolvedValue(recommendation);
    expect(await saveDecision(repository, learnerId, recommendationId, decision)).toEqual({ status: 'saved', recommendation });
    expect(repository.decidePending).toHaveBeenCalledExactlyOnceWith(learnerId, recommendationId, decision);
    expect(repository.ownsRecommendation).not.toHaveBeenCalled();
  });

  it.each([[true, 'decided'], [false, 'missing']] as const)(
    'reports ownership %s as %s after the conditional update changes no rows',
    async (owned, status) => {
      const repository = fixture();
      repository.decidePending.mockResolvedValue(undefined);
      repository.ownsRecommendation.mockResolvedValue(owned);
      expect(await saveDecision(repository, learnerId, recommendationId, 'accepted')).toEqual({ status });
      expect(repository.decidePending).toHaveBeenCalledBefore(repository.ownsRecommendation);
      expect(repository.ownsRecommendation).toHaveBeenCalledExactlyOnceWith(learnerId, recommendationId);
    },
  );

  it('propagates update failures without reading ownership', async () => {
    const repository = fixture();
    const failure = new Error('database failure');
    repository.decidePending.mockRejectedValue(failure);
    await expect(saveDecision(repository, learnerId, recommendationId, 'accepted')).rejects.toBe(failure);
    expect(repository.decidePending).toHaveBeenCalledTimes(1);
    expect(repository.ownsRecommendation).not.toHaveBeenCalled();
  });

  it('propagates ownership lookup failures', async () => {
    const repository = fixture();
    const failure = new Error('database failure');
    repository.ownsRecommendation.mockRejectedValue(failure);
    await expect(saveDecision(repository, learnerId, recommendationId, 'accepted')).rejects.toBe(failure);
  });
});
