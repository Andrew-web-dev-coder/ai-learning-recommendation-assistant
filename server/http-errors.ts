import type { ErrorRequestHandler, Response } from 'express';

const responses = {
  conversation_conflict: [409, 'Conversation busy or reset'],
  unsafe_message: [422, 'Rephrase your learning question without personal data or unsafe instructions'],
  invalid_message: [400, 'Invalid assistant message'],
  assistant_disabled: [503, 'Assistant disabled'],
  assistant_unconfigured: [503, 'Assistant not configured'],
  assistant_busy: [503, 'Assistant temporarily busy'],
  assistant_auth_failed: [502, 'Assistant provider authorization failed'],
  assistant_failed: [502, 'Assistant provider failed'],
  assistant_invalid_response: [502, 'Invalid assistant response'],
  assistant_incomplete: [502, 'Incomplete assistant response'],
  assistant_timeout: [504, 'Assistant timed out'],
  malformed_request: [400, 'Malformed request'],
  invalid_course: [400, 'Invalid course ID'],
  invalid_attempt: [400, 'Invalid learner_id, exercise_id or submitted_answer'],
  invalid_recommendation: [400, 'Invalid recommendation ID'],
  invalid_decision: [400, 'Decision must be accepted or rejected'],
  sign_in_failed: [401, 'Sign-in failed'],
  oidc_callback_rejected: [401, 'Sign-in failed'],
  sign_in_required: [401, 'Sign-in required'],
  invalid_origin: [403, 'Invalid request origin'],
  monitoring_forbidden: [403, 'Monitoring access denied'],
  learner_mismatch: [403, 'Learner does not match signed-in assessor'],
  route_not_found: [404, 'Route not found'],
  course_missing: [404, 'Course not found'],
  learner_missing: [404, 'Learner not found'],
  exercise_missing: [404, 'Active exercise not found'],
  recommendation_missing: [404, 'Recommendation not found'],
  decision_conflict: [409, 'Recommendation has already been decided'],
  body_too_large: [413, 'Request body too large'],
  unsupported_encoding: [415, 'Unsupported request encoding'],
  uncertain: [422, 'The submitted answer cannot be classified with sufficient confidence'],
  assessment_rule_missing: [422, 'No assessment rule for this exercise'],
  error_category_missing: [422, 'No error category configured for this rule'],
  recommendation_rule_missing: [422, 'No active recommendation rule found'],
  rate_limited: [429, 'Too many requests'],
  request_failed: [500, 'Request failed'],
  database_connection_error: [500, 'Database connection failed'],
  failed_to_fetch_courses: [500, 'Failed to fetch courses'],
  failed_to_fetch_topics: [500, 'Failed to fetch topics'],
  failed_to_fetch_exercises: [500, 'Failed to fetch exercises'],
  failed_to_process_attempt: [500, 'Failed to process attempt'],
  transaction_rollback_failed: [500, 'Failed to process attempt'],
  failed_to_save_learner_decision: [500, 'Failed to save learner decision'],
  health_unavailable: [503, 'Service unavailable'],
} as const;

type HttpErrorCode = keyof typeof responses;

const failures = new WeakMap<Response, HttpErrorCode>();

export function requestFailure(res: Response) {
  return failures.get(res);
}

const frameworkFailures = new Map<number, HttpErrorCode>([
  [400, 'malformed_request'],
  [404, 'route_not_found'],
  [413, 'body_too_large'],
  [415, 'unsupported_encoding'],
]);

export function sendHttpError(res: Response, code: HttpErrorCode) {
  const [status, message] = responses[code];
  failures.set(res, code);
  res.status(status).json(code === 'uncertain'
    ? { status: 'uncertain', assessment_status: 'uncertain', message, recommendation: null }
    : { status: 'error', message });
}

export const handleHttpError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  // Express recognizes error handlers by their four-argument signature.
  void next;
  if (res.headersSent) {
    failures.set(res, 'request_failed');
    res.destroy();
    return;
  }
  const status = (error as { status?: number } | null)?.status;
  sendHttpError(res, frameworkFailures.get(status ?? 500) ?? 'request_failed');
};
