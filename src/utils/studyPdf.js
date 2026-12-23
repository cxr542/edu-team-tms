import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { pdfAssetOptions } from './studyPdfAssets.js';

/** pdf.js 는 크기가 커서 학습실에서 PDF를 처음 열 때만 불러온다. */
export async function openPdf(blob) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()),
    ...pdfAssetOptions(import.meta.env.BASE_URL),
  });
  try {
    return { doc: await task.promise, close: () => task.destroy() };
  } catch (cause) {
    task.destroy();
    throw new Error('PDF를 열 수 없습니다.', { cause });
  }
}

export async function readPdfPageCount(blob) {
  const { doc, close } = await openPdf(blob);
  const pages = doc.numPages;
  close();
  return pages;
}

/** 앞쪽 몇 쪽의 글자를 읽는다. 브라우저 안에서만 처리하고 밖으로 보내지 않는다. */
export async function readPdfTextItems(blob, limit = 12) {
  const { doc, close } = await openPdf(blob);
  try {
    const pages = [];
    for (let n = 1; n <= Math.min(limit, doc.numPages); n += 1) {
      pages.push((await (await doc.getPage(n)).getTextContent()).items);
    }
    return pages;
  } finally {
    close();
  }
}
