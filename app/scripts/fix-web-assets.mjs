// Cloudflare's static assets loop forever (307 → itself) on paths that contain
// "@" (e.g. /assets/node_modules/@expo/vector-icons/…/Ionicons.ttf), so the
// icon fonts never load. Rename those folders and rewrite the references.
// Runs before `wrangler deploy` (see wrangler.jsonc "build"). Idempotent.
import { existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.argv[2] ?? 'dist';
if (!existsSync(dist)) {
  console.log(`fix-web-assets: ${dist} not found, nothing to do`);
  process.exit(0);
}
const modules = join(dist, 'assets', 'node_modules');
let renamed = 0;
if (existsSync(modules)) {
  for (const name of readdirSync(modules)) {
    if (name.startsWith('@')) {
      renameSync(join(modules, name), join(modules, `_at_${name.slice(1)}`));
      renamed++;
    }
  }
}

let files = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|html|json|css)$/.test(name)) {
      const src = readFileSync(p, 'utf8');
      const out = src.replace(/(\/assets\/node_modules\/)(?:@|%40)/g, '$1_at_');
      if (out !== src) {
        writeFileSync(p, out);
        files++;
      }
    }
  }
};
walk(dist);
console.log(`fix-web-assets: ${renamed} folder(s) renamed, ${files} file(s) rewritten`);
