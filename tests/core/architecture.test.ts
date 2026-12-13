import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '../..');
const CORE_DIR = resolve(REPO_ROOT, 'src/core');

function collectTsFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

function extractImportSpecifiers(source: string): string[] {
  const cleaned = stripComments(source);
  const specifiers: string[] = [];
  const staticRe = /(?:^|\s)(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/gm;
  const dynamicRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  const requireRe = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

  for (const re of [staticRe, dynamicRe, requireRe]) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(cleaned)) !== null) {
      if (match[1] !== undefined) {
        specifiers.push(match[1]);
      }
    }
  }
  return specifiers;
}

const FORBIDDEN_GLOBALS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'AudioContext',
  'HTMLCanvasElement',
  'CanvasRenderingContext2D',
  'requestAnimationFrame',
] as const;

const REQUIRED_IDEA_CONFIGS = [
  'Dev_Server.xml',
  'Tests_Vitest.xml',
  'Verify_All.xml',
  'Booth_Preview.xml',
  'Debug_Chrome.xml',
] as const;

describe('src/core headless architecture boundary', () => {
  it('keeps every import specifier in src/core/ strictly within src/core/', () => {
    const coreFiles = collectTsFiles(CORE_DIR);
    expect(coreFiles.length).toBeGreaterThan(0);

    for (const filePath of coreFiles) {
      const source = readFileSync(filePath, 'utf8');
      const specifiers = extractImportSpecifiers(source);

      for (const specifier of specifiers) {
        expect(
          specifier.startsWith('./') || specifier.startsWith('../'),
          `${relative(REPO_ROOT, filePath)} has non-relative import "${specifier}"`,
        ).toBe(true);

        const resolvedTarget = resolve(dirname(filePath), specifier);
        const relToCore = relative(CORE_DIR, resolvedTarget);
        expect(
          relToCore !== '' && !relToCore.startsWith('..'),
          `${relative(REPO_ROOT, filePath)} imports "${specifier}" outside src/core/`,
        ).toBe(true);
      }
    }
  });

  it('forbids browser globals and Math.random inside src/core/', () => {
    const coreFiles = collectTsFiles(CORE_DIR);
    expect(coreFiles.length).toBeGreaterThan(0);

    for (const filePath of coreFiles) {
      const cleaned = stripComments(readFileSync(filePath, 'utf8'));
      for (const globalName of FORBIDDEN_GLOBALS) {
        const pattern = new RegExp(`\\b${globalName}\\b`);
        expect(
          pattern.test(cleaned),
          `${relative(REPO_ROOT, filePath)} references forbidden global "${globalName}"`,
        ).toBe(false);
      }
      expect(
        /\bMath\s*\.\s*random\b/.test(cleaned),
        `${relative(REPO_ROOT, filePath)} references forbidden non-deterministic "Math.random"`,
      ).toBe(false);
    }
  });

  it('configures tsconfig.core.json with ES2022 and without DOM lib', () => {
    const tsconfigCorePath = resolve(REPO_ROOT, 'tsconfig.core.json');
    expect(existsSync(tsconfigCorePath)).toBe(true);

    const parsed = JSON.parse(readFileSync(tsconfigCorePath, 'utf8')) as {
      compilerOptions?: { lib?: string[] };
    };
    const lib = parsed.compilerOptions?.lib ?? [];
    expect(lib).toContain('ES2022');
    expect(lib).not.toContain('DOM');
    expect(lib).not.toContain('DOM.Iterable');
  });

  it('provides all 5 required WebStorm .idea/runConfigurations/*.xml files', () => {
    for (const filename of REQUIRED_IDEA_CONFIGS) {
      const configPath = resolve(REPO_ROOT, '.idea/runConfigurations', filename);
      expect(existsSync(configPath), `Missing ${filename}`).toBe(true);

      const content = readFileSync(configPath, 'utf8').trim();
      expect(content.length, `${filename} must not be empty`).toBeGreaterThan(0);
      expect(content).toContain('<component name="ProjectRunConfigurationManager">');
      expect(content).toContain('</component>');
      expect(content).toContain('<configuration ');
    }
  });
});
