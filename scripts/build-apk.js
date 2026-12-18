#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const androidDir = path.join(root, 'android');
const apkSource = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const releaseDir = path.join(root, 'release');
const apkTarget = path.join(releaseDir, 'local-p2p-call-release.apk');

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) {
    console.error(`\n"${command} ${args.join(' ')}" failed with exit code ${result.status ?? 'unknown'}.`);
    process.exit(result.status ?? 1);
  }
}

if (!fs.existsSync(androidDir)) {
  console.log('Native Android project not found. Generating it with expo prebuild...');
  run('npx', ['expo', 'prebuild', '--platform', 'android', '--no-install'], root);
}

const gradle = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
console.log('Building the release APK with Gradle (the first run downloads dependencies and can take a while)...');
run(gradle, ['assembleRelease'], androidDir);

if (!fs.existsSync(apkSource)) {
  console.error(`Build finished but the APK was not found at ${apkSource}`);
  process.exit(1);
}

fs.mkdirSync(releaseDir, { recursive: true });
fs.copyFileSync(apkSource, apkTarget);
console.log(`\nAPK ready: ${apkTarget}`);
