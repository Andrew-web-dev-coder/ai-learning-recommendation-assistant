import { pool } from './db.ts';
import type { AssessmentRule, AttemptPersistence, RecommendationRule } from './attempt-service.ts';

export const postgresAttemptPersistence: AttemptPersistence = {
  async connect() {
    const client = await pool.connect();
    return {
      async begin() { await client.query('BEGIN'); },
      async commit() { await client.query('COMMIT'); },
      async rollback() { await client.query('ROLLBACK'); },
      release(discard) { client.release(discard); },

      async learnerExists(learnerId) {
        const { rowCount } = await client.query(
          'SELECT learner_id FROM learners WHERE learner_id = $1',
          [learnerId],
        );
        return rowCount !== 0;
      },

      async activeExerciseExists(exerciseId) {
        const { rowCount } = await client.query(
          'SELECT exercise_id FROM exercises WHERE exercise_id = $1 AND is_active = TRUE',
          [exerciseId],
        );
        return rowCount !== 0;
      },

      async findLatestAssessmentRule(exerciseId) {
        const { rows } = await client.query<AssessmentRule>(
          `SELECT answer_rule_id, expected_answer, error_category_id
           FROM exercise_answer_rules
           WHERE exercise_id = $1
           ORDER BY rule_version DESC, answer_rule_id DESC
           LIMIT 1`,
          [exerciseId],
        );
        return rows[0];
      },

      async insertAttempt(input, ruleId, isCorrect, errorCategoryId) {
        const { rows } = await client.query<{ attempt_id: string }>(
          `INSERT INTO attempts (
             learner_id, exercise_id, answer_rule_id, submitted_answer, is_correct, error_category_id
           )
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING attempt_id`,
          [input.learnerId, input.exerciseId, ruleId, input.submittedAnswer, isCorrect, errorCategoryId],
        );
        return rows[0].attempt_id;
      },

      async findPreferredRecommendation(errorCategoryId) {
        const { rows } = await client.query<RecommendationRule>(
          `SELECT rr.recommendation_rule_id, t.topic_id, t.title AS recommended_topic
           FROM recommendation_rules rr
           JOIN topics t ON t.topic_id = rr.recommended_topic_id
           WHERE rr.error_category_id = $1 AND rr.is_active = TRUE
           ORDER BY rr.priority ASC, rr.recommendation_rule_id ASC
           LIMIT 1`,
          [errorCategoryId],
        );
        return rows[0];
      },

      async insertRecommendation(attemptId, ruleId, explanation) {
        const { rows } = await client.query<{ recommendation_id: string; learner_decision: 'pending' }>(
          `INSERT INTO recommendations (
             attempt_id, recommendation_rule_id, explanation, learner_decision
           )
           VALUES ($1, $2, $3, $4)
           RETURNING recommendation_id, learner_decision`,
          [attemptId, ruleId, explanation, 'pending'],
        );
        return rows[0];
      },
    };
  },
};
