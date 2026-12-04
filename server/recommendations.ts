import { pool } from './db.ts';

type Decision = 'accepted' | 'rejected';

interface SavedRecommendation {
  recommendation_id: string;
  attempt_id: string;
  learner_decision: Decision;
}

export async function saveDecision(learnerId: string, recommendationId: string, decision: Decision) {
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
  if (rows[0]) return { status: 'saved' as const, recommendation: rows[0] };

  const existing = await pool.query(
    `SELECT 1 FROM recommendations JOIN attempts USING (attempt_id)
     WHERE recommendation_id = $1 AND learner_id = $2`,
    [recommendationId, learnerId],
  );
  return { status: existing.rowCount ? 'decided' as const : 'missing' as const };
}
