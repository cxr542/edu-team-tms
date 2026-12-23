/** 학습실 강의 올리기 도우미: 끌어다 놓은 파일 확인, PDF 글자로 제목·설명 추천. */

export function matchesAccept(file, accept) {
  return accept.split(',').some((rule) => {
    const r = rule.trim().toLowerCase();
    return r.startsWith('.') ? file.name.toLowerCase().endsWith(r) : file.type === r;
  });
}

/** 같은 높이의 조각을 한 줄로 잇는다. 간격이 글자 크기의 1/4보다 넓으면 띄어 쓴다. */
function toLines(items) {
  const rows = new Map();
  for (const it of items) {
    if (!it.str?.trim()) continue;
    const y = Math.round(it.transform[5]);
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y).push(it);
  }
  return [...rows.entries()]
    .sort(([a], [b]) => b - a)
    .map(([, row]) => {
      row.sort((a, b) => a.transform[4] - b.transform[4]);
      let text = '';
      let end = null;
      for (const it of row) {
        if (end !== null && it.transform[4] - end > it.height * 0.25) text += ' ';
        text += it.str;
        end = it.transform[4] + it.width;
      }
      // 일부 PDF(크롬 인쇄 등)는 띄어쓰기를 제어 문자로 담는다.
      return { text: text.replace(/[\s\p{Cc}]+/gu, ' ').trim(), size: Math.max(...row.map((it) => it.height)) };
    });
}

/** 쪽에서 가장 큰 글자. 두 줄로 나뉜 제목은 합친다. 쪽 번호처럼 글자가 없는 줄은 건너뛴다. */
function heading(items) {
  const lines = toLines(items).filter((line) => /[가-힣a-z]/i.test(line.text));
  const max = Math.max(0, ...lines.map((line) => line.size));
  return lines.filter((line) => line.size >= max * 0.95).slice(0, 2).map((line) => line.text).join(' ').slice(0, 80);
}

// 내용을 알려 주지 않는 쪽 제목.
const SKIP = /^(contents|tableofcontents|index|agenda|목차|q&a|thankyou|감사합니다)[.!]?$/i;
// 「1.」「2.1」「03」「1 1.」 같은 앞 번호. 「2026 로드맵」처럼 뜻이 있는 수는 남긴다.
const NUMBERING = /^(?:\d{1,2}\s+)*(?:\d{1,2}(?:\.\d{1,2})+\.?|\d{1,2}[.)]|0\d)\s*/;

export function suggestFromPages(pages, fileName) {
  const title = heading(pages[0] || []) || fileName.replace(/\.pdf$/i, '').replace(/_+/g, ' ').trim();
  const headings = pages.slice(1).map((items) => heading(items).replace(NUMBERING, '').trim());
  const topics = [...new Set(headings)].filter((t) => t && t !== title && !SKIP.test(t.replace(/\s/g, ''))).slice(0, 5);
  return { title, description: topics.length ? `주요 내용: ${topics.join(', ')}` : '' };
}
