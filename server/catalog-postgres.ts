import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { pool } from './db.ts';
import { courses, exercises, topics } from './schema.ts';

const db = drizzle(pool);

export async function courseExists(courseId: string): Promise<boolean> {
  const rows = await db.select({ id: courses.courseId }).from(courses)
    .where(eq(courses.courseId, BigInt(courseId)));
  return rows.length !== 0;
}

export async function listCourses() {
  const rows = await db.select({
    course_id: courses.courseId, course_code: courses.courseCode, title: courses.title,
  }).from(courses).orderBy(courses.title);
  return rows.map(row => ({ ...row, course_id: String(row.course_id) }));
}

export async function listTopics(courseId: string) {
  const rows = await db.select({
    topic_id: topics.topicId, title: topics.title, position: topics.position,
  }).from(topics).where(eq(topics.courseId, BigInt(courseId))).orderBy(topics.position, topics.topicId);
  return rows.map(row => ({ ...row, topic_id: String(row.topic_id) }));
}

export async function listActiveExercises(courseId: string) {
  const rows = await db.select({
    exercise_id: exercises.exerciseId,
    topic_id: exercises.topicId,
    prompt: exercises.prompt,
    exercise_type: exercises.exerciseType,
    is_active: exercises.isActive,
  }).from(exercises).innerJoin(topics, eq(topics.topicId, exercises.topicId))
    .where(and(eq(topics.courseId, BigInt(courseId)), eq(exercises.isActive, true)))
    .orderBy(topics.position, exercises.exerciseId);
  return rows.map(row => ({ ...row, exercise_id: String(row.exercise_id), topic_id: String(row.topic_id) }));
}
