// Builds the Android app (Capacitor) from the current game:
//   node tools/build-android.mjs            ->  debug APK  android/app/build/outputs/apk/debug/app-debug.apk
//   node tools/build-android.mjs --release  ->  Play bundle android/app/build/outputs/bundle/release/app-release.aab
//   node tools/build-android.mjs --sync     ->  only www/ + native project, no Gradle (e.g. for Android Studio)
// Steps: build:www (www/ = the game without tools/tests/docs) → esbuild bundles src/native/plugins.js
// into www/ (the plugins' bare imports only resolve here) → versionName / versionCode in
// android/app/build.gradle from CONFIG.version → npx cap sync android → Gradle.
// Java and the Android SDK: JAVA_HOME / ANDROID_HOME, else %USERPROFILE%\Android\jdk-21 and
// %USERPROFILE%\Android\sdk (README „Android-App“). --release signs with the upload key
// %USERPROFILE%\keys\void-runners\upload.jks: the script asks for its password (typed hidden, handed to
// Gradle only through the environment of that one build, never written anywhere) and checks the
// signature of the bundle afterwards. Without the key the bundle stays unsigned.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const android = join(root, 'android');
const release = process.argv.includes('--release');
const syncOnly = process.argv.includes('--sync');

/** Reads a line from the terminal without echoing it – one * per typed character (the upload key's password). */
function askHidden(question) {
  const input = process.stdin;
  if (!input.isTTY) throw new Error('The release build asks for the upload key password: run it in a terminal (npm run build:android:release).');
  process.stdout.write(question);
  return new Promise((resolveAnswer) => {
    let value = '';
    const done = () => {
      input.setRawMode(false);
      input.pause();
      input.removeListener('data', onData);
      process.stdout.write('\n');
    };
    const onData = (chunk) => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') {
          done();
          resolveAnswer(value);
          return;
        }
        if (c === '\u0003') {
          done();
          process.exit(130); // Ctrl-C
        }
        if (c === '\u007f' || c === '\b') {
          if (value) process.stdout.write('\b \b');
          value = value.slice(0, -1);
        } else if (c >= ' ') {
          value += c;
          process.stdout.write('*'); // visible progress, never the character itself
        }
      }
    };
    input.setEncoding('utf8');
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    console.error(`${cmd} failed (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}

// 0. a release build asks for the upload key's password first – the rest then runs on its own
const env = { ...process.env };
const keyDir = join(homedir(), 'keys', 'void-runners');
const uploadKey = join(keyDir, 'upload.jks');
if (release && !syncOnly) {
  if (!existsSync(uploadKey)) console.warn(`\nNo upload key at ${uploadKey}: the bundle stays UNSIGNED (README „Upload-Schlüssel“).\n`);
  else if (!env.VR_KEYSTORE_PASSWORD && !existsSync(join(keyDir, 'keystore.properties'))) {
    env.VR_KEYSTORE_PASSWORD = await askHidden('Passwort des Upload-Schlüssels eintippen, dann Enter (es erscheinen nur Sternchen): ');
    if (!env.VR_KEYSTORE_PASSWORD) throw new Error('No password entered');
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

// The Play Console rejects an unsigned bundle: say plainly whether this one carries the upload key.
if (release && existsSync(out)) {
  const jarsigner = join(env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'jarsigner.exe' : 'jarsigner');
  const v = spawnSync(jarsigner, ['-verify', out], { encoding: 'utf8' });
  const text = `${v.stdout || ''}${v.stderr || ''}`;
  // English „jar verified.“, German „JAR-Datei verifiziert.“ – an unsigned bundle says „unsigned“ / „nicht signiert“
  if (v.status === 0 && /verified|verifiziert/i.test(text) && !/unsigned|nicht signiert/i.test(text)) {
    const keytool = join(env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
    const c = spawnSync(keytool, ['-printcert', '-jarfile', out], { encoding: 'utf8' });
    const cn = /CN=([^,\n]+)/.exec(`${c.stdout || ''}`);
    console.log(`Signiert mit dem Upload-Schlüssel${cn ? ` (${cn[1].trim()})` : ''} – bereit für die Play Console.`);
  } else console.warn('NICHT signiert – die Play Console nimmt dieses Bundle nicht an.');
}
