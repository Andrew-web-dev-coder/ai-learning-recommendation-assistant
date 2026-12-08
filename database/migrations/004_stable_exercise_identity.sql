BEGIN;

ALTER TABLE exercises ADD COLUMN exercise_code text;
ALTER TABLE exercises ADD CONSTRAINT exercises_exercise_code_key UNIQUE (exercise_code);

-- Match the legacy reference rows by their original catalog coordinates and
-- full prompt. Also recognize the known Windows-client misdecodings of the
-- Lithuanian prompt. Leave unrelated exercises unassigned.
WITH canonical(course_code, topic_code, exercise_type, exercise_code, prompt) AS (
    VALUES
        ('PYTHON', 'DATA_TYPES', 'code', 'python-type-mismatch',
         'Explain why age = "18" followed by age >= 18 causes an error.'),
        ('LITHUANIAN', 'NOUN_CASES', 'text', 'lithuanian-accusative-case',
         U&'Identify the grammatical error in: A\0161 einu \012F mokykla.')
),
legacy AS (
    SELECT * FROM canonical
    UNION ALL
    SELECT course_code, topic_code, exercise_type, exercise_code,
           convert_from(convert_to(prompt, 'UTF8'), encoding)
    FROM canonical
    CROSS JOIN (VALUES ('WIN1251'::name), ('WIN1252'::name)) AS encodings(encoding)
    WHERE course_code = 'LITHUANIAN'
)
UPDATE exercises e
SET exercise_code = legacy.exercise_code
FROM topics t
JOIN courses c USING (course_id)
JOIN legacy ON legacy.course_code = c.course_code AND legacy.topic_code = t.topic_code
WHERE e.topic_id = t.topic_id
  AND e.exercise_type = legacy.exercise_type
  AND e.prompt COLLATE "C" = legacy.prompt;

COMMIT;
