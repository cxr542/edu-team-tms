/**
 * Client helper for Confluence lecture-journal list proxy.
 * @param {{ parentId?: string, parentType?: 'folder' | 'page', root?: 'lecture' | 'meeting' }} [opts]
 */
export async function fetchLectureJournalChildren(opts = {}) {
  const params = new URLSearchParams({ action: 'list' });
  if (opts.root === 'meeting') params.set('root', 'meeting');
  if (opts.parentId) params.set('parentId', String(opts.parentId));
  if (opts.parentType) params.set('parentType', String(opts.parentType));

  const res = await fetch(`/api/confluence-lecture?${params}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });

  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    return {
      available: false,
      items: [],
      error:
        data?.message ||
        data?.error ||
        `Confluence 목록 API 오류 (${res.status})`,
      status: res.status,
    };
  }

  return {
    available: Boolean(data?.available),
    items: Array.isArray(data?.items) ? data.items : [],
    parentId: data?.parentId || opts.parentId || '',
    parentType: data?.parentType || opts.parentType || 'folder',
    rootFolderId: data?.rootFolderId || '',
    spaceKey: data?.spaceKey || '',
    baseUrl: data?.baseUrl || '',
    message: data?.message || '',
    error: data?.error || '',
    status: res.status,
  };
}

/**
 * 이전 강의일지를 복사해 새 일지 페이지를 만든다 (구성원·관리자 URL 에서만 서버가 허용).
 * @param {{ sourceId: string, date: string, author: string, target: string, subject: string }} input
 * @returns {Promise<{ ok: true, id: string, title: string, webUi: string } | { ok: false, message: string, status: number }>}
 */
export async function copyLectureJournal(input) {
  let res;
  try {
    res = await fetch('/api/confluence-lecture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ action: 'copy', ...input }),
    });
  } catch {
    return { ok: false, message: '서버에 연결하지 못했습니다.', status: 0 };
  }
  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data?.ok) {
    return {
      ok: false,
      message: data?.error || data?.message || `일지를 만들지 못했습니다 (${res.status})`,
      status: res.status,
    };
  }
  return { ok: true, id: data.id, title: data.title, webUi: data.webUi };
}

/** 새 일지 제목 미리보기: YYMMDD_작성자_대상_제목 (서버가 같은 규칙으로 만든다) */
export function previewJournalTitle({ date, author, target, subject }) {
  const ymd = String(date || '').replace(/-/g, '').slice(2);
  return [ymd, author, target, subject].map((p) => String(p || '').trim()).join('_');
}
