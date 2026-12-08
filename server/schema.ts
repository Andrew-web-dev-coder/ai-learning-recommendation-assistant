import { sql } from 'drizzle-orm';
import {
  bigint, boolean, check, foreignKey, index, integer, pgTable, primaryKey, text, timestamp, unique, varchar,
} from 'drizzle-orm/pg-core';

// SQL in database/migrations remains the DDL authority. Bigint mode preserves
// the full PostgreSQL range; adapters serialize IDs at their API boundary.
const id = (name: string) => bigint(name, { mode: 'bigint' });
const time = (name: string) => timestamp(name, { withTimezone: true });

export const learners = pgTable('learners', {
  learnerId: id('learner_id').primaryKey().generatedAlwaysAsIdentity(),
  learnerCode: varchar('learner_code', { length: 64 }).notNull().unique(),
  createdAt: time('created_at').notNull().defaultNow(),
});

export const courses = pgTable('courses', {
  courseId: id('course_id').primaryKey().generatedAlwaysAsIdentity(),
  courseCode: varchar('course_code', { length: 32 }).notNull().unique(),
  title: varchar('title', { length: 150 }).notNull(),
  description: text('description'),
  isActive: boolean('is_active').notNull().default(true),
});

export const topics = pgTable('topics', {
  topicId: id('topic_id').primaryKey().generatedAlwaysAsIdentity(),
  courseId: id('course_id').notNull().references(() => courses.courseId),
  topicCode: varchar('topic_code', { length: 64 }).notNull(),
  title: varchar('title', { length: 150 }).notNull(),
  position: integer('position').notNull(),
}, t => [
  check('topics_position_check', sql`${t.position} > 0`),
  unique().on(t.courseId, t.topicCode),
  unique().on(t.courseId, t.position),
  unique().on(t.topicId, t.courseId),
]);

export const topicPrerequisites = pgTable('topic_prerequisites', {
  topicId: id('topic_id').notNull().references(() => topics.topicId),
  prerequisiteTopicId: id('prerequisite_topic_id').notNull().references(() => topics.topicId),
}, t => [
  primaryKey({ columns: [t.topicId, t.prerequisiteTopicId] }),
  check('topic_prerequisites_check', sql`${t.topicId} <> ${t.prerequisiteTopicId}`),
]);

export const contentSnippets = pgTable('content_snippets', {
  snippetId: id('snippet_id').primaryKey().generatedAlwaysAsIdentity(),
  topicId: id('topic_id').notNull().references(() => topics.topicId),
  content: text('content').notNull(),
  isApproved: boolean('is_approved').notNull().default(false),
}, t => [
  check('content_snippets_content_check', sql`length(trim(${t.content})) > 0`),
  index('idx_content_snippets_topic_id').on(t.topicId),
]);

export const exercises = pgTable('exercises', {
  exerciseId: id('exercise_id').primaryKey().generatedAlwaysAsIdentity(),
  topicId: id('topic_id').notNull().references(() => topics.topicId),
  exerciseCode: text('exercise_code').unique('exercises_exercise_code_key'),
  prompt: text('prompt').notNull(),
  exerciseType: varchar('exercise_type', { length: 30, enum: ['code', 'text', 'multiple_choice'] }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
}, t => [
  check('exercises_prompt_check', sql`length(trim(${t.prompt})) > 0`),
  check('exercises_exercise_type_check', sql`${t.exerciseType} in ('code', 'text', 'multiple_choice')`),
  index('idx_exercises_topic_id').on(t.topicId),
]);

export const errorCategories = pgTable('error_categories', {
  errorCategoryId: id('error_category_id').primaryKey().generatedAlwaysAsIdentity(),
  courseId: id('course_id').notNull().references(() => courses.courseId),
  errorCode: varchar('error_code', { length: 64 }).notNull(),
  description: text('description').notNull(),
}, t => [
  unique().on(t.courseId, t.errorCode),
  unique().on(t.errorCategoryId, t.courseId),
]);

export const exerciseAnswerRules = pgTable('exercise_answer_rules', {
  answerRuleId: id('answer_rule_id').primaryKey().generatedAlwaysAsIdentity(),
  exerciseId: id('exercise_id').notNull().references(() => exercises.exerciseId),
  ruleVersion: integer('rule_version').notNull(),
  expectedAnswer: text('expected_answer').notNull(),
  errorCategoryId: id('error_category_id').references(() => errorCategories.errorCategoryId),
}, t => [
  check('exercise_answer_rules_rule_version_check', sql`${t.ruleVersion} > 0`),
  unique().on(t.exerciseId, t.ruleVersion),
  unique().on(t.answerRuleId, t.exerciseId),
]);

export const attempts = pgTable('attempts', {
  attemptId: id('attempt_id').primaryKey().generatedAlwaysAsIdentity(),
  learnerId: id('learner_id').notNull().references(() => learners.learnerId),
  exerciseId: id('exercise_id').notNull().references(() => exercises.exerciseId),
  answerRuleId: id('answer_rule_id').notNull(),
  submittedAnswer: text('submitted_answer').notNull(),
  isCorrect: boolean('is_correct').notNull(),
  errorCategoryId: id('error_category_id').references(() => errorCategories.errorCategoryId),
  submittedAt: time('submitted_at').notNull().defaultNow(),
}, t => [
  foreignKey({ columns: [t.answerRuleId, t.exerciseId], foreignColumns: [exerciseAnswerRules.answerRuleId, exerciseAnswerRules.exerciseId] }),
  check('attempts_check', sql`not ${t.isCorrect} or ${t.errorCategoryId} is null`),
  index('idx_attempts_learner_id').on(t.learnerId),
  index('idx_attempts_exercise_id').on(t.exerciseId),
  index('idx_attempts_error_category_id').on(t.errorCategoryId),
]);

export const recommendationRules = pgTable('recommendation_rules', {
  recommendationRuleId: id('recommendation_rule_id').primaryKey().generatedAlwaysAsIdentity(),
  errorCategoryId: id('error_category_id').notNull().references(() => errorCategories.errorCategoryId),
  recommendedTopicId: id('recommended_topic_id').notNull().references(() => topics.topicId),
  priority: integer('priority').notNull().default(1),
  isActive: boolean('is_active').notNull().default(true),
}, t => [
  check('recommendation_rules_priority_check', sql`${t.priority} > 0`),
  unique().on(t.errorCategoryId, t.recommendedTopicId),
  index('idx_recommendation_rules_error_category_id').on(t.errorCategoryId),
]);

export const recommendations = pgTable('recommendations', {
  recommendationId: id('recommendation_id').primaryKey().generatedAlwaysAsIdentity(),
  attemptId: id('attempt_id').notNull().references(() => attempts.attemptId),
  recommendationRuleId: id('recommendation_rule_id').notNull().references(() => recommendationRules.recommendationRuleId),
  explanation: text('explanation'),
  learnerDecision: varchar('learner_decision', { length: 20, enum: ['pending', 'accepted', 'rejected'] })
    .notNull().default('pending'),
  createdAt: time('created_at').notNull().defaultNow(),
}, t => [
  check('recommendations_learner_decision_check', sql`${t.learnerDecision} in ('pending', 'accepted', 'rejected')`),
  unique().on(t.attemptId, t.recommendationRuleId),
  index('idx_recommendations_attempt_id').on(t.attemptId),
]);

export const assessorIdentities = pgTable('assessor_identities', {
  issuer: text('issuer').notNull(),
  subject: text('subject').notNull(),
  learnerId: id('learner_id').notNull().unique().references(() => learners.learnerId),
  revokedAt: time('revoked_at'),
}, t => [primaryKey({ columns: [t.issuer, t.subject] })]);
