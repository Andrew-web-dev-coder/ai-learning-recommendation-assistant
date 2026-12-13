-- Connect as the runtime login itself. No writes or sequence increments.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = current_user AND
      (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
    OR EXISTS (SELECT FROM pg_auth_members WHERE member = current_user::regrole)
    OR has_database_privilege(current_database(), 'CREATE,TEMP')
    OR has_schema_privilege('public', 'CREATE')
    OR has_schema_privilege('assessment_migrations', 'USAGE,CREATE')
    OR has_table_privilege('public.exercises', 'INSERT,UPDATE,DELETE')
    OR has_table_privilege('public.assessor_identities', 'INSERT,UPDATE,DELETE')
    OR has_table_privilege('public.attempts', 'UPDATE,DELETE')
    OR has_column_privilege('public.recommendations', 'recommendation_id', 'UPDATE')
    OR NOT has_column_privilege('public.recommendations', 'learner_decision', 'UPDATE')
    OR NOT has_table_privilege('public.attempts', 'INSERT')
    OR NOT has_table_privilege('public.recommendations', 'INSERT')
    OR NOT has_sequence_privilege('public.attempts_attempt_id_seq', 'USAGE')
    OR NOT has_sequence_privilege('public.recommendations_recommendation_id_seq', 'USAGE')
  THEN RAISE EXCEPTION 'Unexpected runtime privileges';
  END IF;
  IF (SELECT count(*) FROM public.exercises WHERE exercise_code IN
      ('python-type-mismatch', 'lithuanian-accusative-case')) <> 2
  THEN RAISE EXCEPTION 'Incomplete reference catalog';
  END IF;
END $$;
SELECT * FROM public.assessor_identities LIMIT 0;
