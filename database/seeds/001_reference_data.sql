
BEGIN;

-- Read the checked-in UTF-8 bytes when importing this file directly with psql.
SET LOCAL client_encoding = 'UTF8';

-- Serialize seed runs, including the existence checks for snippets.
SELECT pg_advisory_xact_lock(hashtext('assessment-reference-seed'));

-- 1. Courses
INSERT INTO courses (course_code, title, description)
VALUES
('PYTHON', 'Introduction to Python', 'Python fundamentals for beginners'),
('LITHUANIAN', 'Lithuanian Grammar', 'Selected Lithuanian grammar topics')
ON CONFLICT (course_code) DO NOTHING;

-- 2. Topics
INSERT INTO topics (course_id, topic_code, title, position)
SELECT course_id, 'DATA_TYPES', 'Data Types', 1
FROM courses WHERE course_code = 'PYTHON'
ON CONFLICT (course_id, topic_code) DO NOTHING;

INSERT INTO topics (course_id, topic_code, title, position)
SELECT course_id, 'TYPE_CONVERSION', 'Type Conversion', 2
FROM courses WHERE course_code = 'PYTHON'
ON CONFLICT (course_id, topic_code) DO NOTHING;

INSERT INTO topics (course_id, topic_code, title, position)
SELECT course_id, 'NOUN_CASES', 'Lithuanian Noun Cases', 1
FROM courses WHERE course_code = 'LITHUANIAN'
ON CONFLICT (course_id, topic_code) DO NOTHING;

INSERT INTO topics (course_id, topic_code, title, position)
SELECT course_id, 'ACCUSATIVE', 'Accusative Case', 2
FROM courses WHERE course_code = 'LITHUANIAN'
ON CONFLICT (course_id, topic_code) DO NOTHING;

-- 3. Topic prerequisites
INSERT INTO topic_prerequisites (topic_id, prerequisite_topic_id)
SELECT target.topic_id, prerequisite.topic_id
FROM topics target
JOIN topics prerequisite ON target.course_id = prerequisite.course_id
WHERE target.topic_code = 'TYPE_CONVERSION'
  AND prerequisite.topic_code = 'DATA_TYPES'
ON CONFLICT (topic_id, prerequisite_topic_id) DO NOTHING;

INSERT INTO topic_prerequisites (topic_id, prerequisite_topic_id)
SELECT target.topic_id, prerequisite.topic_id
FROM topics target
JOIN topics prerequisite ON target.course_id = prerequisite.course_id
WHERE target.topic_code = 'ACCUSATIVE'
  AND prerequisite.topic_code = 'NOUN_CASES'
ON CONFLICT (topic_id, prerequisite_topic_id) DO NOTHING;

-- 4. Approved learning content
INSERT INTO content_snippets (topic_id, content, is_approved)
SELECT topic_id,
       'Python strings and integers are different types. Convert values explicitly when appropriate.',
       TRUE
FROM topics t JOIN courses c USING (course_id)
WHERE c.course_code = 'PYTHON' AND t.topic_code = 'TYPE_CONVERSION'
  AND NOT EXISTS (
      SELECT 1 FROM content_snippets s
      WHERE s.topic_id = t.topic_id AND s.content = 'Python strings and integers are different types. Convert values explicitly when appropriate.'
  );

INSERT INTO content_snippets (topic_id, content, is_approved)
SELECT topic_id,
       'The Lithuanian preposition į indicating direction requires the accusative case: į mokyklą.',
       TRUE
FROM topics t JOIN courses c USING (course_id)
WHERE c.course_code = 'LITHUANIAN' AND t.topic_code = 'ACCUSATIVE'
  AND NOT EXISTS (
      SELECT 1 FROM content_snippets s
      WHERE s.topic_id = t.topic_id AND s.content = 'The Lithuanian preposition į indicating direction requires the accusative case: į mokyklą.'
  );

-- 5. Diagnostic exercises
INSERT INTO exercises (topic_id, prompt, exercise_type, exercise_code)
SELECT topic_id,
       'Explain why age = "18" followed by age >= 18 causes an error.',
       'code', 'python-type-mismatch'
FROM topics JOIN courses USING (course_id)
WHERE course_code = 'PYTHON' AND topic_code = 'DATA_TYPES'
  AND NOT EXISTS (SELECT 1 FROM exercises WHERE exercise_code = 'python-type-mismatch')
ON CONFLICT (exercise_code) DO NOTHING;

INSERT INTO exercises (topic_id, prompt, exercise_type, exercise_code)
SELECT topic_id,
       'Identify the grammatical error in: Aš einu į mokykla.',
       'text', 'lithuanian-accusative-case'
FROM topics JOIN courses USING (course_id)
WHERE course_code = 'LITHUANIAN' AND topic_code = 'NOUN_CASES'
  AND NOT EXISTS (SELECT 1 FROM exercises WHERE exercise_code = 'lithuanian-accusative-case')
ON CONFLICT (exercise_code) DO NOTHING;

-- 6. Error categories
INSERT INTO error_categories (course_id, error_code, description)
SELECT course_id, 'TYPE_MISMATCH',
       'Comparison between incompatible Python types'
FROM courses WHERE course_code = 'PYTHON'
ON CONFLICT (course_id, error_code) DO NOTHING;

INSERT INTO error_categories (course_id, error_code, description)
SELECT course_id, 'WRONG_CASE',
       'Incorrect Lithuanian noun case after a preposition'
FROM courses WHERE course_code = 'LITHUANIAN'
ON CONFLICT (course_id, error_code) DO NOTHING;

-- 7. Answer rules
INSERT INTO exercise_answer_rules
    (exercise_id, rule_version, expected_answer, error_category_id)
SELECT e.exercise_id, 1,
       'A string cannot be directly compared with an integer using >= in Python 3.',
       ec.error_category_id
FROM exercises e
JOIN topics t ON e.topic_id = t.topic_id
JOIN error_categories ec ON ec.course_id = t.course_id
WHERE e.exercise_code = 'python-type-mismatch'
  AND ec.error_code = 'TYPE_MISMATCH'
ON CONFLICT (exercise_id, rule_version) DO NOTHING;

INSERT INTO exercise_answer_rules
    (exercise_id, rule_version, expected_answer, error_category_id)
SELECT e.exercise_id, 1,
       'The correct form is mokyklą because į requires the accusative case for direction.',
       ec.error_category_id
FROM exercises e
JOIN topics t ON e.topic_id = t.topic_id
JOIN error_categories ec ON ec.course_id = t.course_id
WHERE e.exercise_code = 'lithuanian-accusative-case'
  AND ec.error_code = 'WRONG_CASE'
ON CONFLICT (exercise_id, rule_version) DO NOTHING;

-- 8. Recommendation rules
INSERT INTO recommendation_rules
    (error_category_id, recommended_topic_id, priority)
SELECT ec.error_category_id, t.topic_id, 1
FROM error_categories ec
JOIN courses c ON ec.course_id = c.course_id
JOIN topics t ON t.course_id = c.course_id
WHERE ec.error_code = 'TYPE_MISMATCH'
  AND t.topic_code = 'TYPE_CONVERSION'
ON CONFLICT (error_category_id, recommended_topic_id) DO NOTHING;

INSERT INTO recommendation_rules
    (error_category_id, recommended_topic_id, priority)
SELECT ec.error_category_id, t.topic_id, 1
FROM error_categories ec
JOIN courses c ON ec.course_id = c.course_id
JOIN topics t ON t.course_id = c.course_id
WHERE ec.error_code = 'WRONG_CASE'
  AND t.topic_code = 'ACCUSATIVE'
ON CONFLICT (error_category_id, recommended_topic_id) DO NOTHING;

-- 9. Demo learner
INSERT INTO learners (learner_code)
VALUES ('DEMO_LEARNER_001')
ON CONFLICT (learner_code) DO NOTHING;

COMMIT;
