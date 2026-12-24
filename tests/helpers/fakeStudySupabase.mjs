/** 학습실 서버 테스트용 supabase 흉내. makeFakeSupabase 에 저장소(storage)를 덧붙인다. */
import { makeFakeSupabase } from './fakeSupabase.mjs';

export function makeFakeStudySupabase() {
  const db = makeFakeSupabase({ study_lectures: [], study_files: [], study_progress: [], study_posts: [], study_labs: [], study_quizzes: [], study_users: [], study_courses: [], study_enrollments: [], study_surveys: [], study_certificates: [], study_notices: [], study_notice_reads: [] });
  const objects = new Map(); // path -> size
  const storage = {
    failRemove: false,
    from: () => ({
      createSignedUploadUrl: async (path) => ({ data: { path, signedUrl: `https://store/up/${path}?token=t` }, error: null }),
      createSignedUrl: async (path) => ({ data: { signedUrl: `https://store/get/${path}` }, error: null }),
      list: async (folder) => ({
        data: [...objects].filter(([p]) => p.startsWith(`${folder}/`)).map(([p, size]) => ({ name: p.slice(folder.length + 1), metadata: { size } })),
        error: null,
      }),
      remove: async (paths) => {
        if (storage.failRemove) return { data: null, error: { message: 'remove failed' } };
        paths.forEach((p) => objects.delete(p));
        return { data: [], error: null };
      },
    }),
  };
  return { ...db, storage, objects };
}
