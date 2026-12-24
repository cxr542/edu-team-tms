import { describe, expect, it } from 'vitest';
import { createStudyStore, statusOf } from '../src/utils/studyStore.js';

function memoryBackend() {
  const data = new Map();
  const table = (s) => data.get(s) || data.set(s, new Map()).get(s);
  return {
    failNext: false,
    async get(s, k) { return table(s).get(k); },
    async getAll(s) { return [...table(s).values()]; },
    async batch(ops) {
      if (this.failNext) { this.failNext = false; throw new Error('quota'); }
      ops.forEach((o) => (o.type === 'put' ? table(o.store).set(o.key, o.value) : table(o.store).delete(o.key)));
    },
  };
}

const admin = { isAdmin: true, userCode: 'admin' };
const member = { isAdmin: false, userCode: 'B' };
const other = { isAdmin: false, userCode: 'C' };
const pdf = () => new Blob(['%PDF-'], { type: 'application/pdf' });

function setup() {
  let n = 0;
  const backend = memoryBackend();
  const store = createStudyStore(backend, { now: () => n, newId: () => `id${++n}` });
  const lecture = (extra = {}) => store.saveLecture(admin, { title: '개요', description: '', pages: 12, slides: pdf(), ...extra });
  return { backend, store, lecture };
}

const readAll = async (store, id) => {
  const [row] = await store.listLectures();
  return store.markRead(member, id, row.slidesId, Array.from({ length: row.pages }, (_, i) => i + 1));
};

describe('study completion records', () => {
  it('remembers the page viewed last, even after going back', async () => {
    const { store, lecture } = setup();
    const id = await lecture({ pages: 5 });
    await store.markSeen(member, id, 4);
    expect((await store.markSeen(member, id, 2)).lastPage).toBe(2);
  });

  async function withVideo(extra = {}) {
    const base = setup();
    const id = await base.lecture({ pages: 3, video: new Blob(['v']), ...extra });
    const [row] = await base.store.listLectures();
    return { ...base, id, slidesId: row.slidesId, videoId: row.videoId };
  }
  const progress = (store, id) => store.getProgress(id, member.userCode);
  const save = (store, id, extra) => store.saveLecture(admin, { id, title: '개요', pages: 3, ...extra });

  it('completes when enough pages are read and stays completed', async () => {
    const { store, id, slidesId } = await withVideo();
    expect((await store.markRead(member, id, slidesId, [1, 2])).done).toBe(false);
    expect((await store.markRead(member, id, slidesId, [3, 0, 4])).read).toEqual([1, 2, 3]);
    expect((await progress(store, id)).done).toBe(true);
    expect((await store.markRead(member, id, slidesId, [1])).done).toBe(true);
  });

  it('completes by watched ranges merged over several calls', async () => {
    const { store, id, slidesId, videoId } = await withVideo();
    await store.markWatched(member, id, 'ko', videoId, 100, [[0, 50]], slidesId);
    const row = await store.markWatched(member, id, 'ko', videoId, 100, [[40, 80], [90, 80], [200, 300], ['0', 100]], slidesId);
    expect(row.watched.ko).toEqual({ duration: 100, ranges: [[0, 80]] });
    expect(row.done).toBe(true);
  });

  it('keeps separate video records per language', async () => {
    const { store, id, backend, slidesId } = await withVideo({ langs: { en: { slides: pdf(), pages: 3, video: new Blob(['e']) } } });
    const en = (await backend.get('lectures', id)).langs.en.videoId;
    const row = await store.markWatched(member, id, 'en', en, 50, [[0, 40]], slidesId);
    expect(Object.keys(row.watched)).toEqual(['en']);
    expect(row.done).toBe(true);
  });

  it('ignores records made against replaced files or an unknown length', async () => {
    const { store, id, slidesId, videoId } = await withVideo();
    await store.markRead(member, id, 'old-slides', [1, 2, 3]);
    await store.markWatched(member, id, 'ko', 'old-video', 100, [[0, 100]], slidesId);
    await store.markWatched(member, id, 'fr', videoId, 100, [[0, 100]], slidesId);
    for (const bad of [0, NaN, Infinity, 90000]) await store.markWatched(member, id, 'ko', videoId, bad, [[0, 100]], slidesId);
    expect((await progress(store, id))?.done ?? false).toBe(false);
    expect((await progress(store, id))?.watched ?? {}).toEqual({});
  });

  it('does not let an open screen re-complete after the slides are replaced', async () => {
    const { store, id, slidesId, videoId } = await withVideo();
    await store.markWatched(member, id, 'ko', videoId, 100, [[0, 85]], slidesId);
    await save(store, id, { slides: pdf() });
    const reply = await store.markWatched(member, id, 'ko', videoId, 100, [[0, 85]], slidesId);
    expect(reply.stale).toBe(true);
    expect(await progress(store, id)).toMatchObject({ done: false, watched: {} });
    expect((await progress(store, id)).stale).toBeUndefined();
  });

  it('tells the screen when its slides are no longer current', async () => {
    const { store, id } = await withVideo();
    expect((await store.markRead(member, id, 'old-slides', [1])).stale).toBe(true);
  });

  it('clears only watched when the video changes, and everything when the slides change', async () => {
    const { store, id, slidesId, videoId } = await withVideo();
    await store.markRead(member, id, slidesId, [1, 2, 3]);
    await store.markWatched(member, id, 'ko', videoId, 100, [[0, 10]], slidesId);
    await save(store, id, { video: new Blob(['v2']) });
    expect(await progress(store, id)).toMatchObject({ done: true, watched: {}, read: [1, 2, 3] });
    const [row] = await store.listLectures();
    await store.markWatched(member, id, 'ko', row.videoId, 100, [[0, 10]], slidesId);
    await save(store, id, { slides: pdf() });
    expect(await progress(store, id)).toMatchObject({ done: false, watched: {}, read: [] });
  });
});

describe('statusOf', () => {
  it('shows done, read share, or not started', () => {
    expect(statusOf(undefined, 12)).toBe('시작 전');
    expect(statusOf({ seen: [1], done: false }, 12)).toBe('진행 중 0%');
    expect(statusOf({ seen: [1], read: [1, 2, 3] }, 12)).toBe('진행 중 25%');
    expect(statusOf({ seen: [1], done: true }, 12)).toBe('완료');
  });
});

describe('study store', () => {
  it('records no learning progress for the admin, only for members', async () => {
    const { store, lecture } = setup();
    const id = await lecture();
    await store.markSeen(admin, id, 1);
    await store.markRead(admin, id, 'x', [1]);
    expect(await store.getProgress(id, 'admin')).toBeFalsy();
    await store.markSeen(member, id, 1);
    expect((await store.getProgress(id, 'B')).seen).toEqual([1]);
  });

  it('member cannot save or delete lecture or lab', async () => {
    const { store, lecture } = setup();
    const id = await lecture();
    await expect(store.saveLecture(member, { title: 'x', pages: 1, slides: pdf() })).rejects.toThrow('권한이 없습니다.');
    await expect(store.deleteLecture(member, id)).rejects.toThrow('권한이 없습니다.');
    await expect(store.addLab(member, { title: 'x', url: 'https://a.b' })).rejects.toThrow('권한이 없습니다.');
    await expect(store.deleteLab(member, 'x')).rejects.toThrow('권한이 없습니다.');
  });

  it('member edits only own post; admin can delete any', async () => {
    const { store, lecture } = setup();
    const id = await lecture();
    const post = await store.addPost(member, id, '질문');
    await expect(store.editPost(other, post, 'x')).rejects.toThrow('권한이 없습니다.');
    await expect(store.deletePost(other, post)).rejects.toThrow('권한이 없습니다.');
    await expect(store.editPost(admin, post, 'x')).rejects.toThrow('권한이 없습니다.');
    await store.editPost(member, post, '수정');
    expect((await store.listPosts(id))[0].body).toBe('수정');
    await store.deletePost(admin, post);
    expect(await store.listPosts(id)).toEqual([]);
  });

  it('refuses reply to a reply and blank body; deleting a post removes replies', async () => {
    const { store, lecture } = setup();
    const id = await lecture();
    const post = await store.addPost(member, id, '질문');
    const reply = await store.addPost(admin, id, '답', post);
    await expect(store.addPost(other, id, '답의 답', reply)).rejects.toThrow();
    await expect(store.addPost(other, id, '   ')).rejects.toThrow();
    await store.deletePost(member, post);
    expect(await store.listPosts(id)).toEqual([]);
  });

  it('keeps progress per user, ignores out of range pages, survives rapid marks', async () => {
    const { store, lecture } = setup();
    const id = await lecture();
    await Promise.all([1, 2, 3, 0, 13].map((p) => store.markSeen(member, id, p)));
    expect((await store.getProgress(id, 'B')).seen).toEqual([1, 2, 3]);
    expect(await store.getProgress(id, 'C')).toBeUndefined();
  });

  it('replacing slides resets done and drops pages beyond the new count', async () => {
    const { store, lecture } = setup();
    const id = await lecture();
    await store.markSeen(member, id, 3);
    await store.markSeen(member, id, 12);
    await readAll(store, id);
    await store.saveLecture(admin, { id, title: '개요', description: '', pages: 8, slides: pdf() });
    expect(await store.getProgress(id, 'B')).toMatchObject({ seen: [3], done: false });
  });

  it('keeps files and progress when only the title changes, and removes a video on null', async () => {
    const { store, lecture } = setup();
    const id = await lecture({ video: new Blob(['v']) });
    await readAll(store, id);
    await store.saveLecture(admin, { id, title: '새 제목', description: '', pages: 12 });
    let [row] = await store.listLectures();
    expect(row.slidesId && row.videoId).toBeTruthy();
    expect((await store.getProgress(id, 'B')).done).toBe(true);
    const videoId = row.videoId;
    await store.saveLecture(admin, { id, title: '새 제목', description: '', pages: 12, video: null });
    [row] = await store.listLectures();
    expect(row.videoId).toBeNull();
    expect(await store.getFile(videoId)).toBeUndefined();
  });

  it('delete lecture removes files, progress, posts', async () => {
    const { backend, store, lecture } = setup();
    const id = await lecture({ video: new Blob(['v']) });
    await store.markSeen(member, id, 1);
    await store.addPost(member, id, '질문');
    await store.deleteLecture(admin, id);
    for (const s of ['lectures', 'files', 'progress', 'posts']) expect(await backend.getAll(s)).toEqual([]);
  });

  it('failed batch leaves no lecture', async () => {
    const { backend, store, lecture } = setup();
    backend.failNext = true;
    await expect(lecture()).rejects.toThrow('저장하지 못했습니다.');
    expect(await store.listLectures()).toEqual([]);
  });

  it('lab needs exactly one of html or url and refuses javascript: url', async () => {
    const { store } = setup();
    await expect(store.addLab(admin, { title: 'x' })).rejects.toThrow();
    await expect(store.addLab(admin, { title: 'x', html: '<p>', url: 'https://a.b' })).rejects.toThrow();
    await expect(store.addLab(admin, { title: 'x', url: 'javascript:alert(1)' })).rejects.toThrow();
    await store.addLab(admin, { title: 'x', url: 'https://a.b' });
    expect(await store.listLab()).toHaveLength(1);
  });
});

describe('lab edit', () => {
  it('admin edits title and keeps content, or swaps html for a url; member cannot', async () => {
    const { store } = setup();
    const id = await store.addLab(admin, { title: '퀴즈', html: '<p>1</p>' });
    await store.editLab(admin, id, { title: '새 퀴즈', description: '설명' });
    expect((await store.listLab())[0]).toMatchObject({ id, title: '새 퀴즈', html: '<p>1</p>', url: null });
    await store.editLab(admin, id, { title: '새 퀴즈', url: 'https://a.b' });
    expect((await store.listLab())[0]).toMatchObject({ html: null, url: 'https://a.b' });
    await expect(store.editLab(admin, id, { title: 'x', url: 'javascript:1' })).rejects.toThrow();
    await expect(store.editLab(member, id, { title: 'x' })).rejects.toThrow('권한이 없습니다.');
  });
});

describe('study store language versions', () => {
  const fileCount = async (backend) => (await backend.getAll('files')).length;
  const save = (store, id, extra) => store.saveLecture(admin, { id, title: '개요', ...extra });

  it('keeps the files of each language beside the Korean ones and can remove one language', async () => {
    const { backend, store, lecture } = setup();
    const id = await lecture({ langs: { en: { slides: pdf(), pages: 12 } } });
    expect(Object.keys((await backend.get('lectures', id)).langs)).toEqual(['en']);
    await save(store, id, { langs: { ja: { slides: pdf(), pages: 12 } } });
    expect(Object.keys((await backend.get('lectures', id)).langs)).toEqual(['en', 'ja']);
    await save(store, id, { langs: { en: null } });
    expect(Object.keys((await backend.get('lectures', id)).langs)).toEqual(['ja']);
    expect(await fileCount(backend)).toBe(2);
    await store.deleteLecture(admin, id);
    expect(await fileCount(backend)).toBe(0);
  });

  it('requires a PDF for a new language with the same page count as Korean', async () => {
    const { lecture } = setup();
    await expect(lecture({ langs: { en: { video: pdf() } } })).rejects.toThrow('영어 자료에는 슬라이드 PDF가 필요합니다.');
    await expect(lecture({ langs: { zh: { slides: pdf(), pages: 11 } } })).rejects.toThrow('중국어 PDF의 쪽수(11쪽)가 한국어본(12쪽)과 다릅니다.');
  });

  it('refuses a new Korean page count while a translation would no longer match', async () => {
    const { store, lecture } = setup();
    const id = await lecture({ langs: { en: { slides: pdf(), pages: 12 } } });
    await expect(save(store, id, { slides: pdf(), pages: 13 })).rejects.toThrow('영어 PDF');
    await save(store, id, { slides: pdf(), pages: 13, langs: { en: null } });
  });
});
