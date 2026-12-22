// Bundles src/main.js (three.js included) into one IIFE and inlines it into
// src/index.html, writing dist/index.html: one file that opens anywhere.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, copyFile, readdir } from 'node:fs/promises';
import { dirname } from 'node:path';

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

// The CSS of the pages that open from the car, in a file of its own and inlined here.
if (!page.includes('/*SCREENS*/')) throw new Error('src/index.html has no /*SCREENS*/ marker');
const screensCss = await readFile('src/screens.css', 'utf8');

// The house font, inlined so the page needs no network.
const font = await readFile('node_modules/@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2');
if (!page.includes('/*FONT*/')) throw new Error('src/index.html has no /*FONT*/ marker');
const fontFace = `@font-face{font-family:"Nunito";font-style:normal;font-display:swap;font-weight:200 1000;src:url(data:font/woff2;base64,${font.toString('base64')}) format("woff2")}`;

// The head of the page picks the scene and paints the page's colour before anything else is read (src/themes.js).
const { THEMES, pickScene } = await import('./src/themes.js');
if (!page.includes('/*SCENE*/')) throw new Error('src/index.html has no /*SCENE*/ marker');
const early = `(()=>{const T=${JSON.stringify(THEMES)};${pickScene.toString()}
globalThis.__ppPaint=(id,veil)=>{const t=T.find((x)=>x.id===id),r=document.documentElement;
r.style.setProperty('--page',t.page);r.style.setProperty('--haze',t.mid);if(veil)return;r.dataset.scene=id;r.style.colorScheme=t.dark?'dark':'';
let m=document.querySelector('meta[name=theme-color]');if(!t.dark){m?.remove();return}
if(!m){m=document.head.appendChild(document.createElement('meta'));m.name='theme-color'}m.content=t.page};
__ppPaint(globalThis.__ppScene=pickScene(T.map((x)=>x.id)))})()`;

await mkdir('dist', { recursive: true });
// The site's icon, a file of its own so that Google can crawl it: src/favicon.png is a 192 px
// copy of images/icons/favicon_1.png, the icon the site has always had.
await copyFile('src/favicon.png', 'dist/favicon.png');
// The pictures in the project books: files of their own, loaded when a book is opened, so the page does not carry them.
await mkdir('dist/img', { recursive: true });
for (const f of await readdir('src/img')) await copyFile(`src/img/${f}`, `dist/img/${f}`);
// The CV reader's files (the page pictures and the PDF the Download button gives): files of their own, loaded when the reader is opened.
// Only the files the data names are copied, so that a file an earlier CV left in src/cv (a page of a longer one) never reaches the public site.
// They are made from the CV's PDF by tools/cv.py (docs/cv says how).
const { CV } = await import('./src/cv.data.js');
for (const f of [CV.file, ...CV.pages.map((p) => p.src)]) {
  await mkdir(dirname(`dist/${f}`), { recursive: true });
  await copyFile(`src/${f}`, `dist/${f}`);
}
// A function replacer, so "$&" and friends inside the bundle stay literal.
await writeFile('dist/index.html', page.replace('/*SCENE*/', () => early).replace('/*FONT*/', () => fontFace).replace('/*SCREENS*/', () => screensCss).replace('/*BUNDLE*/', () => code));
// about.md is public and the prompt points to it, so it is always written; it is blank until src/content.js says the owner approved it (ABOUT_APPROVED),
// and then carries the same data the page shows.
const { aboutMarkdown } = await import('./src/content.js');
await writeFile('dist/about.md', aboutMarkdown());
console.log(`dist/index.html: ${(code.length / 1024).toFixed(0)} KB of script`);
