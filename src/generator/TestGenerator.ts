import { writeFileSync, existsSync, readFileSync, mkdirSync } from 'fs';
import { dirname, join, relative, basename, extname } from 'path';
import { AnalyzedFile, AnalyzedFunction } from '../analyzer/SourceAnalyzer';
import { EdgeCase } from '../ai/AIProposer';
import { TestSculptConfig } from '../config/ConfigManager';

export interface GeneratedTest {
  filePath: string;
  runner: string;
  content: string;
  functionNames: string[];
}

export interface TestRunnerAdapter {
  name: string;
  generate(file: AnalyzedFile, testCases: Map<string, EdgeCase[]>, config: TestSculptConfig, rootPath?: string): GeneratedTest;
  configSnippet(): string;
  runCommand(): string;
}

export class JestAdapter implements TestRunnerAdapter {
  name = 'jest';

  generate(
    file: AnalyzedFile,
    testCases: Map<string, EdgeCase[]>,
    config: TestSculptConfig,
    rootPath?: string
  ): GeneratedTest {
    const testDir = config.testDir;
    const root = rootPath || process.cwd();
    const relativeSrcPath = relative(root, file.filePath);
    const ext = extname(file.filePath);
    const baseName = basename(file.filePath, ext);
    const testFileName = `${baseName}.test${ext === '.tsx' ? '.ts' : ext === '.jsx' ? '.js' : ext}`;
    const testFilePath = join(root, testDir, testFileName);

    const lines: string[] = [];
    const importPath = this.computeImportPath(file.filePath, testFilePath);

    // Mock external (non-relative) imports
    file.imports.forEach((imp) => {
      if (config.mockAllImports && !imp.moduleName.startsWith('.')) {
        lines.push(`jest.mock('${imp.moduleName}');`);
      }
    });
    if (file.imports.length > 0) lines.push('');

    // Import the module under test
    if (file.exports.length > 0) {
      lines.push(`import { ${file.exports.join(', ')} } from '${importPath}';`);
    } else {
      lines.push(`import * as module from '${importPath}';`);
    }
    lines.push('');

    const functionsToTest = file.functions.filter((f) => f.isExported || f.kind === 'method');
    const functionNames = functionsToTest.map((f) => f.name);

    if (functionsToTest.length === 0) {
      lines.push("describe('No exported functions found', () => {");
      lines.push("  it('should have at least one export', () => {");
      lines.push('    expect(true).toBe(true);');
      lines.push('  });');
      lines.push('});');
    } else {
      functionsToTest.forEach((fn) => {
        const cases = testCases.get(fn.name) || [];
        const describeName = fn.className ? `${fn.className}.${fn.name}` : fn.name;
        lines.push(`describe('${describeName}', () => {`);

        // Basic return type test
        lines.push(`  it('should be defined', () => {`);
        const callRef = fn.className ? `(module as any).${fn.className}.${fn.name}` : fn.name;
        lines.push(`    expect(${callRef}).toBeDefined();`);
        lines.push(`  });`);
        lines.push('');

        if (cases.length === 0) {
          const args = fn.parameters.map((p) => this.sampleValue(p.type, p.optional));
          lines.push(`  it('should return a value for sample input', async () => {`);
          lines.push(`    const result = await ${this.buildCall(fn, args)};`);
          lines.push(`    expect(result).toBeDefined();`);
          lines.push(`  });`);
          lines.push('');
        }

        cases.forEach((tc) => {
          const isManual = this.containsManualMarker(file, config, root);
          if (isManual) return;
          lines.push(`  it(${JSON.stringify(tc.description)}, async () => {`);
          lines.push(`    const args = ${JSON.stringify(tc.input)};`);
          lines.push(`    const result = await ${this.buildCallFromInput(fn, 'args')};`);
          const expectedStr = this.formatExpected(tc.expectedOutput);
          if (tc.expectedOutput === undefined) {
            lines.push(`    expect(result).toBeDefined();`);
          } else if (tc.expectedOutput === null) {
            lines.push(`    expect(result).toBeNull();`);
          } else {
            lines.push(`    expect(result).toStrictEqual(${expectedStr});`);
          }
          lines.push(`  });`);
          lines.push('');
        });

        lines.push('});');
        lines.push('');
      });
    }

    const content = lines.join('\n');
    return { filePath: testFilePath, runner: this.name, content, functionNames };
  }

  configSnippet(): string {
    return `// jest.config.js
module.exports = {
  testEnvironment: 'node',
  collectCoverage: true,
  coverageReporters: ['json', 'lcov', 'text'],
  testMatch: ['**/tests/**/*.test.ts', '**/tests/**/*.test.js'],
};`;
  }

  runCommand(): string {
    return 'npx jest --coverage';
  }

  private computeImportPath(srcPath: string, testPath: string): string {
    let rel = relative(dirname(testPath), srcPath);
    if (!rel.startsWith('.')) rel = './' + rel;
    // Remove extension for TS imports
    rel = rel.replace(/\.(ts|tsx|js|jsx)$/, '');
    return rel;
  }

  private buildCall(fn: AnalyzedFunction, args: unknown[]): string {
    const argStr = args.map((a) => JSON.stringify(a)).join(', ');
    if (fn.className) {
      return `${fn.name}(${argStr})`;
    }
    return `${fn.name}(${argStr})`;
  }

  private buildCallFromInput(fn: AnalyzedFunction, argsVar: string): string {
    if (fn.className) {
      return `${fn.name}(...${argsVar})`;
    }
    return `${fn.name}(...${argsVar})`;
  }

  private sampleValue(type: string, optional = false): unknown {
    if (optional) return undefined;
    if (type.includes('string')) return '';
    if (type.includes('number')) return 1;
    if (type.includes('boolean')) return true;
    if (type.includes('[]') || type.includes('Array')) return [];
    if (type.includes('object') || type.includes('{')) return {};
    return null;
  }

  private formatExpected(value: unknown): string {
    if (value === undefined) return 'undefined';
    if (value === null) return 'null';
    return JSON.stringify(value);
  }

  private containsManualMarker(file: AnalyzedFile, config: TestSculptConfig, rootPath: string): boolean {
    try {
      const testPath = join(rootPath, config.testDir, basename(file.filePath).replace(/\.(ts|js|tsx|jsx)$/, '.test.$1'));
      if (existsSync(testPath)) {
        const content = readFileSync(testPath, 'utf-8');
        return content.includes(config.manualOverrideMarker);
      }
    } catch {
      // ignore
    }
    return false;
  }
}

export class VitestAdapter implements TestRunnerAdapter {
  name = 'vitest';

  generate(
    file: AnalyzedFile,
    testCases: Map<string, EdgeCase[]>,
    config: TestSculptConfig,
    rootPath?: string
  ): GeneratedTest {
    const jestAdapter = new JestAdapter();
    const result = jestAdapter.generate(file, testCases, config, rootPath);
    // Replace jest with vi
    let content = result.content.replace(/jest\.mock/g, 'vi.mock');
    content = content.replace(/jest\.requireActual/g, 'vi.importActual');
    content = content.replace(/jest\.fn/g, 'vi.fn');
    // Add vitest import
    content = `import { describe, it, expect, vi } from 'vitest';\n` + content;
    return { ...result, content, runner: this.name };
  }

  configSnippet(): string {
    return `// vitest.config.ts
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    coverage: { provider: 'istanbul', reporter: ['json', 'lcov', 'text'] },
    include: ['tests/**/*.test.ts'],
  },
});`;
  }

  runCommand(): string {
    return 'npx vitest run --coverage';
  }
}

export class MochaAdapter implements TestRunnerAdapter {
  name = 'mocha';

  generate(
    file: AnalyzedFile,
    testCases: Map<string, EdgeCase[]>,
    config: TestSculptConfig,
    rootPath?: string
  ): GeneratedTest {
    const jestAdapter = new JestAdapter();
    const result = jestAdapter.generate(file, testCases, config, rootPath);
    let content = result.content;

    // Replace jest with mocha/chai
    content = content.replace(/jest\.mock\(([^)]+)\)/g, '// mock $1');
    content = content.replace(/jest\.fn\(\)/g, '() => {}');
    content = content.replace(/expect\(([^)]+)\)\.toBeDefined\(\)/g, 'assert($1 !== undefined)');
    content = content.replace(/expect\(([^)]+)\)\.toBeNull\(\)/g, 'assert($1 === null)');
    content = content.replace(/expect\(([^)]+)\)\.toStrictEqual\(([^)]+)\)/g, 'assert.deepStrictEqual($1, $2)');
    content = content.replace(/expect\(([^)]+)\)\.toBe\(([^)]+)\)/g, 'assert.strictEqual($1, $2)');

    content = `import { describe, it } from 'mocha';\nimport assert from 'node:assert';\n` + content;
    return { ...result, content, runner: this.name };
  }

  configSnippet(): string {
    return `// .mocharc.json
{
  "extension": ["ts", "js"],
  "spec": "tests/**/*.test.*",
  "require": "ts-node/register"
}`;
  }

  runCommand(): string {
    return 'npx mocha';
  }
}

export function getAdapter(runner: string): TestRunnerAdapter {
  switch (runner) {
    case 'vitest':
      return new VitestAdapter();
    case 'mocha':
      return new MochaAdapter();
    case 'jest':
    default:
      return new JestAdapter();
  }
}

export class TestGenerator {
  private adapter: TestRunnerAdapter;
  private config: TestSculptConfig;
  private rootPath: string;

  constructor(config: TestSculptConfig, rootPath?: string) {
    this.config = config;
    this.rootPath = rootPath || process.cwd();
    this.adapter = getAdapter(config.runner);
  }

  getAdapter(): TestRunnerAdapter {
    return this.adapter;
  }

  generate(file: AnalyzedFile, testCases: Map<string, EdgeCase[]>): GeneratedTest {
    const result = this.adapter.generate(file, testCases, this.config, this.rootPath);
    const dir = dirname(result.filePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    return result;
  }

  writeTest(generated: GeneratedTest): void {
    // Respect manual override
    if (existsSync(generated.filePath)) {
      const existing = readFileSync(generated.filePath, 'utf-8');
      if (existing.includes(this.config.manualOverrideMarker)) {
        return;
      }
    }
    writeFileSync(generated.filePath, generated.content, 'utf-8');
  }

  isManualOverride(filePath: string): boolean {
    if (!existsSync(filePath)) return false;
    const content = readFileSync(filePath, 'utf-8');
    return content.includes(this.config.manualOverrideMarker);
  }
}