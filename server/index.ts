// Load file settings before any imported service snapshots process.env.
import 'dotenv/config';
import { monitor } from './usage.ts';
import { resetConversation } from './conversations.ts';
import { readContext } from './assistant-context.ts';

import { createAssistant } from './assistant-service.ts';
import { openAI } from './openai.ts';
import express from 'express';
import { configureAccess } from './access.ts';
import { handleHttpError, sendHttpError } from './http-errors.ts';
import { observeRequest, routes } from './request-events.ts';
import { createCatalogService } from './catalog-service.ts';
import { postgresCatalogRepository } from './catalog-postgres.ts';
import { postgresDecisionRepository } from './decision-postgres.ts';
import { pool } from './db.ts';
import { submitDiagnosticAttempt } from './attempt-service.ts';
import { postgresAttemptPersistence } from './attempt-postgres.ts';
import { saveDecision } from './recommendations.ts';
import { configureHosting, mountFrontend } from './hosting.ts';

const app = express();
const assistant = createAssistant(openAI(process.env), readContext, process.env.AI_MAX_CONCURRENT);
const catalog = createCatalogService(postgresCatalogRepository);
const PORT = Number(process.env.PORT ?? 3001);

// ==========================================
// Middleware
// ==========================================

app.disable('x-powered-by');
app.use(observeRequest);
const host = configureHosting(app);
await configureAccess(app);
app.use(express.json({ limit: '64kb', inflate: false }));

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

app.get(routes.usage, async (_req, res) => {
  if (!await res.locals.stillAuthorized()) return sendHttpError(res, 'sign_in_required');
  res.json(monitor.snapshot());
});

app.patch(routes.assistant, async (req, res) => {
  const id = req.get('X-Conversation');
  if (!id || !uuid.test(id) || req.get('Transfer-Encoding') || Number(req.get('Content-Length') ?? 0) > 0) {
    return sendHttpError(res, 'invalid_message');
  }
  if (!await res.locals.stillAuthorized()) return sendHttpError(res, 'sign_in_required');
  if (!resetConversation(req.session.assessor!.marker, res.locals.learnerId, id)) {
    return sendHttpError(res, 'invalid_message');
  }
  res.sendStatus(204);
});

app.post(routes.assistant, async (req, res) => {
  const id = req.get('X-Conversation');
  const { marker, expires } = req.session.assessor!;
  if (id !== undefined && !uuid.test(id)) return sendHttpError(res, 'invalid_message');
  if (res.destroyed) return;
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  const result = await assistant(req.body, res.locals.learnerId, id ? { id, owner: marker, expires } : undefined,
    { signal: controller.signal, authorized: res.locals.stillAuthorized }, res.locals.trace);
  if (res.destroyed) return;
  if (result.kind === 'ok') res.json(result.response);
  else {
    if (result.kind === 'assistant_busy') res.set('Retry-After', String(result.retryAfter ?? 2));
    sendHttpError(res, result.kind);
  }
});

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

// ==========================================
// GET /api/health
// Check backend and database connection
// ==========================================

app.get(routes.health, async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    sendHttpError(res, 'health_unavailable');
  }
});

// ==========================================
// GET /api/courses
// Get all available courses
// ==========================================

app.get(routes.courses, async (_req, res) => {
  try {
    const courses = await catalog.listCourses();

    res.json({
      status: 'ok',
      courses,
    });
  } catch {
    sendHttpError(res, 'failed_to_fetch_courses');
  }
});

// ==========================================
// GET /api/courses/:courseId/topics
// Get topics belonging to a course
// ==========================================

app.get(routes.topics, async (req, res) => {
  try {
    const { courseId } = req.params;

    if (!isValidId(courseId)) {
      sendHttpError(res, 'invalid_course');
      return;
    }

    const topics = await catalog.listTopics(courseId);
    if (topics === null) {
      sendHttpError(res, 'course_missing');
      return;
    }

    res.json({
      status: 'ok',
      course_id: courseId,
      topics,
    });
  } catch {
    sendHttpError(res, 'failed_to_fetch_topics');
  }
});

// ==========================================
// GET /api/courses/:courseId/exercises
// Get active exercises belonging to a course
// ==========================================

app.get(routes.exercises, async (req, res) => {
  try {
    const { courseId } = req.params;

    if (!isValidId(courseId)) {
      sendHttpError(res, 'invalid_course');
      return;
    }

    const exercises = await catalog.listExercises(courseId);
    if (exercises === null) {
      sendHttpError(res, 'course_missing');
      return;
    }

    res.json({
      status: 'ok',
      course_id: courseId,
      exercises,
    });
  } catch {
    sendHttpError(res, 'failed_to_fetch_exercises');
  }
});

// ==========================================
// POST /api/attempts
// Assess learner answer and recommend topic
// ==========================================

app.post(routes.attempts, async (req, res) => {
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
    sendHttpError(res, 'invalid_attempt');
    return;
  }

  const learner_id: string = res.locals.learnerId;
  if (claimedLearner !== undefined && String(claimedLearner) !== learner_id) {
    sendHttpError(res, 'learner_mismatch');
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
    case 'learner_missing':
    case 'exercise_missing':
    case 'assessment_rule_missing':
    case 'error_category_missing':
    case 'recommendation_rule_missing':
      sendHttpError(res, outcome.kind);
      return;
    case 'connection_failed':
      sendHttpError(res, 'database_connection_error');
      return;
    case 'processing_failed':
      sendHttpError(res, outcome.rollbackFailed ? 'transaction_rollback_failed' : 'failed_to_process_attempt');
      return;
  }
});

// ==========================================
// PATCH /api/recommendations/:recommendationId/decision
// Save an assessor decision
// ==========================================


app.patch(routes.decision, async (req, res) => {
  const { recommendationId } = req.params
  const { decision } = req.body ?? {}

  // Validate PostgreSQL BIGINT identifier
  if (!isValidId(recommendationId)) {
    sendHttpError(res, 'invalid_recommendation');
    return
  }

  // Only two decisions are allowed
  if (decision !== 'accepted' && decision !== 'rejected') {
    sendHttpError(res, 'invalid_decision');
    return
  }

  try {
    const result = await saveDecision(postgresDecisionRepository, res.locals.learnerId, recommendationId, decision);
    if (result.status === 'missing') {
      sendHttpError(res, 'recommendation_missing');
      return;
    }
    if (result.status === 'decided') {
      sendHttpError(res, 'decision_conflict');
      return
    }

    res.json({
      status: 'ok',
      message: 'Learner decision saved successfully',
      recommendation: result.recommendation,
    })
  } catch {
    sendHttpError(res, 'failed_to_save_learner_decision');
  }
})

mountFrontend(app);
app.use(handleHttpError);
app.listen(PORT, host, (error?: NodeJS.ErrnoException) => {
  if (error) {
    console.error(JSON.stringify({ event: 'backend_bind_failed', code: error.code, host, port: PORT }));
    process.exitCode = 1;
    return;
  }
  console.log(`Backend running at http://localhost:${PORT}`);
});
