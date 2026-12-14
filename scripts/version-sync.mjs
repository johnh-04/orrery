#!/usr/bin/env node
/**
 * Propagates the single version in the root package.json to every build:
 *   packages/core, apps/desktop (Electron / electron-builder), apps/mobile,
 *   Android  versionName / versionCode       (apps/mobile/android/app/build.gradle)
 *   iOS      MARKETING_VERSION / CURRENT_PROJECT_VERSION  (→ CFBundleShortVersionString / CFBundleVersion)
 *
 * versionCode / build number = major·10000 + minor·100 + patch, unless BUILD_NUMBER is set
 * (CI can pass its run number so that every TestFlight / Play upload is unique).
 *
 *   npm run version:sync            # write
 *   npm run version:sync -- --check # exit 1 if anything is out of sync (used in CI)
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const version = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
if (!m) throw new Error(`Unsupported version "${version}" (expected MAJOR.MINOR.PATCH)`);
const code =
  Number(process.env.BUILD_NUMBER) || Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);

let drift = 0;
function edit(rel, fn) {
  const file = resolve(root, rel);
  if (!existsSync(file)) return console.log(`skip ${rel} (not found)`);
  const before = readFileSync(file, 'utf8');
  const after = fn(before);
  if (after === before) return;
  drift++;
  if (check) console.log(`out of sync: ${rel}`);
  else {
    writeFileSync(file, after);
    console.log(`updated ${rel}`);
  }
}

for (const rel of [
  'packages/core/package.json',
  'apps/desktop/package.json',
  'apps/mobile/package.json',
])
  edit(rel, (s) => s.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`));

edit('apps/mobile/android/app/build.gradle', (s) =>
  s
    .replace(/versionCode\s+\d+/, `versionCode ${code}`)
    .replace(/versionName\s+"[^"]*"/, `versionName "${version}"`),
);

edit('apps/mobile/ios/App/App.xcodeproj/project.pbxproj', (s) =>
  s
    .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`)
    .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${code};`),
);

if (check && drift) {
  console.error(`${drift} file(s) not at version ${version}. Run: npm run version:sync`);
  process.exit(1);
}
console.log(`version ${version} (build ${code})${check ? ' — in sync' : ''}`);
