import React, { useEffect, useState } from 'react';
import { studyStore } from '../../hooks/useStudyRoom.js';
import { noticeDay, noticeTarget } from '../../utils/studyNoticeText.js';

const SHOWN = 5;
/** 수강생의 공지 목록. 제목을 눌러 펼치면 읽은 것으로 기록한다. */
export function NoticeList({ notices, onRead }) {
  const [open, setOpen] = useState([]);
  const [readNow, setReadNow] = useState([]);
  const [all, setAll] = useState(false);
  if (notices.length === 0) return null;

  const unread = (n) => !n.read && !readNow.includes(n.id);
  const fresh = notices.filter(unread).length;
  const toggle = (n) => {
    if (open.includes(n.id)) {
      setOpen(open.filter((id) => id !== n.id));
      return;
    }
    setOpen([...open, n.id]);
    if (unread(n)) {
      setReadNow([...readNow, n.id]);
      // 기록이 실패하면 다음에 열 때 다시 「새 글」로 보인다.
      Promise.resolve(onRead(n.id)).catch(() => setReadNow((ids) => ids.filter((id) => id !== n.id)));
    }
  };

  return (
    <section aria-labelledby="study-notices-title">
      <h2 id="study-notices-title">공지{fresh > 0 && <span className="study-hint"> 새 글 {fresh}</span>}</h2>
      <ul className="study-card study-notices">
        {(all ? notices : notices.slice(0, SHOWN)).map((n) => (
          <li className="study-post" key={n.id}>
            <button type="button" className="study-notice__title" aria-expanded={open.includes(n.id)} onClick={() => toggle(n)}>
              {unread(n) && <strong className="study-notice__new">새 글</strong>} {noticeTarget(n)} {n.title} <span className="study-hint">· {noticeDay(n.createdAt)}</span>
            </button>
            {open.includes(n.id) && <p className="study-post__body">{n.body}</p>}
          </li>
        ))}
      </ul>
      {notices.length > SHOWN && !all && <button type="button" className="study-link" onClick={() => setAll(true)}>이전 공지 보기</button>}
    </section>
  );
}

export default function LearnerNotices() {
  const [notices, setNotices] = useState([]);
  useEffect(() => {
    studyStore.loadNotices().then(setNotices, () => setNotices([]));
  }, []);
  return <NoticeList notices={notices} onRead={(id) => studyStore.readNotice(id)} />;
}
