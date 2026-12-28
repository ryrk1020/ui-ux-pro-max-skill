import { expect, test } from '@playwright/test';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import prompts from 'prompts';
import { initCommand } from '../../src/commands/init.js';
import { uninstallCommand } from '../../src/commands/uninstall.js';
import { updateCommand } from '../../src/commands/update.js';
import type { AIType } from '../../src/types/index.js';
import { generatePlatformFiles } from '../../src/utils/template.js';

// Assistants read personal skills from the home directory, so init, update and
// uninstall work there as with --global.

const SEARCH = 'skills/ui-ux-pro-max/scripts/search.py';
const ENV_KEYS = ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME'];
const savedEnv = ENV_KEYS.map(key => [key, process.env[key]] as const);
const savedCwd = process.cwd();
let home: string;

function setHome(dir: string): void {
  process.env.HOME = process.env.USERPROFILE = dir;
}

/** The commands in an installed SKILL.md that run the search script. */
async function searchCommands(root: string): Promise<string[]> {
  const content = await readFile(join(root, 'skills', 'ui-ux-pro-max', 'SKILL.md'), 'utf-8');
  return content.match(/python3 \S+\/scripts\/search\.py/g) ?? [];
}

async function filesInHome(): Promise<string[]> {
  const entries = await readdir(home, { recursive: true, withFileTypes: true });
  return entries.filter(entry => !entry.isDirectory()).map(entry => entry.name);
}

test.beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'uipro-home-'));
  setHome(home);
  delete process.env.XDG_CONFIG_HOME;
  process.chdir(home);
  prompts.override({ confirmed: true });
});

test.afterEach(async () => {
  prompts.override({});
  process.chdir(savedCwd);
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await rm(`${home}-link`, { force: true });
  await rm(home, { recursive: true, force: true });
});

for (const [ai, root] of [
  ['claude', '.claude'],
  ['copilot', '.copilot'],
  ['opencode', '.config/opencode'],
] as [AIType, string][]) {
  test(`init --ai ${ai} in the home directory installs globally`, async () => {
    await initCommand({ ai });

    expect(new Set(await searchCommands(root))).toEqual(new Set([`python3 ~/${root}/${SEARCH}`]));
    expect(await readdir(home)).toEqual([root.split('/')[0]]);
  });
}

test('init recognizes a symlinked home directory', async () => {
  await symlink(home, `${home}-link`, 'junction');
  setHome(`${home}-link`);

  await initCommand({ ai: 'claude' });

  expect(await searchCommands('.claude')).toContain(`python3 ~/.claude/${SEARCH}`);
});

test('update --ai keeps a global install global in the home directory', async () => {
  await generatePlatformFiles(home, 'claude', true);
  const installed = await searchCommands('.claude');

  await updateCommand({ ai: 'claude' }, {
    getPackageVersion: async () => '2.5.0',
    getLatestRelease: async () => ({
      tag_name: 'v2.5.0',
      name: '2.5.0',
      published_at: '',
      html_url: '',
      assets: [],
    }),
  });

  expect(installed).toContain(`python3 ~/.claude/${SEARCH}`);
  expect(await searchCommands('.claude')).toEqual(installed);
});

for (const ai of ['claude', 'copilot', 'autoclaw'] as const) {
  // Before, init put the project folders (.github/, skills/) in the home directory.
  for (const isGlobal of [true, false]) {
    test(`uninstall --ai ${ai} in the home directory removes ${isGlobal ? 'a global' : 'an earlier project-style'} install`, async () => {
      await generatePlatformFiles(home, ai, isGlobal);
      expect(await filesInHome()).not.toEqual([]);

      await uninstallCommand({ ai });

      expect(await filesInHome()).toEqual([]);
    });
  }
}

for (const where of ['a project in the home directory', 'a project when the home directory does not exist']) {
  test(`init and uninstall stay local in ${where}`, async () => {
    await generatePlatformFiles(home, 'claude', true);
    const project = join(home, 'app');
    await mkdir(project);
    process.chdir(project);
    if (where.includes('does not exist')) setHome(join(home, 'missing'));

    await initCommand({ ai: 'claude' });
    expect(new Set(await searchCommands('.claude'))).toEqual(new Set([`python3 .claude/${SEARCH}`]));

    await uninstallCommand({ ai: 'claude' });
    expect(await readdir(join('.claude', 'skills'))).toEqual([]);
    expect(await searchCommands(join(home, '.claude'))).toContain(`python3 ~/.claude/${SEARCH}`);
  });
}
