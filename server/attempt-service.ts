import { assessAnswer } from './assessment.ts';

export interface DiagnosticAttempt {
  learnerId: string;
  exerciseId: number;
  submittedAnswer: string;
}

export interface AssessmentRule {
  answer_rule_id: string;
  expected_answer: string;
  error_category_id: string | null;
}

export interface RecommendationRule {
  recommendation_rule_id: string;
  topic_id: string;
  recommended_topic: string;
}

export interface AttemptTransaction {
  begin(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  release(discard: boolean): void;
  learnerExists(learnerId: string): Promise<boolean>;
  findActiveExercise(exerciseId: number): Promise<{ code: string | null } | undefined>;
  findLatestAssessmentRule(exerciseId: number): Promise<AssessmentRule | undefined>;
  insertAttempt(
    input: DiagnosticAttempt, ruleId: string, isCorrect: boolean, errorCategoryId: string | null,
  ): Promise<string>;
  findPreferredRecommendation(errorCategoryId: string): Promise<RecommendationRule | undefined>;
  insertRecommendation(attemptId: string, ruleId: string, explanation: string): Promise<{
    recommendation_id: string;
    learner_decision: 'pending';
  }>;
}

export interface AttemptPersistence {
  connect(): Promise<AttemptTransaction>;
}

type RejectionReason = 'learner_missing' | 'exercise_missing' | 'assessment_rule_missing'
  | 'uncertain' | 'error_category_missing' | 'recommendation_rule_missing';

type AssessmentOutcome =
  | { kind: RejectionReason }
  | { kind: 'correct'; attemptId: string }
  | {
    kind: 'incorrect';
    attemptId: string;
    errorCategoryId: string;
    recommendation: {
      recommendation_id: string;
      recommendation_rule_id: string;
      topic_id: string;
      topic_title: string;
      explanation: string;
      learner_decision: 'pending';
    };
  };

export type AttemptOutcome = AssessmentOutcome
  | { kind: 'connection_failed' }
  | { kind: 'processing_failed'; rollbackFailed: boolean };

async function assessAttempt(tx: AttemptTransaction, input: DiagnosticAttempt): Promise<AssessmentOutcome> {
  if (!await tx.learnerExists(input.learnerId)) return { kind: 'learner_missing' };
  const exercise = await tx.findActiveExercise(input.exerciseId);
  if (!exercise) return { kind: 'exercise_missing' };

  const rule = await tx.findLatestAssessmentRule(input.exerciseId);
  if (!rule) return { kind: 'assessment_rule_missing' };

  const assessment = assessAnswer(exercise.code, input.submittedAnswer);
  if (assessment.status === 'uncertain') return { kind: 'uncertain' };
  if (assessment.status === 'correct') {
    const attemptId = await tx.insertAttempt(input, rule.answer_rule_id, true, null);
    return { kind: 'correct', attemptId };
  }

  const errorCategoryId = rule.error_category_id;
  if (errorCategoryId == null) return { kind: 'error_category_missing' };

  const attemptId = await tx.insertAttempt(input, rule.answer_rule_id, false, errorCategoryId);
  const preferred = await tx.findPreferredRecommendation(errorCategoryId);
  if (!preferred) return { kind: 'recommendation_rule_missing' };

  const saved = await tx.insertRecommendation(attemptId, preferred.recommendation_rule_id, rule.expected_answer);
  return {
    kind: 'incorrect',
    attemptId,
    errorCategoryId,
    recommendation: {
      recommendation_id: saved.recommendation_id,
      recommendation_rule_id: preferred.recommendation_rule_id,
      topic_id: preferred.topic_id,
      topic_title: preferred.recommended_topic,
      explanation: rule.expected_answer,
      learner_decision: saved.learner_decision,
    },
  };
}

export async function submitDiagnosticAttempt(
  persistence: AttemptPersistence, input: DiagnosticAttempt,
): Promise<AttemptOutcome> {
  let tx: AttemptTransaction;
  try {
    tx = await persistence.connect();
  } catch {
    return { kind: 'connection_failed' };
  }

  let discard = false;
  try {
    await tx.begin();
    const outcome = await assessAttempt(tx, input);
    if (outcome.kind === 'correct' || outcome.kind === 'incorrect') {
      await tx.commit();
    } else {
      await tx.rollback();
    }
    return outcome;
  } catch {
    try {
      await tx.rollback();
    } catch {
      discard = true;
    }
    return { kind: 'processing_failed', rollbackFailed: discard };
  } finally {
    tx.release(discard);
  }
}
