import { TestGenerator, JestAdapter, VitestAdapter, MochaAdapter, getAdapter } from '../src/generator/TestGenerator';
import { AnalyzedFile } from '../src/analyzer/SourceAnalyzer';
import { EdgeCase } from '../src/ai/AIProposer';
import { DEFAULT_CONFIG, TestSculptConfig } from '../src/config/ConfigManager';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

function makeAnalyzedFile(filePath: string): AnalyzedFile {
  return {
    filePath,
    relativePath: 'src/sample.ts',
    fileHash: 'abc123',
    isTypeScript: true,
    exports: ['add'],
    imports: [],
    functions: [
      {
        name: 'add',
        signature: 'add(a: number, b: number): number',
        parameters: [
          { name: 'a', type: 'number', optional: false, default: null },
          { name: 'b', type: 'number', optional: false, default: null },
        ],
        returnType: 'number',
        isExported: true,
        kind: 'function',
        isAsync: false,
      },
    ],
  };
}

function makeTestCases(): Map<string, EdgeCase[]> {
  const map = new Map<string, EdgeCase[]>();
  map.set('add', [
    { description: 'should add 2+3=5', input: [2, 3], expectedOutput: 5 },
    { description: 'should handle empty', input: [0, 0], expectedOutput: 0 },
  ]);
  return map;
}

describe('TestGenerator', () => {
  let tmpDir: string;
  let config: TestSculptConfig;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'ts-gen-'));
    config = { ...DEFAULT_CONFIG, testDir: 'tests' };
    mkdirSync(join(tmpDir, 'tests'), { recursive: true });
    process.chdir(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  test('JestAdapter should generate jest test content', () => {
    const adapter = new JestAdapter();
    const file = makeAnalyzedFile(join(tmpDir, 'src', 'sample.ts'));
    mkdirSync(join(tmpDir, 'src'), { recursive: true });
    writeFileSync(file.filePath, 'export function add(a, b) { return a + b; }');
    const result = adapter.generate(file, makeTestCases(), config, tmpDir);
    expect(result.runner).toBe('jest');
    expect(result.content).toContain('describe');
    expect(result.content).toContain("describe('add'");
    expect(result.content).toContain('expect');
    expect(result.content).toContain('should add 2+3=5');
  });

  test('VitestAdapter should generate vitest content', () => {
    const adapter = new VitestAdapter();
    const file = makeAnalyzedFile(join(tmpDir, 'src', 'sample.ts'));
    mkdirSync(join(tmpDir, 'src'), { recursive: true });
    writeFileSync(file.filePath, 'export function add(a, b) { return a + b; }');
    const result = adapter.generate(file, makeTestCases(), config, tmpDir);
    expect(result.content).toContain('vitest');
    expect(result.content).toContain("from 'vitest'");
  });

  test('MochaAdapter should generate mocha content', () => {
    const adapter = new MochaAdapter();
    const file = makeAnalyzedFile(join(tmpDir, 'src', 'sample.ts'));
    mkdirSync(join(tmpDir, 'src'), { recursive: true });
    writeFileSync(file.filePath, 'export function add(a, b) { return a + b; }');
    const result = adapter.generate(file, makeTestCases(), config, tmpDir);
    expect(result.content).toContain('mocha');
    expect(result.content).toContain('assert');
  });

  test('getAdapter should return correct adapter', () => {
    expect(getAdapter('jest').name).toBe('jest');
    expect(getAdapter('vitest').name).toBe('vitest');
    expect(getAdapter('mocha').name).toBe('mocha');
    expect(getAdapter('unknown').name).toBe('jest');
  });

  test('TestGenerator should write test file', () => {
    const file = makeAnalyzedFile(join(tmpDir, 'src', 'sample.ts'));
    mkdirSync(join(tmpDir, 'src'), { recursive: true });
    writeFileSync(file.filePath, 'export function add(a, b) { return a + b; }');
    const generator = new TestGenerator(config);
    const generated = generator.generate(file, makeTestCases());
    generator.writeTest(generated);
    expect(existsSync(generated.filePath)).toBe(true);
    const content = readFileSync(generated.filePath, 'utf-8');
    expect(content).toContain('describe');
  });

  test('TestGenerator should respect manual override marker', () => {
    const file = makeAnalyzedFile(join(tmpDir, 'src', 'sample.ts'));
    mkdirSync(join(tmpDir, 'src'), { recursive: true });
    writeFileSync(file.filePath, 'export function add(a, b) { return a + b; }');
    const generator = new TestGenerator(config);
    const generated = generator.generate(file, makeTestCases());
    generator.writeTest(generated);
    // Add manual marker
    const content = readFileSync(generated.filePath, 'utf-8') + '\n// @testsculpt-manual\n';
    writeFileSync(generated.filePath, content);
    // Write again — should not overwrite
    generator.writeTest(generated);
    const after = readFileSync(generated.filePath, 'utf-8');
    expect(after).toContain('@testsculpt-manual');
  });

  test('isManualOverride should detect marker', () => {
    const testPath = join(tmpDir, 'tests', 'foo.test.ts');
    writeFileSync(testPath, '// @testsculpt-manual\ndescribe("x", () => {});');
    const generator = new TestGenerator(config);
    expect(generator.isManualOverride(testPath)).toBe(true);
  });
});