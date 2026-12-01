-- Run in a transaction on a UTF-8 database. See docs/api/README.md.
WITH canonical AS (
    SELECT U&'The correct form is mokykl\0105 because \012F requires the accusative case for direction.' AS explanation
),
legacy AS (
    SELECT canonical.explanation,
           convert_from(convert_to(canonical.explanation, 'UTF8'), encoding) AS corrupted
    FROM canonical
    CROSS JOIN (VALUES ('WIN1252'::name), ('WIN1257'::name)) AS encodings(encoding)
),
scoped_rules AS (
    SELECT ar.answer_rule_id
    FROM exercise_answer_rules ar
    JOIN exercises e USING (exercise_id)
    JOIN topics t USING (topic_id)
    JOIN courses c USING (course_id)
    JOIN error_categories ec ON ec.error_category_id = ar.error_category_id
                             AND ec.course_id = c.course_id
    WHERE c.course_code = 'LITHUANIAN'
      AND t.topic_code = 'NOUN_CASES'
      AND ec.error_code = 'WRONG_CASE'
      AND ar.rule_version = 1
),
fixed_rules AS (
    UPDATE exercise_answer_rules ar
    SET expected_answer = legacy.explanation
    FROM scoped_rules, legacy
    WHERE ar.answer_rule_id = scoped_rules.answer_rule_id
      AND ar.expected_answer COLLATE "C" = legacy.corrupted
    RETURNING ar.answer_rule_id
),
fixed_recommendations AS (
    UPDATE recommendations r
    SET explanation = legacy.explanation
    FROM attempts a
    JOIN scoped_rules USING (answer_rule_id)
    JOIN recommendation_rules rr ON rr.error_category_id = a.error_category_id
    JOIN topics target ON target.topic_id = rr.recommended_topic_id
    JOIN courses c ON c.course_id = target.course_id
    CROSS JOIN legacy
    WHERE r.attempt_id = a.attempt_id
      AND r.recommendation_rule_id = rr.recommendation_rule_id
      AND NOT a.is_correct
      AND c.course_code = 'LITHUANIAN'
      AND target.topic_code = 'ACCUSATIVE'
      AND r.explanation COLLATE "C" = legacy.corrupted
    RETURNING r.recommendation_id
)
SELECT (SELECT count(*) FROM fixed_rules) AS answer_rules_corrected,
       (SELECT count(*) FROM fixed_recommendations) AS recommendations_corrected;
