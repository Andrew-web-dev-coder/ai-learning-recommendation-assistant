import { pool } from './db.ts';
import type { DecisionRepository, SavedRecommendation } from './recommendations.ts';

export const postgresDecisionRepository: DecisionRepository = {
  async decidePending(learnerId, recommendationId, decision) {
    const { rows } = await pool.query<SavedRecommendation>(
      `UPDATE recommendations
       SET learner_decision = $1
       WHERE recommendation_id = $2
         AND learner_decision = 'pending'
         AND EXISTS (SELECT 1 FROM attempts a
                     WHERE a.attempt_id = recommendations.attempt_id AND a.learner_id = $3)
       RETURNING recommendation_id, attempt_id, learner_decision`,
      [decision, recommendationId, learnerId],
    );
    return rows[0];
  },

  async ownsRecommendation(learnerId, recommendationId) {
    const existing = await pool.query(
      `SELECT 1 FROM recommendations JOIN attempts USING (attempt_id)
       WHERE recommendation_id = $1 AND learner_id = $2`,
      [recommendationId, learnerId],
    );
    return existing.rowCount !== 0;
  },
};
