import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveDecision } from './recommendations.ts';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('./db.ts', () => ({ pool: { query } }));

beforeEach(() => query.mockReset());

describe('saveDecision', () => {
  it.each(['accepted', 'rejected'] as const)('returns the saved %s decision', async decision => {
    const recommendation = { recommendation_id: '25', attempt_id: '12', learner_decision: decision };
    query.mockResolvedValueOnce({ rows: [recommendation] });
    expect(await saveDecision('9', '25', decision)).toEqual({ status: 'saved', recommendation });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.any(String), [decision, '25', '9']);
  });

  it.each([[1, 'decided'], [0, 'missing']])(
    'reports %s owned records as %s after the conditional update changes no rows',
    async (rowCount, status) => {
      query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rowCount });
      expect(await saveDecision('9', '25', 'accepted')).toEqual({ status });
      expect(query).toHaveBeenCalledTimes(2);
      expect(query).toHaveBeenNthCalledWith(2, expect.any(String), ['25', '9']);
    },
  );

  it('propagates database failures for HTTP error handling', async () => {
    const failure = new Error('database failure');
    query.mockRejectedValueOnce(failure);
    await expect(saveDecision('9', '25', 'accepted')).rejects.toBe(failure);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
