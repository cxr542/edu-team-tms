import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/** pdf.js 가 실행 중에 받아 가는 CMap·표준 글꼴·이미지 해석기를 /pdfjs/ 아래에 함께 배포한다. */
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'pdfjs-dist');
const DIRS = ['cmaps', 'standard_fonts', 'wasm'];

export function pdfjsAssets() {
  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = /\/pdfjs\/(cmaps|standard_fonts|wasm)\/([\w.-]+)$/.exec((req.url || '').split('?')[0]);
        const file = match && path.join(ROOT, match[1], match[2]);
        if (!file || !existsSync(file)) return next();
        const type = file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
        res.setHeader('Content-Type', type);
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const dir of DIRS) {
        for (const name of readdirSync(path.join(ROOT, dir))) {
          this.emitFile({ type: 'asset', fileName: `pdfjs/${dir}/${name}`, source: readFileSync(path.join(ROOT, dir, name)) });
        }
      }
    },
  };
}
