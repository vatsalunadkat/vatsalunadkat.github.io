import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
const out = process.argv[2] ?? 'studio.html';
const r = await build({ entryPoints: ['tools/studio.js'], bundle: true, format: 'iife', write: false, target: 'es2022' });
await writeFile(out, `<!doctype html><meta charset="utf-8"><body><script>${r.outputFiles[0].text.split('</script').join('<\\/script')}</script>`);
console.log(out);
