// Bundles src/main.js (three.js included) into one IIFE and inlines it into
// src/index.html, writing dist/index.html: one file that opens anywhere.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const result = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  target: 'es2022',
  write: false,
});

// A literal "</script" inside the bundle would end the inline script early.
const code = result.outputFiles[0].text.split('</script').join('<\\/script');
const page = await readFile('src/index.html', 'utf8');
if (!page.includes('/*BUNDLE*/')) throw new Error('src/index.html has no /*BUNDLE*/ marker');

// The house font, inlined so the page needs no network.
const font = await readFile('node_modules/@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2');
if (!page.includes('/*FONT*/')) throw new Error('src/index.html has no /*FONT*/ marker');
const fontFace = `@font-face{font-family:"Nunito";font-style:normal;font-display:swap;font-weight:200 1000;src:url(data:font/woff2;base64,${font.toString('base64')}) format("woff2")}`;

// The site's icon, inlined too: src/favicon.png is a 192 px copy of images/icons/favicon_1.png,
// the icon the site has always had.
const icon = await readFile('src/favicon.png');
if (!page.includes('/*FAVICON*/')) throw new Error('src/index.html has no /*FAVICON*/ marker');

await mkdir('dist', { recursive: true });
// A function replacer, so "$&" and friends inside the bundle stay literal.
await writeFile('dist/index.html', page
  .replace('/*FAVICON*/', () => `data:image/png;base64,${icon.toString('base64')}`)
  .replace('/*FONT*/', () => fontFace)
  .replace('/*BUNDLE*/', () => code));
console.log(`dist/index.html: ${(code.length / 1024).toFixed(0)} KB of script`);
