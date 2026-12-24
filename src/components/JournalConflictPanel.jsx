import { sectionEntries } from '../utils/journalDayMerge.js';
import { describeEntry } from '../utils/journalConflictText.js';

const SECTION_LABEL = {
  days: '일지',
  weekSummaries: '주간 요약',
  nextWeekPlans: '다음 주 계획',
  kpiWeekMemos: 'KPI 주간 메모',
  prefs: '개인 설정',
};

export default function JournalConflictPanel({ conflicts = [], localSlice, onResolve }) {
  if (!conflicts.length) return null;
  return (
    <section className="journal-conflicts" aria-label="저장 충돌">
      <p className="journal-sync-hint journal-sync-hint--warn">
        저장 충돌 {conflicts.length}건. 고르기 전에는 서버 내용이 바뀌지 않습니다.
      </p>
      {conflicts.map((conflict) => {
        const { section, key, server } = conflict;
        const mine = sectionEntries(localSlice, section)[key] ?? null;
        return (
          <div className="journal-conflict" key={`${section}:${key}`}>
            <strong>
              {SECTION_LABEL[section]}
              {section === 'prefs' ? '' : ` · ${key}`}
            </strong>
            <div className="journal-conflict__sides">
              {[
                ['mine', '내 내용', mine],
                ['server', '서버 내용', server],
              ].map(([choice, label, value]) => (
                <div key={choice}>
                  <p>{label}</p>
                  <pre>{describeEntry(section, value)}</pre>
                  <button type="button" onClick={() => onResolve?.(conflict, choice)}>
                    {label} 사용
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
