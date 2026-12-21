import { pool } from './db.ts';
import type { ContextReader } from './assistant-service.ts';

export const readContext: ContextReader = async (learnerId, topicId) => {
  // Start at the catalog so an empty history remains distinct from an unknown topic.
  const { rows } = await pool.query(`
    SELECT c.course_code AS course, t.title AS topic,
      recent.correct, recent.exercise, recent.review
    FROM topics t JOIN courses c USING (course_id)
    LEFT JOIN LATERAL (
      SELECT a.is_correct AS correct, left(e.prompt, 300) AS exercise,
        (SELECT json_build_object('topic_id', target.topic_id::text, 'title', target.title)
          FROM recommendations r
          JOIN recommendation_rules rr USING (recommendation_rule_id)
          JOIN topics target ON target.topic_id = rr.recommended_topic_id
          WHERE r.attempt_id = a.attempt_id AND target.course_id = t.course_id
          ORDER BY rr.priority, rr.recommendation_rule_id LIMIT 1) AS review,
        a.submitted_at, a.attempt_id
      FROM attempts a JOIN exercises e USING (exercise_id)
      WHERE a.learner_id = $1 AND e.topic_id = t.topic_id
      ORDER BY a.submitted_at DESC, a.attempt_id DESC LIMIT 5
    ) recent ON true
    WHERE t.topic_id = $2 AND c.is_active AND c.course_code IN ('PYTHON','LITHUANIAN')
    ORDER BY recent.submitted_at DESC, recent.attempt_id DESC`, [learnerId, topicId]);
  if (!rows.length) return null;
  const { course, topic } = rows[0];
  return { course, topic, attempts: rows.flatMap(({ correct, exercise, review }) =>
    correct === null ? [] : [{ correct, exercise, review }]) };
};
