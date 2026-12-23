import { test, expect, type TestInfo } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../stack/scripts/design-audit.mjs');

/** Runs stack/scripts/design-audit.mjs on a page with the given body and returns its contrast messages. */
function contrastFindings(testInfo: TestInfo, body: string): string[] {
  const dir = testInfo.outputPath();
  mkdirSync(dir, { recursive: true });
  // Run a copy from below cli/, so that its "playwright" import resolves to cli/node_modules.
  const script = path.join(dir, 'design-audit.mjs');
  copyFileSync(SCRIPT, script);
  const page = path.join(dir, 'page.html');
  writeFileSync(page, `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>Page</title></head><body style="background:#fff"><h1>Page</h1>${body}</body></html>`);
  execFileSync(process.execPath, [script, '--file', page, '--out', path.join(dir, 'audit')], { stdio: 'pipe' });
  const { findings } = JSON.parse(readFileSync(path.join(dir, 'audit', 'report.json'), 'utf8'));
  return findings.filter((f: { check: string }) => f.check === 'contrast').map((f: { message: string }) => f.message);
}

test.describe('design audit contrast check', () => {
  // One audit loads the page at six viewports, which takes about 10 seconds.
  test.setTimeout(60_000);

  test('accepts readable text on oklch and translucent backgrounds', async ({}, testInfo) => {
    expect(contrastFindings(testInfo, `
      <p style="color:#333">Dark gray on white</p>
      <p style="color:#fff;background:oklch(48.8% .243 264.376)">White on blue</p>
      <p style="color:#1d4ed8;background:rgb(37 99 235 / .1)">Blue on a blue tint</p>
      <div style="background:oklch(21% .034 264.665)"><p style="color:#fff;background:rgb(255 255 255 / .1)">White on a dark card</p></div>
      <p style="color:transparent;background:linear-gradient(90deg,#1d4ed8,#7e22ce) text">Gradient text</p>
      <p style="color:oklch(0% 0 0 / 0);background:linear-gradient(90deg,#1d4ed8,#7e22ce) text">Gradient text, oklch</p>
    `)).toEqual([]);
  });

  test('reports unreadable oklch and translucent text', async ({}, testInfo) => {
    // Four paragraphs are too pale; the heading is not.
    expect(contrastFindings(testInfo, `
      <p style="color:#aaa">Light gray on white</p>
      <p style="color:oklch(87.2% .01 258.338)">Pale gray on white</p>
      <p style="color:rgb(17 24 39 / .4)">Faded text on white</p>
      <div style="background:#111827"><p style="color:rgb(255 255 255 / .3)">Faded text on a dark section</p></div>
    `)).toEqual(['~4/5 sampled text nodes below WCAG AA contrast (approximate).']);
  });
});
