import { describe, expect, it, vi } from 'vitest';
import { createCatalogService, type CatalogRepository } from './catalog-service.ts';

function fixture() {
  const repository = {
    courseExists: vi.fn<CatalogRepository['courseExists']>(),
    listCourses: vi.fn<CatalogRepository['listCourses']>().mockResolvedValue([]),
    listTopics: vi.fn<CatalogRepository['listTopics']>().mockResolvedValue([]),
    listActiveExercises: vi.fn<CatalogRepository['listActiveExercises']>().mockResolvedValue([]),
  };
  return { repository, catalog: createCatalogService(repository) };
}

const courseId = '9007199254740993';

describe('catalog service', () => {
  it('returns the course collection without checking individual courses', async () => {
    const { catalog, repository } = fixture();
    const courses = [{ course_id: courseId, course_code: 'EXAMPLE', title: 'Example course' }];
    repository.listCourses.mockResolvedValue(courses);
    expect(await catalog.listCourses()).toEqual(courses);
    expect(repository.courseExists).not.toHaveBeenCalled();
  });

  it.each([['listTopics', 'listTopics'], ['listExercises', 'listActiveExercises']] as const)(
    '%s distinguishes a missing course from a present course with no children',
    async (method, read) => {
      const { catalog, repository } = fixture();
      repository.courseExists.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
      expect(await catalog[method](courseId)).toBeNull();
      expect(repository[read]).not.toHaveBeenCalled();
      expect(await catalog[method](courseId)).toEqual([]);
      expect(repository[read]).toHaveBeenCalledExactlyOnceWith(courseId);
    },
  );

  it('propagates dependency failures for HTTP error handling', async () => {
    const { catalog, repository } = fixture();
    const failure = new Error('database failure');
    repository.courseExists.mockRejectedValue(failure);
    await expect(catalog.listTopics(courseId)).rejects.toBe(failure);
    expect(repository.listTopics).not.toHaveBeenCalled();
  });
});
