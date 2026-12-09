import { describe, expect, it, vi } from 'vitest';
import { submitDiagnosticAttempt } from './attempt-service.ts';
import type { AttemptTransaction } from './attempt-service.ts';

const python = {
  learnerId: '9007199254740993',
  exerciseId: 72,
  submittedAnswer: 'Python compares strings and integers automatically.',
};
const pythonCode = 'python-type-mismatch';
const lithuanianCode = 'lithuanian-accusative-case';
const assessmentRule = {
  answer_rule_id: '13', expected_answer: 'Approved explanation', error_category_id: '7',
};
const preferredRule = {
  recommendation_rule_id: '31', topic_id: '22', recommended_topic: 'Approved topic',
};
const attemptId = '9007199254740995';
const saved = { recommendation_id: '9007199254740997', learner_decision: 'pending' } as const;

function fixture() {
  const tx = {
    begin: vi.fn(async () => {}),
    commit: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
    release: vi.fn<(discard: boolean) => void>(),
    learnerExists: vi.fn<AttemptTransaction['learnerExists']>().mockResolvedValue(true),
    findActiveExercise: vi.fn<AttemptTransaction['findActiveExercise']>().mockResolvedValue({ code: pythonCode }),
    findLatestAssessmentRule: vi.fn<AttemptTransaction['findLatestAssessmentRule']>().mockResolvedValue(assessmentRule),
    insertAttempt: vi.fn<AttemptTransaction['insertAttempt']>().mockResolvedValue(attemptId),
    findPreferredRecommendation: vi.fn<AttemptTransaction['findPreferredRecommendation']>().mockResolvedValue(preferredRule),
    insertRecommendation: vi.fn<AttemptTransaction['insertRecommendation']>().mockResolvedValue(saved),
  };
  return { tx, persistence: { connect: vi.fn(async () => tx) } };
}

describe('submitDiagnosticAttempt', () => {
  it.each([
    [72, pythonCode, 'I need to convert the string into an integer.'],
    [71, lithuanianCode, 'Aš einu į mokyklą.'],
  ])('commits only a correct attempt for exercise %i', async (exerciseId, code, submittedAnswer) => {
    const { tx, persistence } = fixture();
    tx.findActiveExercise.mockResolvedValue({ code });
    const input = { ...python, exerciseId, submittedAnswer };
    expect(await submitDiagnosticAttempt(persistence, input)).toEqual({ kind: 'correct', attemptId });
    expect(tx.learnerExists).toHaveBeenCalledWith(input.learnerId);
    expect(tx.findActiveExercise).toHaveBeenCalledWith(exerciseId);
    expect(tx.findLatestAssessmentRule).toHaveBeenCalledWith(exerciseId);
    expect(tx.insertAttempt).toHaveBeenCalledWith(input, '13', true, null);
    expect(tx.begin).toHaveBeenCalledBefore(tx.insertAttempt);
    expect(tx.findPreferredRecommendation).not.toHaveBeenCalled();
    expect(tx.insertRecommendation).not.toHaveBeenCalled();
    expect(tx.insertAttempt).toHaveBeenCalledBefore(tx.commit);
    expect(tx.commit).toHaveBeenCalledBefore(tx.release);
    expect(tx.rollback).not.toHaveBeenCalled();
    expect(tx.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    [72, pythonCode, python.submittedAnswer, 'Type Conversion'],
    [71, lithuanianCode, 'Į requires the nominative case.', 'Accusative Case'],
  ])('uses the selected rule and commits an incorrect attempt for exercise %i', async (exerciseId, code, submittedAnswer, topic) => {
    const { tx, persistence } = fixture();
    tx.findActiveExercise.mockResolvedValue({ code });
    tx.findPreferredRecommendation.mockResolvedValue({ ...preferredRule, recommended_topic: topic });
    const input = { ...python, exerciseId, submittedAnswer };
    expect(await submitDiagnosticAttempt(persistence, input)).toEqual({
      kind: 'incorrect', attemptId, errorCategoryId: '7',
      recommendation: {
        ...saved, recommendation_rule_id: '31', topic_id: '22', topic_title: topic,
        explanation: assessmentRule.expected_answer,
      },
    });
    expect(tx.insertAttempt).toHaveBeenCalledWith(input, '13', false, '7');
    expect(tx.findPreferredRecommendation).toHaveBeenCalledWith('7');
    expect(tx.insertRecommendation).toHaveBeenCalledWith(attemptId, '31', assessmentRule.expected_answer);
    expect(tx.insertAttempt).toHaveBeenCalledBefore(tx.insertRecommendation);
    expect(tx.insertRecommendation).toHaveBeenCalledBefore(tx.commit);
    expect(tx.rollback).not.toHaveBeenCalled();
    expect(tx.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    [72, pythonCode, 'Python has a problem with this variable.'],
    [71, lithuanianCode, 'Į takes the accusative but į takes the nominative.'],
  ])('rolls back without a write when exercise %i is uncertain', async (exerciseId, code, submittedAnswer) => {
    const { tx, persistence } = fixture();
    tx.findActiveExercise.mockResolvedValue({ code });
    expect(await submitDiagnosticAttempt(persistence, { ...python, exerciseId, submittedAnswer }))
      .toEqual({ kind: 'uncertain' });
    expect(tx.insertAttempt).not.toHaveBeenCalled();
    expect(tx.insertRecommendation).not.toHaveBeenCalled();
    expect(tx.commit).not.toHaveBeenCalled();
    expect(tx.rollback).toHaveBeenCalledOnce();
    expect(tx.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    ['learner_missing', (tx: ReturnType<typeof fixture>['tx']) => tx.learnerExists.mockResolvedValue(false)],
    ['exercise_missing', (tx: ReturnType<typeof fixture>['tx']) => tx.findActiveExercise.mockResolvedValue(undefined)],
    ['assessment_rule_missing', (tx: ReturnType<typeof fixture>['tx']) => tx.findLatestAssessmentRule.mockResolvedValue(undefined)],
  ] as const)('rolls back a %s outcome without writes', async (kind, arrange) => {
    const { tx, persistence } = fixture();
    arrange(tx);
    expect(await submitDiagnosticAttempt(persistence, python)).toEqual({ kind });
    expect(tx.insertAttempt).not.toHaveBeenCalled();
    expect(tx.rollback).toHaveBeenCalledOnce();
    expect(tx.commit).not.toHaveBeenCalled();
    expect(tx.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('rolls back an incorrect answer without an approved error category', async () => {
    const { tx, persistence } = fixture();
    tx.findLatestAssessmentRule.mockResolvedValue({ ...assessmentRule, error_category_id: null });
    expect(await submitDiagnosticAttempt(persistence, python)).toEqual({ kind: 'error_category_missing' });
    expect(tx.insertAttempt).not.toHaveBeenCalled();
    expect(tx.rollback).toHaveBeenCalledOnce();
    expect(tx.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('rolls back the staged attempt when there is no active recommendation', async () => {
    const { tx, persistence } = fixture();
    tx.findPreferredRecommendation.mockResolvedValue(undefined);
    expect(await submitDiagnosticAttempt(persistence, python)).toEqual({ kind: 'recommendation_rule_missing' });
    expect(tx.insertAttempt).toHaveBeenCalledBefore(tx.rollback);
    expect(tx.insertRecommendation).not.toHaveBeenCalled();
    expect(tx.commit).not.toHaveBeenCalled();
    expect(tx.release).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('distinguishes a connection failure before the transaction starts', async () => {
    const { tx, persistence } = fixture();
    persistence.connect.mockRejectedValue(new Error('unavailable'));
    expect(await submitDiagnosticAttempt(persistence, python)).toEqual({ kind: 'connection_failed' });
    expect(tx.begin).not.toHaveBeenCalled();
    expect(tx.release).not.toHaveBeenCalled();
  });

  it.each(['begin', 'insertAttempt', 'insertRecommendation', 'commit'] as const)(
    'rolls back and releases the connection when %s fails', async method => {
      const { tx, persistence } = fixture();
      tx[method].mockRejectedValue(new Error('database failure'));
      expect(await submitDiagnosticAttempt(persistence, python))
        .toEqual({ kind: 'processing_failed', rollbackFailed: false });
      expect(tx[method]).toHaveBeenCalledBefore(tx.rollback);
      expect(tx.rollback).toHaveBeenCalledBefore(tx.release);
      expect(tx.release).toHaveBeenCalledExactlyOnceWith(false);
    },
  );

  it('discards the connection if roll back also fails', async () => {
    const { tx, persistence } = fixture();
    tx.insertRecommendation.mockRejectedValue(new Error('write failed'));
    tx.rollback.mockRejectedValue(new Error('connection lost'));
    expect(await submitDiagnosticAttempt(persistence, python))
      .toEqual({ kind: 'processing_failed', rollbackFailed: true });
    expect(tx.rollback).toHaveBeenCalledBefore(tx.release);
    expect(tx.release).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('retries a failed rollback on a domain rejection before releasing', async () => {
    const { tx, persistence } = fixture();
    tx.findPreferredRecommendation.mockResolvedValue(undefined);
    tx.rollback.mockRejectedValueOnce(new Error('first rollback failed'));
    expect(await submitDiagnosticAttempt(persistence, python))
      .toEqual({ kind: 'processing_failed', rollbackFailed: false });
    expect(tx.rollback).toHaveBeenCalledTimes(2);
    expect(tx.commit).not.toHaveBeenCalled();
    expect(tx.release).toHaveBeenCalledExactlyOnceWith(false);
  });
});
