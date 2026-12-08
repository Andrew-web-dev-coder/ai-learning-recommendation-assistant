
export type AssessmentStatus =
  | 'correct'
  | 'incorrect'
  | 'uncertain';

export interface AssessmentResult {
  status: AssessmentStatus;
  reason: string;
  method: 'deterministic';
}

function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLocaleLowerCase('en')
    .replace(/[.,!?;:()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function result(
  status: AssessmentStatus,
  reason: string
): AssessmentResult {
  return {
    status,
    reason,
    method: 'deterministic',
  };
}

function matchesAny(
  answer: string,
  variants: string[]
): boolean {
  return variants.some(
    (variant) => normalize(variant) === answer
  );
}

const lithuanianCorrections = [
  /^(?:use|write|say) (?:į )?mokyklą(?: instead of mokykla)?$/u,
  /^(?:change|replace|correct) mokykla (?:to|with) mokyklą$/u,
  /^mokykla (?:should|must) be (?:changed to |replaced with )?mokyklą$/u,
  /^mokykla (?:needs to be|should be written as) mokyklą$/u,
  /^(?:the correct form is |it should be )?(?:į )?mokyklą$/u,
  /^aš einu į mokyklą$/u,
  /^(?:mokykla|aš einu į mokykla) (?:is (?:wrong|incorrect|not (?:correct|grammatical))|isn't (?:correct|grammatical))$/u,
];

const lithuanianMisconceptions = [
  /^(?:use|write|keep) (?:į )?mokykla(?: instead of mokyklą)?$/u,
  /^(?:mokykla|aš einu į mokykla|the (?:original )?sentence) (?:is (?:already )?(?:correct|grammatical|fine)|is (?:not wrong|not incorrect)|isn't (?:wrong|incorrect))$/u,
  /^(?:the correct form is |it should be )(?:į )?mokykla$/u,
  /^there (?:is no|isn't a) (?:grammatical )?(?:error|mistake)$/u,
  /^mokykla (?:should|must) not be (?:changed to |replaced with )?mokyklą$/u,
  /^mokyklą (?:is (?:wrong|incorrect|not correct)|isn't correct)$/u,
];

const caseNames = 'accusative|nominative|genitive|dative|instrumental|locative|vocative';
const caseRequirement = new RegExp(
  `^(?:(?:the )?preposition )?į (requires|takes|governs|needs|does not require|doesn't require|does not take|doesn't take) (?:the )?(${caseNames})(?: case)?(?: (?:for|to indicate) direction)?$`,
  'u',
);
const nounRequirement = new RegExp(
  `^(?:the (?:noun|word)|mokykla) (should|must|should not|shouldn't|must not|mustn't) be in (?:the )?(${caseNames})(?: case)?(?: after į)?$`,
  'u',
);
const caseAfterPreposition = new RegExp(
  `^(?:after į (?:use |we (?:use|need) )?)(?:the )?(${caseNames})(?: case)?$`,
  'u',
);

function assessLithuanianAnswer(submittedAnswer: string): AssessmentStatus {
  // Questions and unrecognized clauses require clarification. Classify whole
  // claims so a quoted keyword or a negated correction cannot imply correctness.
  if (submittedAnswer.includes('?')) return 'uncertain';

  const clauses = submittedAnswer
    .normalize('NFC')
    .toLowerCase()
    .split(/[.!;\r\n]+|\b(?:because|but|and)\b/u)
    .map(clause => normalize(clause.replace(/["“”„‘’«»`]/gu, mark => mark === '’' ? "'" : ''))
      .replace(/(^| )'|'( |$)/gu, '$1$2'))
    .filter(Boolean);

  const judgments = new Set<'correct' | 'incorrect'>();
  const requiredCases = new Set<string>();
  const rejectedCases = new Set<string>();
  for (const clause of clauses) {
    // Naming the form's actual case is a supporting fact, not a diagnosis.
    if (/^mokykla is (?:in (?:the )?)?nominative(?: case)?$/u.test(clause)) continue;

    const requirement = caseRequirement.exec(clause) ?? nounRequirement.exec(clause);
    const instruction = caseAfterPreposition.exec(clause);
    if (requirement) {
      const [, verb, grammarCase] = requirement;
      const negated = /not|n't/u.test(verb);
      (negated ? rejectedCases : requiredCases).add(grammarCase);
      // Rejecting a different case does not establish which case is required.
      if (negated && grammarCase !== 'accusative') continue;
      judgments.add(grammarCase === 'accusative' && !negated ? 'correct' : 'incorrect');
    } else if (instruction) {
      requiredCases.add(instruction[1]);
      judgments.add(instruction[1] === 'accusative' ? 'correct' : 'incorrect');
    } else if (lithuanianCorrections.some(pattern => pattern.test(clause))) {
      judgments.add('correct');
    } else if (lithuanianMisconceptions.some(pattern => pattern.test(clause))) {
      judgments.add('incorrect');
    } else {
      return 'uncertain';
    }
  }

  if (judgments.size !== 1 || [...requiredCases].some(grammarCase => rejectedCases.has(grammarCase))) {
    return 'uncertain';
  }
  return judgments.has('correct') ? 'correct' : 'incorrect';
}

function assessPython(answer: string): AssessmentResult | undefined {
  const correctAnswers = [
    'i need to convert the string into an integer',
    'the string must be converted to an integer',
    'a string cannot be directly compared with an integer using >= in python 3',
    'python cannot compare a string and an integer directly',
    'the error happens because a string is compared with an integer',
  ];

  const incorrectAnswers = [
    'python compares strings and integers automatically',
    'python automatically compares strings and integers',
    'python automatically converts strings to integers',
    'there is no error',
  ];

  if (matchesAny(answer, correctAnswers)) {
    return result(
      'correct',
      'Matches an approved correct-answer variant'
    );
  }

  if (matchesAny(answer, incorrectAnswers)) {
    return result(
      'incorrect',
      'Matches an approved Python misconception'
    );
  }
}

function assessLithuanian(_answer: string, submittedAnswer: string): AssessmentResult | undefined {
  const status = assessLithuanianAnswer(submittedAnswer);
  if (status === 'correct') {
    return result(status, 'Matches an approved Lithuanian grammar answer');
  }
  if (status === 'incorrect') {
    return result(status, 'Matches an approved Lithuanian grammar misconception');
  }
}

const classifiers = new Map<string, (answer: string, submittedAnswer: string) => AssessmentResult | undefined>([
  ['python-type-mismatch', assessPython],
  ['lithuanian-accusative-case', assessLithuanian],
]);

export function assessAnswer(exerciseCode: string | null, submittedAnswer: string): AssessmentResult {
  const answer = normalize(submittedAnswer);
  if (!answer) return result('uncertain', 'Empty answer');

  const classifier = exerciseCode === null ? undefined : classifiers.get(exerciseCode);
  return classifier?.(answer, submittedAnswer)
    ?? result('uncertain', 'Answer does not match an approved assessment pattern');
}
