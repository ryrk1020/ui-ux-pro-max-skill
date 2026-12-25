import { expect, test } from '@playwright/test';
import { loadPlatformConfig, renderSkillFile } from '../../src/utils/template.js';

const cases = [
  ['claude', '.claude/skills/ui-ux-pro-max/scripts/search.py'],
  ['codex', '.agents/skills/ui-ux-pro-max/scripts/search.py'],
  ['kiro', '.kiro/steering/ui-ux-pro-max/scripts/search.py'],
  ['droid', '.factory/skills/ui-ux-pro-max/scripts/search.py'],
  ['zcode', '.zcode/skills/ui-ux-pro-max/scripts/search.py'],
  ['kimi', '.kimi-code/skills/ui-ux-pro-max/scripts/search.py'],
  ['minimax', '.minimax/skills/ui-ux-pro-max/scripts/search.py'],
  ['amazonq', '.amazonq/skills/ui-ux-pro-max/scripts/search.py'],
  ['openclaw', '.agents/skills/ui-ux-pro-max/scripts/search.py'],
] as const;
const SEARCH_COMMAND_COUNT = 23;

function extractSearchScriptPaths(content: string): string[] {
  return [...content.matchAll(/^python3\s+("[^"]*search\.py"|\S*search\.py)(?=\s)/gm)].map(match => match[1]);
}

// Global paths depend on the operating system: the tests expect the macOS and
// Linux form unless they switch to win32.
const { platform: realPlatform, env: { HOME, USERPROFILE } } = process;

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform });
}

test.beforeEach(() => setPlatform('linux'));

test.afterEach(() => {
  setPlatform(realPlatform);
  for (const [key, value] of Object.entries({ HOME, USERPROFILE })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

for (const [platform, localPath] of cases) {
  test(`${platform} renders project-root and global script paths`, async () => {
    const config = await loadPlatformConfig(platform);

    const localContent = await renderSkillFile(config);
    const localPaths = extractSearchScriptPaths(localContent);
    expect(localPaths).toHaveLength(SEARCH_COMMAND_COUNT);
    expect(new Set(localPaths)).toEqual(new Set([localPath]));
    expect(localContent).not.toContain('{{SCRIPT_PATH}}');

    const globalContent = await renderSkillFile(config, true);
    const globalPaths = extractSearchScriptPaths(globalContent);
    expect(globalPaths).toHaveLength(SEARCH_COMMAND_COUNT);
    expect(new Set(globalPaths)).toEqual(new Set([`~/${localPath}`]));
    expect(globalContent).not.toContain('{{SCRIPT_PATH}}');
  });
}

for (const [platform, globalPath] of [
  ['gemini', '.gemini/skills/ui-ux-pro-max/scripts/search.py'],
  ['copilot', '.copilot/skills/ui-ux-pro-max/scripts/search.py'],
  ['amazonq', '.amazonq/skills/ui-ux-pro-max/scripts/search.py'],
] as const) {
  test(`${platform} renders the quoted home folder instead of ~ in global paths on Windows`, async () => {
    setPlatform('win32');
    // os.homedir() reads HOME on POSIX and USERPROFILE on Windows. `$&` would
    // insert the placeholder again if it reached String.replace() as a pattern.
    process.env.HOME = process.env.USERPROFILE = 'C:\\Users\\Zoë $& Doe';
    const config = await loadPlatformConfig(platform);

    const globalPaths = extractSearchScriptPaths(await renderSkillFile(config, true));
    expect(globalPaths).toHaveLength(SEARCH_COMMAND_COUNT);
    expect(new Set(globalPaths)).toEqual(new Set([`"C:/Users/Zoë $& Doe/${globalPath}"`]));

    const localPaths = extractSearchScriptPaths(await renderSkillFile(config));
    expect(localPaths).toHaveLength(SEARCH_COMMAND_COUNT);
    expect(new Set(localPaths)).toEqual(
      new Set([`${config.folderStructure.root}/${config.scriptPath}`])
    );
  });
}

test('autoclaw renders workspace skills locally and ~/.openclaw-autoclaw/skills globally', async () => {
  const config = await loadPlatformConfig('autoclaw');

  const localPaths = extractSearchScriptPaths(await renderSkillFile(config));
  expect(localPaths).toHaveLength(SEARCH_COMMAND_COUNT);
  expect(new Set(localPaths)).toEqual(new Set(['skills/ui-ux-pro-max/scripts/search.py']));
  expect(await renderSkillFile(config)).not.toContain('{{SCRIPT_PATH}}');

  const globalPaths = extractSearchScriptPaths(await renderSkillFile(config, true));
  expect(globalPaths).toHaveLength(SEARCH_COMMAND_COUNT);
  expect(new Set(globalPaths)).toEqual(
    new Set(['~/.openclaw-autoclaw/skills/ui-ux-pro-max/scripts/search.py'])
  );
  expect(await renderSkillFile(config, true)).not.toContain('{{SCRIPT_PATH}}');
});

test('copilot renders .github/skills paths locally and ~/.copilot/skills globally', async () => {
  const config = await loadPlatformConfig('copilot');

  const localPaths = extractSearchScriptPaths(await renderSkillFile(config));
  expect(localPaths).toHaveLength(SEARCH_COMMAND_COUNT);
  expect(new Set(localPaths)).toEqual(new Set(['.github/skills/ui-ux-pro-max/scripts/search.py']));

  const globalPaths = extractSearchScriptPaths(await renderSkillFile(config, true));
  expect(globalPaths).toHaveLength(SEARCH_COMMAND_COUNT);
  expect(new Set(globalPaths)).toEqual(new Set(['~/.copilot/skills/ui-ux-pro-max/scripts/search.py']));
});
