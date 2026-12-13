import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import ts from 'typescript';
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

function parseCoreSource(filePath: string): ts.SourceFile {
  const source = readFileSync(filePath, 'utf8');
  return ts.createSourceFile(filePath, source, ts.ScriptTarget.ES2022, true);
}

function collectImportSpecifiers(sourceFile: ts.SourceFile): string[] {
  const specifiers: string[] = [];

  function visit(node: ts.Node): void {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments.length > 0 &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return specifiers;
}

function collectForbiddenReferences(sourceFile: ts.SourceFile): string[] {
  const violations: string[] = [];

  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node) && FORBIDDEN_GLOBALS.has(node.text)) {
      const parent = node.parent;
      const isPropertyName =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isPropertySignature(parent) && parent.name === node);

      if (!isPropertyName) {
        violations.push(node.text);
      }
    } else if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'Math' &&
      node.name.text === 'random'
    ) {
      violations.push('Math.random');
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return violations;
}

function isWellFormedXml(xml: string): boolean {
  const trimmed = xml.trim();
  if (trimmed.length === 0) {
    return false;
  }

  const withoutDecl = trimmed.replace(/^<\?xml[^?]*\?>\s*/, '');
  const stack: string[] = [];
  const tagRe = /<\/?([A-Za-z_][\w:.-]*)(?:\s+[^<>]*?)?\s*(\/?)>/g;
  let lastIndex = 0;
  let rootSeen = false;
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(withoutDecl)) !== null) {
    const between = withoutDecl.slice(lastIndex, match.index);
    if (between.includes('<') || between.includes('>')) {
      return false;
    }
    if (stack.length === 0 && between.trim().length > 0) {
      return false;
    }

    const fullTag = match[0];
    const tagName = match[1];
    const selfClosing = match[2] === '/';
    const isClosing = fullTag.startsWith('</');

    if (!tagName) {
      return false;
    }

    if (isClosing) {
      const top = stack.pop();
      if (top !== tagName) {
        return false;
      }
    } else {
      if (stack.length === 0) {
        if (rootSeen) {
          return false;
        }
        rootSeen = true;
      }
      if (!selfClosing) {
        stack.push(tagName);
      }
    }

    lastIndex = tagRe.lastIndex;
  }

  return rootSeen && stack.length === 0 && withoutDecl.slice(lastIndex).trim().length === 0;
}

const FORBIDDEN_GLOBALS = new Set([
  'window',
  'document',
  'navigator',
  'localStorage',
  'AudioContext',
  'HTMLCanvasElement',
  'CanvasRenderingContext2D',
  'requestAnimationFrame',
]);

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
      const sourceFile = parseCoreSource(filePath);
      const specifiers = collectImportSpecifiers(sourceFile);

      for (const specifier of specifiers) {
        expect(
          specifier.startsWith('./') || specifier.startsWith('../'),
          `${relative(REPO_ROOT, filePath)} has non-relative import "${specifier}"`,
        ).toBe(true);

        const resolvedTarget = resolve(dirname(filePath), specifier);
        const relToCore = relative(CORE_DIR, resolvedTarget);
        expect(
          !relToCore.startsWith('..') && !isAbsolute(relToCore),
          `${relative(REPO_ROOT, filePath)} imports "${specifier}" outside src/core/`,
        ).toBe(true);
      }
    }
  });

  it('forbids browser globals and Math.random inside src/core/', () => {
    const coreFiles = collectTsFiles(CORE_DIR);
    expect(coreFiles.length).toBeGreaterThan(0);

    for (const filePath of coreFiles) {
      const sourceFile = parseCoreSource(filePath);
      const violations = collectForbiddenReferences(sourceFile);
      expect(
        violations,
        `${relative(REPO_ROOT, filePath)} references forbidden globals: ${violations.join(', ')}`,
      ).toEqual([]);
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
});

describe('WebStorm .idea run configurations', () => {
  it('provides all 5 required .idea/runConfigurations/*.xml files as valid XML', () => {
    for (const filename of REQUIRED_IDEA_CONFIGS) {
      const configPath = resolve(REPO_ROOT, '.idea/runConfigurations', filename);
      expect(existsSync(configPath), `Missing ${filename}`).toBe(true);

      const content = readFileSync(configPath, 'utf8');
      expect(isWellFormedXml(content), `${filename} is not valid well-formed XML`).toBe(true);
      expect(content).toContain('<component name="ProjectRunConfigurationManager">');
      expect(content).toContain('<configuration ');
    }
  });
});
