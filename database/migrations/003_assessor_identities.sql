BEGIN;

CREATE TABLE assessor_identities (
    issuer TEXT NOT NULL,
    subject TEXT NOT NULL,
    learner_id BIGINT NOT NULL UNIQUE REFERENCES learners (learner_id),
    revoked_at TIMESTAMPTZ,
    PRIMARY KEY (issuer, subject)
);

COMMIT;
