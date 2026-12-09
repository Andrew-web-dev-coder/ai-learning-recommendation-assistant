BEGIN;

ALTER TABLE exercises ADD COLUMN exercise_code text;
ALTER TABLE exercises ADD CONSTRAINT exercises_exercise_code_key UNIQUE (exercise_code);

DO $identity$
DECLARE
    diagnostic record;
    verified_ids bigint[];
    candidate_count bigint;
    active_unverified_count bigint;
BEGIN
    FOR diagnostic IN
        SELECT * FROM (VALUES
            ('PYTHON', 'DATA_TYPES', 'code', 'python-type-mismatch', 'TYPE_MISMATCH',
             'Explain why age = "18" followed by age >= 18 causes an error.',
             'A string cannot be directly compared with an integer using >= in Python 3.'),
            ('LITHUANIAN', 'NOUN_CASES', 'text', 'lithuanian-accusative-case', 'WRONG_CASE',
             U&'Identify the grammatical error in: A\0161 einu \012F mokykla.',
             U&'The correct form is mokykl\0105 because \012F requires the accusative case for direction.')
        ) AS d(course_code, topic_code, exercise_type, exercise_code, error_code, prompt, explanation)
    LOOP
        -- A prompt edit can be verified by the original version-1 explanation
        -- and its course-scoped category. Newer rule versions remain untouched.
        WITH legacy_text AS (
            SELECT diagnostic.prompt AS prompt, diagnostic.explanation AS explanation
            UNION ALL
            SELECT convert_from(convert_to(diagnostic.prompt, 'UTF8'), encoding),
                   convert_from(convert_to(diagnostic.explanation, 'UTF8'), encoding)
            FROM (VALUES ('WIN1251'::name), ('WIN1252'::name)) AS encodings(encoding)
            WHERE diagnostic.course_code = 'LITHUANIAN'
        ), candidates AS (
            SELECT e.exercise_id, e.is_active,
                   EXISTS (SELECT 1 FROM legacy_text
                           WHERE e.prompt COLLATE "C" = legacy_text.prompt)
                   OR EXISTS (
                       SELECT 1
                       FROM exercise_answer_rules ar
                       JOIN error_categories ec ON ec.error_category_id = ar.error_category_id
                       JOIN legacy_text ON ar.expected_answer COLLATE "C" = legacy_text.explanation
                       WHERE ar.exercise_id = e.exercise_id AND ar.rule_version = 1
                         AND ec.course_id = c.course_id AND ec.error_code = diagnostic.error_code
                   ) AS verified
            FROM exercises e
            JOIN topics t USING (topic_id)
            JOIN courses c USING (course_id)
            WHERE c.course_code = diagnostic.course_code AND t.topic_code = diagnostic.topic_code
              AND e.exercise_type = diagnostic.exercise_type
        )
        SELECT array_agg(exercise_id) FILTER (WHERE verified),
               count(*), count(*) FILTER (WHERE is_active AND NOT verified)
        INTO verified_ids, candidate_count, active_unverified_count
        FROM candidates;

        IF candidate_count = 0 THEN
            CONTINUE;
        END IF;

        IF cardinality(verified_ids) IS DISTINCT FROM 1 OR active_unverified_count > 0 THEN
            RAISE EXCEPTION USING ERRCODE = 'P0404',
                MESSAGE = format('Migration 004 cannot uniquely verify %s. Reconcile the legacy exercise and its version-1 rule on an inspected copy before retrying or reseeding.',
                                 diagnostic.exercise_code);
        END IF;

        UPDATE exercises SET exercise_code = diagnostic.exercise_code
        WHERE exercise_id = verified_ids[1];
    END LOOP;

    -- The old backend dispatched any active exercise with a rule at ID 1 or 2
    -- to these strategies. Use those IDs only to detect lost behavior.
    IF EXISTS (
        SELECT 1 FROM exercises e
        JOIN (VALUES (1, 'python-type-mismatch'), (2, 'lithuanian-accusative-case'))
            AS previous(exercise_id, exercise_code) USING (exercise_id)
        WHERE e.is_active AND e.exercise_code IS DISTINCT FROM previous.exercise_code
          AND EXISTS (SELECT 1 FROM exercise_answer_rules ar WHERE ar.exercise_id = e.exercise_id)
    ) THEN
        RAISE EXCEPTION USING ERRCODE = 'P0404',
            MESSAGE = 'Migration 004 cannot preserve the legacy classifier mapping for exercise ID 1 or 2. Verify its catalog placement and rule on an inspected copy before retrying or reseeding.';
    END IF;
END;
$identity$;

COMMIT;
