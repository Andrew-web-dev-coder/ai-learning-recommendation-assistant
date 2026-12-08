export interface CatalogRepository {
  courseExists(courseId: string): Promise<boolean>;
  listCourses(): Promise<{ course_id: string; course_code: string; title: string }[]>;
  listTopics(courseId: string): Promise<{ topic_id: string; title: string; position: number }[]>;
  listActiveExercises(courseId: string): Promise<{
    exercise_id: string;
    topic_id: string;
    prompt: string;
    exercise_type: 'code' | 'text' | 'multiple_choice';
    is_active: boolean;
  }[]>;
}

export function createCatalogService(repository: CatalogRepository) {
  return {
    listCourses: () => repository.listCourses(),

    async listTopics(courseId: string) {
      if (!await repository.courseExists(courseId)) return null;
      return repository.listTopics(courseId);
    },

    async listExercises(courseId: string) {
      if (!await repository.courseExists(courseId)) return null;
      return repository.listActiveExercises(courseId);
    },
  };
}
