#!/usr/bin/env node
/**
 * Isolated npm tarball smoke test (issue #609 item #10).
 *
 * Packs `cli/` via `npm pack`, installs the resulting tarball into a fresh
 * temporary prefix, verifies `uipro --version` and `uipro init --ai codex`,
 * runs a real search through the installed Python script, and runs a command of
 * a global install in the shells assistants use.
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const CLI_DIR = resolve(__dirname, '..');
const IS_WINDOWS = process.platform === 'win32';

function fail(message, detail = '') {
  console.error(`Tarball smoke test failed: ${message}`);
  if (detail) {
    console.error(detail);
  }
  process.exit(1);
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf-8',
    shell: false,
    ...options,
  });
  if (result.error) {
    fail(`Failed to run ${command} ${args.join(' ')}`, result.error.message);
  }
  if (result.status !== 0) {
    fail(
      `${command} ${args.join(' ')} exited with status ${result.status}`,
      [result.stdout, result.stderr].filter(Boolean).join('\n').trim()
    );
  }
  return result;
}

function runNpm(args, options = {}) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && existsSync(npmExecPath) && npmExecPath.endsWith('.js')) {
    return runCommand(process.execPath, [npmExecPath, ...args], options);
  }
  if (IS_WINDOWS) {
    return runCommand(
      process.env.ComSpec || 'cmd.exe',
      ['/d', '/s', '/c', 'npm', ...args],
      options
    );
  }
  return runCommand('npm', args, options);
}

function envWithBinDir(binDir) {
  const env = { ...process.env };
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') || 'PATH';
  const existing = env[pathKey] || '';
  env[pathKey] = existing ? `${binDir}${delimiter}${existing}` : binDir;
  return env;
}

function findPython() {
  const candidates = IS_WINDOWS ? ['python', 'python3'] : ['python3', 'python'];
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['--version'], {
      encoding: 'utf-8',
      shell: false,
    });
    if (!probe.error && probe.status === 0) {
      return candidate;
    }
  }
  fail(`Could not find a working Python interpreter (tried: ${candidates.join(', ')})`);
}

function assertNonEmptyFile(filePath, label) {
  if (!existsSync(filePath)) {
    fail(`Expected ${label} at ${filePath}, but it does not exist.`);
  }
  const size = statSync(filePath).size;
  if (size <= 0) {
    fail(`Expected ${label} at ${filePath} to be non-empty.`);
  }
}

const distEntry = join(CLI_DIR, 'dist', 'index.js');
if (!existsSync(distEntry)) {
  fail(`Missing ${distEntry}. Run \`npm run build\` inside cli/ first.`);
}

const pkg = JSON.parse(readFileSync(join(CLI_DIR, 'package.json'), 'utf-8'));
const expectedVersion = String(pkg.version || '').trim();
if (!expectedVersion) {
  fail('cli/package.json does not declare a version.');
}

const pythonCmd = findPython();
const workRoot = mkdtempSync(join(tmpdir(), 'uipro-tarball-smoke-'));
const packDir = join(workRoot, 'pack');
const installDir = join(workRoot, 'install');
const projectDir = join(workRoot, 'project');

try {
  mkdirSync(packDir, { recursive: true });
  mkdirSync(installDir, { recursive: true });
  mkdirSync(projectDir, { recursive: true });

  console.log('1/5 Packing npm tarball...');
  runNpm(['pack', '--pack-destination', packDir], { cwd: CLI_DIR });
  const tarballs = readdirSync(packDir).filter((name) => name.endsWith('.tgz'));
  if (tarballs.length !== 1) {
    fail(`Expected exactly 1 tarball in ${packDir}, found ${tarballs.length}.`);
  }
  const tarballPath = join(packDir, tarballs[0]);

  console.log(`2/5 Installing ${tarballs[0]} into isolated prefix...`);
  runNpm(['install', '--no-audit', '--no-fund', '--prefix', installDir, tarballPath], {
    cwd: workRoot,
  });

  const binDir = join(installDir, 'node_modules', '.bin');
  const uiproPath = join(binDir, IS_WINDOWS ? 'uipro.cmd' : 'uipro');
  assertNonEmptyFile(uiproPath, 'installed uipro binary');
  const isolatedEnv = envWithBinDir(binDir);

  const runUipro = (args, env = isolatedEnv) =>
    IS_WINDOWS
      ? runCommand(
          process.env.ComSpec || 'cmd.exe',
          ['/d', '/s', '/c', 'uipro', ...args],
          { cwd: projectDir, env }
        )
      : runCommand(uiproPath, args, { cwd: projectDir, env });

  console.log('3/5 Running uipro --version and uipro init --ai codex...');
  const versionResult = runUipro(['--version']);
  const reportedVersion = versionResult.stdout.trim();
  if (reportedVersion !== expectedVersion) {
    fail(`Expected uipro --version to print "${expectedVersion}", got "${reportedVersion}".`);
  }

  runUipro(['init', '--ai', 'codex']);

  const skillRoot = join(projectDir, '.agents', 'skills', 'ui-ux-pro-max');
  const skillFile = join(skillRoot, 'SKILL.md');
  const searchScript = join(skillRoot, 'scripts', 'search.py');
  assertNonEmptyFile(skillFile, 'installed Codex SKILL.md');
  assertNonEmptyFile(searchScript, 'installed search.py');
  assertNonEmptyFile(join(skillRoot, 'scripts', 'core.py'), 'installed core.py');
  assertNonEmptyFile(join(skillRoot, 'scripts', 'design_system.py'), 'installed design_system.py');
  assertNonEmptyFile(join(skillRoot, 'scripts', 'preview.py'), 'installed preview.py');
  assertNonEmptyFile(join(skillRoot, 'data', 'products.csv'), 'installed products.csv');
  assertNonEmptyFile(join(skillRoot, 'data', 'styles.csv'), 'installed styles.csv');

  console.log('4/5 Running search via installed Python script...');
  const searchResult = runCommand(
    pythonCmd,
    [searchScript, 'analytics dashboard', '--domain', 'product', '--json'],
    { cwd: projectDir }
  );

  let payload;
  try {
    payload = JSON.parse(searchResult.stdout);
  } catch (error) {
    fail('Installed search.py did not return valid JSON.', `${error.message}\n${searchResult.stdout}`);
  }
  if (!Array.isArray(payload.results) || payload.results.length === 0) {
    fail('Installed search.py returned zero product results for "analytics dashboard".', searchResult.stdout);
  }

  console.log('5/5 Running a documented search command of a global install...');
  // The space is deliberate: Windows user names often contain one.
  const homeDir = join(workRoot, 'Jane Doe');
  mkdirSync(homeDir);
  const globalEnv = { ...isolatedEnv, HOME: homeDir, USERPROFILE: homeDir };
  runUipro(['init', '--ai', 'codex', '--global'], globalEnv);

  const globalSkillFile = join(homeDir, '.agents', 'skills', 'ui-ux-pro-max', 'SKILL.md');
  assertNonEmptyFile(globalSkillFile, 'globally installed Codex SKILL.md');
  const documented = readFileSync(globalSkillFile, 'utf-8').match(/^python3 (.+ --domain style)$/m);
  if (!documented) {
    fail('Globally installed SKILL.md has no "--domain style" search command.');
  }
  for (const shell of IS_WINDOWS ? ['cmd.exe', 'powershell.exe'] : ['/bin/sh']) {
    runCommand(`${pythonCmd} ${documented[1]}`, [], { cwd: projectDir, env: globalEnv, shell });
  }

  console.log(
    `Tarball smoke test passed (v${reportedVersion}, ${payload.results.length} product results).`
  );
} finally {
  rmSync(workRoot, { recursive: true, force: true });
}
