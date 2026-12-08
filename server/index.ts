
import express from 'express';
import { configureAccess } from './access.ts';
import type { ErrorRequestHandler } from 'express';
import { pool } from './db.ts';
import { submitDiagnosticAttempt } from './attempt-service.ts';
import { postgresAttemptPersistence } from './attempt-postgres.ts';
import { saveDecision } from './recommendations.ts';
import { configureHosting, mountFrontend } from './hosting.ts';

const app = express();
const PORT = Number(process.env.PORT ?? 3001);

// ==========================================
// Middleware
// ==========================================

app.disable('x-powered-by');
const host = configureHosting(app);
await configureAccess(app);
app.use(express.json({ limit: '64kb', inflate: false }));

// ==========================================
// Helpers
// ==========================================

// Validate PostgreSQL BIGINT positive IDs
function isValidId(value: string): boolean {
  return (
    /^[1-9]\d*$/.test(value) &&
    BigInt(value) <= 9223372036854775807n
  );
}

// Check whether a course exists
async function courseExists(courseId: string): Promise<boolean> {
  const result = await pool.query(
    `SELECT 1
     FROM courses
     WHERE course_id = $1`,
    [courseId]
  );

  return result.rowCount !== null && result.rowCount > 0;
}

// ==========================================
// GET /api/health
// Check backend and database connection
// ==========================================

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    console.error(JSON.stringify({ event: 'health_unavailable' }));
    res.status(503).json({ status: 'error', message: 'Service unavailable' });
  }
});

// ==========================================
// GET /api/courses
// Get all available courses
// ==========================================

app.get('/api/courses', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT
         course_id,
         course_code,
         title
       FROM courses
       ORDER BY title`
    );

    res.json({
      status: 'ok',
      courses: result.rows,
    });
  } catch {
    console.error(JSON.stringify({ event: 'failed_to_fetch_courses' }));

    res.status(500).json({
      status: 'error',
      message: 'Failed to fetch courses',
    });
  }
});

// ==========================================
// GET /api/courses/:courseId/topics
// Get topics belonging to a course
// ==========================================

app.get('/api/courses/:courseId/topics', async (req, res) => {
  try {
    const { courseId } = req.params;

    if (!isValidId(courseId)) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid course ID',
      });
      return;
    }

    if (!(await courseExists(courseId))) {
      res.status(404).json({
        status: 'error',
        message: 'Course not found',
      });
      return;
    }

    const result = await pool.query(
      `SELECT
         topic_id,
         title,
         position
       FROM topics
       WHERE course_id = $1
       ORDER BY position, topic_id`,
      [courseId]
    );

    res.json({
      status: 'ok',
      course_id: courseId,
      topics: result.rows,
    });
  } catch {
    console.error(JSON.stringify({ event: 'failed_to_fetch_topics' }));

    res.status(500).json({
      status: 'error',
      message: 'Failed to fetch topics',
    });
  }
});

// ==========================================
// GET /api/courses/:courseId/exercises
// Get active exercises belonging to a course
// ==========================================

app.get('/api/courses/:courseId/exercises', async (req, res) => {
  try {
    const { courseId } = req.params;

    if (!isValidId(courseId)) {
      res.status(400).json({
        status: 'error',
        message: 'Invalid course ID',
      });
      return;
    }

    if (!(await courseExists(courseId))) {
      res.status(404).json({
        status: 'error',
        message: 'Course not found',
      });
      return;
    }

    const result = await pool.query(
      `SELECT
         e.exercise_id,
         e.topic_id,
         e.prompt,
         e.exercise_type,
         e.is_active
       FROM exercises e
       JOIN topics t
         ON t.topic_id = e.topic_id
       WHERE t.course_id = $1
         AND e.is_active = TRUE
       ORDER BY
         t.position,
         e.exercise_id`,
      [courseId]
    );

    res.json({
      status: 'ok',
      course_id: courseId,
      exercises: result.rows,
    });
  } catch {
    console.error(JSON.stringify({ event: 'failed_to_fetch_exercises' }));

    res.status(500).json({
      status: 'error',
      message: 'Failed to fetch exercises',
    });
  }
});

// ==========================================
// POST /api/attempts
// Assess learner answer and recommend topic
// ==========================================

app.post('/api/attempts', async (req, res) => {
  const { learner_id: claimedLearner, exercise_id, submitted_answer } = req.body ?? {};

  // Validate incoming request
  if (
    (claimedLearner !== undefined && (!Number.isSafeInteger(claimedLearner) || claimedLearner <= 0)) ||
    !Number.isSafeInteger(exercise_id) ||
    exercise_id <= 0 ||
    typeof submitted_answer !== 'string' ||
    submitted_answer.trim().length === 0 ||
    submitted_answer.length > 5000
  ) {
    res.status(400).json({
      status: 'error',
      message:
        'Invalid learner_id, exercise_id or submitted_answer',
    });
    return;
  }

  const learner_id: string = res.locals.learnerId;
  if (claimedLearner !== undefined && String(claimedLearner) !== learner_id) {
    res.status(403).json({ status: 'error', message: 'Learner does not match signed-in assessor' });
    return;
  }

  const outcome = await submitDiagnosticAttempt(postgresAttemptPersistence, {
    learnerId: learner_id, exerciseId: exercise_id, submittedAnswer: submitted_answer,
  });

  switch (outcome.kind) {
    case 'correct':
      res.status(201).json({
        status: 'ok',
        attempt_id: outcome.attemptId,
        assessment_status: 'correct',
        is_correct: true,
        error_category_id: null,
        recommendation: null,
        message: 'Answer assessed as correct',
      });
      return;
    case 'incorrect':
      res.status(201).json({
        status: 'ok',
        attempt_id: outcome.attemptId,
        assessment_status: 'incorrect',
        is_correct: false,
        error_category_id: outcome.errorCategoryId,
        recommendation: outcome.recommendation,
      });
      return;
    case 'uncertain':
      res.status(422).json({
        status: 'uncertain',
        assessment_status: 'uncertain',
        message: 'The submitted answer cannot be classified with sufficient confidence',
        recommendation: null,
      });
      return;
    case 'learner_missing':
      res.status(404).json({ status: 'error', message: 'Learner not found' });
      return;
    case 'exercise_missing':
      res.status(404).json({ status: 'error', message: 'Active exercise not found' });
      return;
    case 'assessment_rule_missing':
      res.status(422).json({ status: 'error', message: 'No assessment rule for this exercise' });
      return;
    case 'error_category_missing':
      res.status(422).json({ status: 'error', message: 'No error category configured for this rule' });
      return;
    case 'recommendation_rule_missing':
      res.status(422).json({ status: 'error', message: 'No active recommendation rule found' });
      return;
    case 'connection_failed':
      console.error(JSON.stringify({ event: 'database_connection_error' }));
      res.status(500).json({ status: 'error', message: 'Database connection failed' });
      return;
    case 'processing_failed':
      if (outcome.rollbackFailed) {
        console.error(JSON.stringify({ event: 'transaction_rollback_failed' }));
      }
      console.error(JSON.stringify({ event: 'failed_to_process_attempt' }));
      res.status(500).json({ status: 'error', message: 'Failed to process attempt' });
      return;
  }
});

// ==========================================
// Start backend server
// ==========================================


app.patch('/api/recommendations/:recommendationId/decision', async (req, res) => {
  const { recommendationId } = req.params
  const { decision } = req.body ?? {}

  // Validate PostgreSQL BIGINT identifier
  if (!isValidId(recommendationId)) {
    res.status(400).json({
      status: 'error',
      message: 'Invalid recommendation ID',
    })
    return
  }

  // Only two decisions are allowed
  if (decision !== 'accepted' && decision !== 'rejected') {
    res.status(400).json({
      status: 'error',
      message: 'Decision must be accepted or rejected',
    })
    return
  }

  try {
    const result = await saveDecision(res.locals.learnerId, recommendationId, decision);
    if (result.status === 'missing') {
      res.status(404).json({
        status: 'error',
        message: 'Recommendation not found',
      });
      return;
    }
    if (result.status === 'decided') {
      res.status(409).json({
        status: 'error',
        message: 'Recommendation has already been decided',
      })
      return
    }

    res.json({
      status: 'ok',
      message: 'Learner decision saved successfully',
      recommendation: result.recommendation,
    })
  } catch {
    console.error(JSON.stringify({ event: 'failed_to_save_learner_decision' }))

    res.status(500).json({
      status: 'error',
      message: 'Failed to save learner decision',
    })
  }
})

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const messages: Record<number, string> = {
    400: 'Malformed request', 404: 'Route not found', 413: 'Request body too large', 415: 'Unsupported request encoding',
  };
  const status = Object.hasOwn(messages, error.status) ? error.status : 500;
  if (status === 500) console.error(JSON.stringify({ event: 'request_failed' }));
  res.status(status).json({ status: 'error', message: messages[status] ?? 'Request failed' });
};
mountFrontend(app);
app.use(handleError);
app.listen(PORT, host, (error?: NodeJS.ErrnoException) => {
  if (error) {
    console.error(JSON.stringify({ event: 'backend_bind_failed', code: error.code, host, port: PORT }));
    process.exitCode = 1;
    return;
  }
  console.log(`Backend running at http://localhost:${PORT}`);
});
