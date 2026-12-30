// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const css = readFileSync('src/index.css', 'utf8');
const colour = (name: string): string => {
  const m = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`--color-${name} is not defined`);
  return m[1]!.toLowerCase();
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

test('the theme colours are the approved palette', () => {
  expect({
    page: colour('page'),
    card: colour('card'),
    raised: colour('raised'),
    line: colour('line'),
    'line-strong': colour('line-strong'),
    fg: colour('fg'),
    muted: colour('muted'),
    faint: colour('faint'),
    hint: colour('hint'),
    accent: colour('accent'),
    'accent-soft': colour('accent-soft'),
    'on-accent': colour('on-accent'),
    warn: colour('warn'),
    danger: colour('danger'),
    good: colour('good'),
  }).toEqual({
    page: '#18181b',
    card: '#27272a',
    raised: '#3f3f46',
    line: '#3f3f46',
    'line-strong': '#52525b',
    fg: '#f4f4f5',
    muted: '#a1a1aa',
    faint: '#71717a',
    hint: '#adadb5',
    accent: '#3b82f6',
    'accent-soft': '#60a5fa',
    'on-accent': '#09090b',
    warn: '#fbbf24',
    danger: '#f87171',
    good: '#4ade80',
  });
  expect(css).toMatch(/color-scheme:\s*dark/);
});

test('text is readable on the dark cards and on the blue buttons', () => {
  const card = colour('card');
  expect(contrast(colour('fg'), card)).toBeGreaterThanOrEqual(7);
  expect(contrast(colour('muted'), card)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colour('on-accent'), colour('accent'))).toBeGreaterThanOrEqual(4.5);
  for (const role of ['warn', 'danger', 'good', 'accent-soft']) expect(contrast(colour(role), card)).toBeGreaterThanOrEqual(4.5);
});

test("the iPhone's status bar, launch colour and icon are dark", () => {
  const html = readFileSync('index.html', 'utf8');
  expect(html).toContain('<meta name="theme-color" content="#18181b" />');
  expect(html).toContain('<meta name="apple-mobile-web-app-status-bar-style" content="black" />');
  const config = readFileSync('vite.config.ts', 'utf8');
  expect(config).toContain("background_color: '#18181b'");
  expect(config).toContain("theme_color: '#18181b'");
  const icon = readFileSync('public/icon.svg', 'utf8');
  expect(icon).toContain('#18181b');
  expect(icon).toContain('#3b82f6');
});

test('the hints inside empty boxes are readable', () => {
  const styles = readFileSync('src/ui/styles.ts', 'utf8');
  const box = /export const input =\s*'([^']*)'/.exec(styles)?.[1] ?? '';
  const hint = /\bplaceholder:text-([a-z-]+)\b/.exec(box)?.[1];
  const bg = /\bbg-([a-z-]+)\b/.exec(box)?.[1];
  expect(contrast(colour(hint!), colour(bg!))).toBeGreaterThanOrEqual(4.5);
  // The note box is a tint of the warning colour over the card, and its hint a paler tint of the same.
  const over = (top: string, base: string, alpha: number) =>
    `#${[1, 3, 5].map((i) => Math.round(parseInt(top.slice(i, i + 2), 16) * alpha + parseInt(base.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
  const note = readFileSync('src/ui/screens/WorkoutScreen.tsx', 'utf8');
  const tint = Number(/\bbg-warn\/(\d+)\b/.exec(note)?.[1]) / 100;
  const noteHint = Number(/\bplaceholder:text-warn\/(\d+)\b/.exec(note)?.[1]) / 100;
  const noteBg = over(colour('warn'), colour('card'), tint);
  expect(contrast(over(colour('warn'), noteBg, noteHint), noteBg)).toBeGreaterThanOrEqual(4.5);
});

test('no screen uses the light palette', () => {
  // The camera view keeps its black and white (text over the video); nothing else is exempt.
  const cameraOnly = /^(?:bg|text|ring|border)-(?:black|white)(?:\/\d+)?$/;
  const camera = 'src/ui/screens/ScanScreen.tsx';
  const light = /\b(?:bg|text|ring|border|divide|fill|stroke|accent|placeholder|from|to)-(?:white|black|zinc|emerald|green|amber|red|sky|gray|slate|neutral)(?:-\d+)?\b/g;
  const hits: string[] = [];
  for (const file of readdirSync('src', { recursive: true, withFileTypes: false }) as string[]) {
    const path = `src/${file}`;
    if (!/\.(ts|tsx)$/.test(path) || /\.test\./.test(path)) continue;
    readFileSync(path, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const m of line.matchAll(light)) if (!(path === camera && cameraOnly.test(m[0]))) hits.push(`${path}:${i + 1} ${m[0]}`);
      });
  }
  expect(hits).toEqual([]);
});

test('delete buttons are readable on the background they sit on', () => {
  const styles = readFileSync('src/ui/styles.ts', 'utf8');
  const danger = /export const btnDanger = `\$\{btn\} ([^`]*)`/.exec(styles)?.[1] ?? '';
  const bg = /\bbg-([a-z-]+)\b/.exec(danger)?.[1] ?? 'card';
  const text = /\btext-([a-z-]+)\b/.exec(danger)?.[1];
  expect(text).toBe('danger');
  expect(contrast(colour(text!), colour(bg))).toBeGreaterThanOrEqual(4.5);
});

test('the "left after this" line is not in the success green', () => {
  const preview = readFileSync('src/ui/components/NutrientPreview.tsx', 'utf8');
  const line = preview.split('\n').find((l) => l.includes('{left}'))!;
  expect(line).not.toMatch(/\btext-good\b/);
});

test('every dropdown uses the shared select box, so it matches the text and date boxes on iPhone', () => {
  const styles = readFileSync('src/ui/styles.ts', 'utf8');
  expect(styles).toMatch(/export const select = `\$\{input\} [^`]*\bappearance-none\b[^`]*`/);
  const offenders: string[] = [];
  for (const file of readdirSync('src', { recursive: true, withFileTypes: false }) as string[]) {
    const path = `src/${file}`;
    if (!/\.tsx$/.test(path) || /\.test\./.test(path)) continue;
    const text = readFileSync(path, 'utf8');
    for (const m of text.matchAll(/<select\b[^>]*?className=\{([^}]+)\}/gs)) if (m[1]!.trim() !== 'select') offenders.push(`${path}: className={${m[1]}}`);
  }
  expect(offenders).toEqual([]);
});

test('no screen pins a bar to the top or bottom of the display', () => {
  // iOS 26 can leave pinned (fixed or sticky) bars drawn in one place but tappable in another after
  // the keyboard closes, so Done and Back stop working. The confirmation pop-up covers the whole
  // display, so it can stay fixed.
  const pinned = /className=[^\n]*\b(sticky|fixed)\b/;
  const hits: string[] = [];
  for (const file of readdirSync('src/ui', { recursive: true, withFileTypes: false }) as string[]) {
    const path = `src/ui/${file}`;
    if (!/\.tsx$/.test(path) || /\.test\./.test(path) || path.endsWith('ConfirmDialog.tsx')) continue;
    readFileSync(path, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (pinned.test(line)) hits.push(`${path}:${i + 1}`);
      });
  }
  expect(hits).toEqual([]);
});

test('every screen is exactly the display height, with only its middle scrolling', () => {
  const ui = readFileSync('src/ui/components/ui.tsx', 'utf8');
  expect(ui).toMatch(/export function ScreenFrame/);
  expect(ui).toMatch(/className="[^"]*\bh-dvh\b/);
  expect(ui).toMatch(/<main\s+className=\{?[`"][^`"]*\boverflow-y-auto\b/);
  // Hidden or overlaid parts (e.g. the backup file box) stay inside the scrolling middle, so they
  // can't make the page itself taller than the display.
  expect(ui).toMatch(/<main\s+className=\{?[`"][^`"]*\brelative\b/);
  for (const path of ['src/ui/screens/HomeScreen.tsx', 'src/ui/screens/TodayScreen.tsx']) {
    const text = readFileSync(path, 'utf8');
    expect(text, path).toContain('<ScreenFrame');
    expect(text, path).not.toContain('min-h-dvh');
  }
});
