import { and, asc, desc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { pool } from './db.ts';
import type { AttemptPersistence } from './attempt-service.ts';
import { attempts, exerciseAnswerRules, exercises, learners, recommendationRules, recommendations, topics } from './schema.ts';

export const postgresAttemptPersistence: AttemptPersistence = {
  async connect() {
    // All ORM queries and transaction commands use this same checked-out client.
    const client = await pool.connect();
    const db = drizzle(client);
    return {
      async begin() { await client.query('BEGIN'); },
      async commit() { await client.query('COMMIT'); },
      async rollback() { await client.query('ROLLBACK'); },
      release(discard) { client.release(discard); },

      async learnerExists(learnerId) {
        const rows = await db.select({ id: learners.learnerId }).from(learners)
          .where(eq(learners.learnerId, BigInt(learnerId)));
        return rows.length !== 0;
      },

      async activeExerciseExists(exerciseId) {
        const rows = await db.select({ id: exercises.exerciseId }).from(exercises)
          .where(and(eq(exercises.exerciseId, BigInt(exerciseId)), eq(exercises.isActive, true)));
        return rows.length !== 0;
      },

      async findLatestAssessmentRule(exerciseId) {
        const [rule] = await db.select({
          id: exerciseAnswerRules.answerRuleId,
          explanation: exerciseAnswerRules.expectedAnswer,
          category: exerciseAnswerRules.errorCategoryId,
        }).from(exerciseAnswerRules)
          .where(eq(exerciseAnswerRules.exerciseId, BigInt(exerciseId)))
          .orderBy(desc(exerciseAnswerRules.ruleVersion), desc(exerciseAnswerRules.answerRuleId)).limit(1);
        return rule && {
          answer_rule_id: String(rule.id),
          expected_answer: rule.explanation,
          error_category_id: rule.category === null ? null : String(rule.category),
        };
      },

      async insertAttempt(input, ruleId, isCorrect, errorCategoryId) {
        const [attempt] = await db.insert(attempts).values({
          learnerId: BigInt(input.learnerId),
          exerciseId: BigInt(input.exerciseId),
          answerRuleId: BigInt(ruleId),
          submittedAnswer: input.submittedAnswer,
          isCorrect,
          errorCategoryId: errorCategoryId === null ? null : BigInt(errorCategoryId),
        }).returning({ id: attempts.attemptId });
        return String(attempt.id);
      },

      async findPreferredRecommendation(errorCategoryId) {
        const [rule] = await db.select({
          id: recommendationRules.recommendationRuleId,
          topicId: topics.topicId,
          title: topics.title,
        }).from(recommendationRules)
          .innerJoin(topics, eq(topics.topicId, recommendationRules.recommendedTopicId))
          .where(and(
            eq(recommendationRules.errorCategoryId, BigInt(errorCategoryId)), eq(recommendationRules.isActive, true),
          ))
          .orderBy(asc(recommendationRules.priority), asc(recommendationRules.recommendationRuleId)).limit(1);
        return rule && {
          recommendation_rule_id: String(rule.id),
          topic_id: String(rule.topicId),
          recommended_topic: rule.title,
        };
      },

      async insertRecommendation(attemptId, ruleId, explanation) {
        const [saved] = await db.insert(recommendations).values({
          attemptId: BigInt(attemptId),
          recommendationRuleId: BigInt(ruleId),
          explanation,
          learnerDecision: 'pending',
        }).returning({ id: recommendations.recommendationId, decision: recommendations.learnerDecision });
        if (saved.decision !== 'pending') throw new Error('New recommendation must be pending');
        return { recommendation_id: String(saved.id), learner_decision: saved.decision };
      },
    };
  },
};
