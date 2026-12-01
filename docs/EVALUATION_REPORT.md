# Evaluation Report — Learning Path Assistant

## 1. Evaluation Objective

Evaluate whether the rule-based recommendation engine selects the expected next learning topic based on a student's learning goal and self-assessed knowledge.

## 2. Evaluation Method

The recommendation engine was evaluated using ten predefined JavaScript learning scenarios.

Each scenario specifies:

- A learning goal
- Knowledge levels for five topics
- An expected next topic

The actual recommendation is compared with the expected topic using automated Vitest assertions.

Three additional tests validate the learning catalog.

## 3. Evaluation Results

| ID | Scenario | Expected Topic | Result |
|---|---|---|---|
| 01 | DOM goal with weak functions | Functions | Pass |
| 02 | DOM goal with no prior knowledge | Variables and Data Types | Pass |
| 03 | DOM goal with missing objects | Objects | Pass |
| 04 | DOM goal with missing DOM | DOM Manipulation | Pass |
| 05 | Functions goal with weak variables | Variables and Data Types | Pass |
| 06 | Functions goal with completed prerequisites | Functions | Pass |
| 07 | Arrays goal with weak functions | Functions | Pass |
| 08 | Objects goal with missing arrays | Arrays | Pass |
| 09 | Variables goal with no knowledge | Variables and Data Types | Pass |
| 10 | Completed DOM learning path | DOM Manipulation | Pass |

## 4. Metrics

**Scenario agreement:** 10 / 10 = 100%

**Learning catalog tests:** 3 / 3 passed

**Total automated tests:** 13 / 13 passed

**ESLint:** Passed

**Production build:** Passed

These results were obtained from local automated checks on October 8, 2026.

## 5. Interpretation

The recommendation engine behaved as expected across all ten predefined scenarios.

The tests also confirmed that each evaluated recommendation belongs to the available topic catalog and contains a non-empty explanation.

The results establish consistency with the predefined rules, not independently measured educational effectiveness.

## 6. Limitations

- The evaluation uses predefined scenarios rather than real student data.
- Expected recommendations are based on the same learning sequence assumed by the algorithm.
- No comparison with a fixed-sequence baseline has been conducted.
- No user study has been performed.
- The system does not currently use an LLM.
- Knowledge levels are self-reported.
- The learning catalog contains only five topics.
- Accept/reject interaction has been checked manually, not through automated UI tests.

## 7. Reproduction

Install dependencies:

```bash
npm install
```

Run automated tests:

```bash
npm run test
```

Run linting:

```bash
npm run lint
```

Build the application:

```bash
npm run build
```

Start the application:

```bash
npm run dev
```

## 8. Conclusion

The prototype passed all thirteen automated checks and successfully reproduced the ten predefined recommendation scenarios.

The evaluation supports the technical correctness of the current rule-based implementation for the tested inputs.

Further work is needed to assess recommendation usefulness with real students and to introduce an actual AI-agent component.

## 9. December 1, 2026 diagnostic regression (BUG-01)

Stage 3 manual acceptance surfaced three Lithuanian misconceptions and one correct explanation that all displayed **Answer needs clarification**. A live API reproduction on main commit `333eede` returned HTTP 422 with `assessment_status: uncertain` for all four. Earlier Stage 3 verification reported 77 passing Vitest tests and passing contract and browser checks. The Lithuanian fixtures used pre-approved phrases and did not exercise these learner formulations.

Exercise 2 required exact equality against a short list after normalization. An added “the preposition” or an additional clause prevented equality. Unicode NFC already preserved Lithuanian letters. The API returned early on uncertainty, before saving an attempt or consulting the existing `WRONG_CASE` → `ACCUSATIVE` mapping.

The revised classifier recognizes supported corrections, case requirements and explicit misconceptions as whole claims. It considers the claims together, checks negation and disagreement, and preserves `mokykla` and `mokyklą` as distinct forms. The exercise retains its existing recommendation rule and decision endpoint. Python continues to use its existing matching rules.

| Learner answer | Result verified by the live HTTP contract |
| --- | --- |
| The sentence is correct because mokykla is in the nominative case. | Incorrect, Accusative Case recommended |
| The preposition į requires the nominative case. | Incorrect, Accusative Case recommended |
| The preposition į requires the accusative case. Mokykla should be mokyklą. | Correct, no recommendation |
| Aš einu į mokykla is correct. | Incorrect, Accusative Case recommended |

The new unit cases cover paraphrases, wrong cases, negation, contradictions, ambiguous answers, blank input, punctuation, casing and decomposed Unicode. Live tests verify the stored category and topic codes. The new browser journey accepts a recommendation after a natural-language misconception and submits a corrected explanation. Existing browser coverage exercises Lithuanian rejection and Python acceptance.

Local verification on Node 24 and PostgreSQL 17 passed `npm run test` (104 tests), `npm run test:contract` (21 tests), `npm run format:check`, `npm run lint`, `npm run build` (TypeScript and Vite), and the CI OpenAPI validation command. The production-build browser suite (`npm run test:e2e`) passed all 56 tests across desktop and mobile Chromium. A separate TypeScript check also passed for the assessment module and its tests.

The classifier covers selected sentence patterns for the seeded exercise. Unrecognized syntax, questions, conflicting claims and omitted diacritics can require clarification. These cases measure functional behavior against the approved rules within the prototype.

To verify manually, follow the [local API and frontend setup](api/README.md), open `/courses/2/exercises/2` and submit each answer in the table separately. Return to the diagnostic after each result. Accept a recommendation on one incorrect attempt and reject a recommendation on another. Verify the saved decision on each result and the absence of a recommendation after the correct answer.

### BUG-02 Lithuanian explanation encoding

On PostgreSQL 17 with a UTF-8 database, importing the original UTF-8 reference seed with `PGCLIENTENCODING=WIN1252` stored `mokyklÄ… because Ä¯`. PostgreSQL treated the UTF-8 byte pairs as separate Windows-1252 characters at import time. A UTF-8 connection subsequently read those same corrupted characters. Repeating the import with the updated seed under the same initial client setting stored `mokyklą because į`. This reproduces the failure mechanism. Confirm the encoding signature and import procedure on the affected Windows database using the read-only checks. [Windows diagnostics and verification](api/README.md#diagnose-and-repair-lithuanian-recommendation-text)

The live HTTP contract checks the exact sentence in the seeded rule, saved recommendation, and HTTP response. The repair regression checks exact Windows-1252 and Windows-1257 variants, preserves the attempt and its rejected decision, and verifies a repeat repair makes zero changes. The browser journeys assert the exact explanation and exercise both decision paths and corrected-answer submission.
