// Builds the Android app (Capacitor) from the current game:
//   node tools/build-android.mjs            ->  debug APK  android/app/build/outputs/apk/debug/app-debug.apk
//   node tools/build-android.mjs --release  ->  Play bundle android/app/build/outputs/bundle/release/app-release.aab
//   node tools/build-android.mjs --sync     ->  only www/ + native project, no Gradle (e.g. for Android Studio)
// Steps: build:www (www/ = the game without tools/tests/docs) → esbuild bundles src/native/plugins.js
// into www/ (the plugins' bare imports only resolve here) → versionName / versionCode in
// android/app/build.gradle from CONFIG.version → npx cap sync android → Gradle.
// Java and the Android SDK: JAVA_HOME / ANDROID_HOME, else %USERPROFILE%\Android\jdk-21 and
// %USERPROFILE%\Android\sdk (README „Android-App“). A release bundle is signed only when the keystore
// properties exist outside the project (android/app/build.gradle).

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const android = join(root, 'android');
const release = process.argv.includes('--release');
const syncOnly = process.argv.includes('--sync');

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    console.error(`${cmd} failed (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}

// 1. the game into www/
run(process.execPath, [join(root, 'tools', 'build-www.mjs')]);

// 2. the native plugins, bundled over the unbundled copy
const { build } = await import('esbuild');
await build({
  entryPoints: [join(root, 'src', 'native', 'plugins.js')],
  outfile: join(root, 'www', 'src', 'native', 'plugins.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  legalComments: 'eof',
  logLevel: 'info',
});

// 3. version: CONFIG.version 1.2.3 → versionName "1.2.3", versionCode 10203 (must grow with every upload)
const { CONFIG } = await import(pathToFileURL(join(root, 'src', 'config.js')).href);
const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(CONFIG.version || ''));
if (!m) throw new Error(`CONFIG.version "${CONFIG.version}" is not x.y.z`);
const code = Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
const gradleFile = join(android, 'app', 'build.gradle');
const gradle = readFileSync(gradleFile, 'utf8');
const next = gradle.replace(/versionCode \d+/, `versionCode ${code}`).replace(/versionName "[^"]*"/, `versionName "${CONFIG.version}"`);
if (next !== gradle) writeFileSync(gradleFile, next);
console.log(`versionName ${CONFIG.version}, versionCode ${code}`);

// 4. www/ + plugins into the native project
run(process.execPath, [join(root, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor'), 'sync', 'android']);
if (syncOnly) process.exit(0);

// 5. Gradle with the local JDK / SDK
const env = { ...process.env };
const jdk = join(homedir(), 'Android', 'jdk-21');
const sdk = join(homedir(), 'Android', 'sdk');
if (!env.JAVA_HOME && existsSync(jdk)) env.JAVA_HOME = jdk;
if (!env.ANDROID_HOME && existsSync(sdk)) env.ANDROID_HOME = sdk;
if (!env.JAVA_HOME) throw new Error('No JDK: set JAVA_HOME (JDK 21) – README „Android-App“');
if (!env.ANDROID_HOME) throw new Error('No Android SDK: set ANDROID_HOME – README „Android-App“');
const win = process.platform === 'win32';
const task = release ? 'bundleRelease' : 'assembleDebug';
// .bat files need a shell on Windows (Node refuses to spawn them directly); the full, quoted path –
// shells that skip the current directory in their command search (NoDefaultCurrentDirectoryInExePath)
// would not find a bare gradlew.bat
if (win) run(`"${join(android, 'gradlew.bat')}" ${task} --console=plain`, [], { cwd: android, env, shell: true });
else run(join(android, 'gradlew'), [task, '--console=plain'], { cwd: android, env });

const out = release
  ? join(android, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab')
  : join(android, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
console.log(existsSync(out) ? `\n${release ? 'Play bundle' : 'Debug APK'}: ${out}` : `\nBuild finished, but ${out} is missing`);
