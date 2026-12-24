// build.mjs - packs the whole app into one HTML file that opens with a double-click.
import { build, context } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const OUT = 'CraneSitePlanner.html';
const font = (pkg, family, w) => {
  const f = readFileSync(`node_modules/@fontsource/${pkg}/files/${pkg}-latin-${w}-normal.woff2`).toString('base64');
  return `@font-face{font-family:"${family}";font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${f}) format("woff2")}`;
};
const pack = {
  name: 'pack', setup(b) {
    b.onEnd((r) => {
      if (r.errors.length) return;
      const get = (e) => r.outputFiles.find((f) => f.path.endsWith(e)).text;
      const fonts = [['barlow', 'Barlow', 400], ['barlow', 'Barlow', 500], ['barlow', 'Barlow', 600], ['barlow-condensed', 'Barlow Condensed', 500], ['barlow-condensed', 'Barlow Condensed', 600], ['barlow-condensed', 'Barlow Condensed', 700]].map((f) => font(...f)).join('');
      const html = readFileSync('index.html', 'utf8')
        .replace('/*css*/', () => fonts + get('.css'))
        .replace('/*js*/', () => get('.js').replace(/<\/script/gi, '<\\/script'));
      writeFileSync(OUT, html);
      console.log(`${OUT}  ${(html.length / 1024).toFixed(0)} kB`);
    });
  },
};
const opts = { entryPoints: ['src/ui/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2022', outdir: 'dist', write: false, plugins: [pack], legalComments: 'none' };
if (process.argv.includes('--watch')) await (await context(opts)).watch(); else await build(opts);
