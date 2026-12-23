/** 넘기는 키면 -1 또는 1. 발표용 리모컨의 PageUp/Down 은 크게 보기에서만 쓴다. */
export function slideStep(key, enlarged) {
  if (key === 'ArrowLeft' || (enlarged && key === 'PageUp')) return -1;
  if (key === 'ArrowRight' || (enlarged && key === 'PageDown')) return 1;
  return 0;
}
