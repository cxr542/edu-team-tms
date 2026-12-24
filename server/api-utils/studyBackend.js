/** studyStore 의 backend 를 Supabase 로 구현한다. 테이블은 (id, data jsonb), 파일 본문은 비공개 저장소에 있다. */
export const STUDY_BUCKET = 'study-room';

const TABLES = {
  lectures: 'study_lectures',
  files: 'study_files',
  progress: 'study_progress',
  posts: 'study_posts',
  lab: 'study_labs',
  quizzes: 'study_quizzes',
};

// 퀴즈 테이블은 나중에 추가됐다. 아직 만들지 않은 환경에서는 「퀴즈 없음」이다. 다른 오류는 그대로 실패한다.
const NO_TABLE = ['42P01', 'PGRST205'];
function rowsOf(store, result) {
  if (store === 'quizzes' && NO_TABLE.includes(result.error?.code)) return [];
  return unwrap(result) || [];
}

export class StudyBackendError extends Error {}

function unwrap({ data, error }) {
  if (error) throw new StudyBackendError(error.message || String(error));
  return data;
}

export function createSupabaseStudyBackend(client) {
  const table = (store) => client.from(TABLES[store]);
  const get = async (store, key) => rowsOf(store, await table(store).select('data').eq('id', key))[0]?.data;
  const getAll = async (store) => rowsOf(store, await table(store).select('data')).map((row) => row.data);

  async function put(store, key, value) {
    let data = value;
    // 파일 행은 올릴 때 만든 저장 경로를 유지하고, 본문(blob)은 담지 않는다.
    if (store === 'files') data = { ...(await get(store, key)), id: key, name: value.name };
    unwrap(await table(store).upsert([{ id: key, data }]));
  }

  async function remove(store, key) {
    if (store === 'files') {
      const path = (await get(store, key))?.path;
      // 저장소 파일을 먼저 지운다. 실패하면 경로를 잃지 않도록 행을 남긴다.
      if (path) unwrap(await client.storage.from(STUDY_BUCKET).remove([path]));
    }
    unwrap(await table(store).delete().eq('id', key));
  }

  return {
    get,
    getAll,
    // Supabase 호출은 트랜잭션이 아니다. 순서대로 실행하고 첫 실패에서 멈춘다.
    async batch(ops) {
      for (const op of ops) {
        if (op.type === 'put') await put(op.store, op.key, op.value);
        else await remove(op.store, op.key);
      }
    },
  };
}
