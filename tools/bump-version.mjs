// Ajoute un numéro de version (?v=…) aux fichiers CSS/JS pour que les navigateurs
// chargent toujours la dernière version publiée sur GitHub Pages.
// Usage : node tools/bump-version.mjs   (à lancer avant chaque commit)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const v = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);

let html = readFileSync('index.html', 'utf8');
html = html.replace(/((?:href|src)="(?:css|js)\/[\w-]+)\.(css|js)(\?v=\w+)?"/g, `$1.$2?v=${v}"`);
writeFileSync('index.html', html);

for (const f of readdirSync('js')) {
  const p = `js/${f}`;
  const src = readFileSync(p, 'utf8');
  const out = src.replace(/(from\s+'\.\/[\w-]+)(\.js)(\?v=\w+)?'/g, `$1$2?v=${v}'`)
    .replace(/const APP_VERSION = '\w*';/, `const APP_VERSION = '${v}';`);
  writeFileSync(p, out);
}
writeFileSync('version.json', `${JSON.stringify({ version: v })}\n`);
console.log(`Version ${v}`);
