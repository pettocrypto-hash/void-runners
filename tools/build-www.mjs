// Copies the shippable game into www/ – without tools, tests, dev previews and docs – as the web
// directory for Capacitor (capacitor.config: webDir 'www') or for a clean static deploy.
//   node tools/build-www.mjs        ->  www/
// Run `npm run build:sw` first, so the service worker carries the release's precache list.
// Native store builds (README, Capacitor checklist): src/native/plugins.js re-exports the npm plugins
// ('@capacitor/haptics' …). The game has no bundler, so the copy here is unusable in the WebView until
// esbuild bundles it into www/ – the script reminds of that step whenever the file exists.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const out = join(root, 'www');
const ENTRIES = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'src', 'assets'];
// runtime does not need these: docs and the 1024 px store icon
const skip = (path) => /\.md$/i.test(path) || /store-\d+\.png$/i.test(path);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const entry of ENTRIES) {
  cpSync(join(root, entry), join(out, entry), { recursive: true, filter: (src) => !skip(src) });
}

let files = 0;
let bytes = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p);
    else {
      files++;
      bytes += s.size;
    }
  }
};
walk(out);
console.log(`${relative(root, out)}/: ${files} files, ${(bytes / 1048576).toFixed(1)} MB`);
if (existsSync(join(out, 'src', 'native', 'plugins.js'))) {
  console.log(
    'www/src/native/plugins.js is still unbundled – before npx cap sync run:\n' +
      '  npx esbuild src/native/plugins.js --bundle --format=esm --outfile=www/src/native/plugins.js',
  );
}
