/** TMS 메뉴 없이 학습실만 보여 주는 주소. */
import { normalizeAppPathname } from './appRoute.js';

export const isStudyOnlyPath = (pathname) => normalizeAppPathname(pathname) === '/study';
