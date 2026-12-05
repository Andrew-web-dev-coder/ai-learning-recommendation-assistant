-- Run as the owner in the dedicated assessment database.
-- runtime_role must be a dedicated LOGIN without ownership or role memberships.
BEGIN;
REVOKE ALL ON DATABASE :"DBNAME" FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE :"DBNAME" TO :"runtime_role";
GRANT USAGE ON SCHEMA public TO :"runtime_role";
GRANT SELECT ON public.assessor_identities, public.learners, public.courses, public.topics,
  public.exercises, public.exercise_answer_rules, public.recommendation_rules TO :"runtime_role";
GRANT SELECT, INSERT ON public.attempts, public.recommendations TO :"runtime_role";
GRANT UPDATE (learner_decision) ON public.recommendations TO :"runtime_role";
GRANT USAGE ON SEQUENCE public.attempts_attempt_id_seq,
  public.recommendations_recommendation_id_seq TO :"runtime_role";
COMMIT;
