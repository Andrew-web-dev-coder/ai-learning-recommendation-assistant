
import { describe, expect, it } from 'vitest';
import { assessAnswer } from './assessment';

describe('Python assessment', () => {
  it('accepts an approved correct explanation', () => {
    const result = assessAnswer(
      'python-type-mismatch',
      'I need to convert the string into an integer.'
    );

    expect(result.status).toBe('correct');
  });

  it('detects an approved misconception', () => {
    const result = assessAnswer(
      'python-type-mismatch',
      'Python compares strings and integers automatically.'
    );

    expect(result.status).toBe('incorrect');
  });

  it('does not guess when the answer is unclear', () => {
    const result = assessAnswer(
      'python-type-mismatch',
      'Python has a problem with this variable.'
    );

    expect(result.status).toBe('uncertain');
  });
});

describe('Lithuanian assessment', () => {
  it('accepts the corrected sentence', () => {
    const result = assessAnswer(
      'lithuanian-accusative-case',
      'Aš einu į mokyklą.'
    );

    expect(result.status).toBe('correct');
  });

  it('detects an incorrect case explanation', () => {
    const result = assessAnswer(
      'lithuanian-accusative-case',
      'Į requires the nominative case.'
    );

    expect(result.status).toBe('incorrect');
  });

  it('does not classify unknown answers as errors', () => {
    const result = assessAnswer(
      'lithuanian-accusative-case',
      'Something is wrong with the sentence.'
    );

    expect(result.status).toBe('uncertain');
  });
});

describe('Lithuanian learner formulations', () => {
  it.each([
    ['The sentence is correct because mokykla is in the nominative case.', 'incorrect'],
    ['The preposition į requires the nominative case.', 'incorrect'],
    ['The preposition į requires the accusative case. Mokykla should be mokyklą.', 'correct'],
    ['Aš einu į mokykla is correct.', 'incorrect'],
    ['Replace „mokykla“ with „mokyklą“ because į takes the accusative.', 'correct'],
    ['After Į, use the ACCUSATIVE!', 'correct'],
    ['The noun must be in the accusative case after į.', 'correct'],
    ['AŠ EINU Į MOKYKLĄ.'.normalize('NFD'), 'correct'],
    ['AŠ EINU Į MOKYKLA is correct.'.normalize('NFD'), 'incorrect'],
    ['The original sentence is already grammatical.', 'incorrect'],
    ['After į, use the genitive.', 'incorrect'],
    ['Keep mokykla instead of mokyklą.', 'incorrect'],
    ['Mokykla should not be changed to mokyklą.', 'incorrect'],
    ['Į doesn’t require the accusative case.', 'incorrect'],
    ['Į does not take the nominative. It should be mokyklą.', 'correct'],
    ['Į takes the nominative but į does not take the nominative.', 'uncertain'],
    ['Į takes the accusative but į takes the nominative.', 'uncertain'],
    ['Mokykla is correct. The correct form is mokyklą.', 'uncertain'],
    ['Maybe į requires the accusative.', 'uncertain'],
    ['Į requires the accusative?', 'uncertain'],
    ['The accusative and the nominative are both possible.', 'uncertain'],
    ['Mokykla is in the nominative case.', 'uncertain'],
    ['Mokykla', 'uncertain'],
    ['Something seems off. Use mokyklą.', 'uncertain'],
    ['As einu i mokykla.', 'uncertain'],
  ])('assesses %s as %s', (answer, status) => {
    expect(assessAnswer('lithuanian-accusative-case', answer)).toMatchObject({ status, method: 'deterministic' });
  });

  it.each(['', '  \t\n '])('handles blank input %j without a verdict', answer => {
    expect(assessAnswer('lithuanian-accusative-case', answer)).toEqual({
      status: 'uncertain',
      method: 'deterministic',
      reason: 'Empty answer',
    });
  });
});

it.each([null, 'unregistered-exercise', 'toString'])('returns uncertainty for exercise code %j', code => {
  expect(assessAnswer(code, 'I need to convert the string into an integer.')).toMatchObject({
    status: 'uncertain', method: 'deterministic',
  });
});
