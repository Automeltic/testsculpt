import { SourceAnalyzer } from '../src/analyzer/SourceAnalyzer';
import { fixturePath } from './helpers/fixtures';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

describe('SourceAnalyzer', () => {
  test('should find source files matching glob', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'ts-src-'));
    mkdirSync(join(tmpDir, 'src'));
    writeFileSync(join(tmpDir, 'src', 'a.ts'), 'export function a() {}');
    writeFileSync(join(tmpDir, 'src', 'b.ts'), 'export function b() {}');
    const analyzer = new SourceAnalyzer(tmpDir, 'src/**/*.ts', []);
    const files = analyzer.findSourceFiles();
    expect(files.length).toBe(2);
    rmSync(tmpDir, { recursive: true, force: true });
  });

  test('should respect exclude glob', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'ts-src-'));
    mkdirSync(join(tmpDir, 'src'));
    writeFileSync(join(tmpDir, 'src', 'a.ts'), 'export function a() {}');
    mkdirSync(join(tmpDir, 'node_modules'));
    writeFileSync(join(tmpDir, 'node_modules', 'pkg.ts'), 'export function x() {}');
    const analyzer = new SourceAnalyzer(tmpDir, '**/*.ts', ['node_modules/**']);
    const files = analyzer.findSourceFiles();
    expect(files.some((f) => f.endsWith('a.ts'))).toBe(true);
    expect(files.some((f) => f.includes('node_modules'))).toBe(false);
    rmSync(tmpDir, { recursive: true, force: true });
  });

  test('should hash a file', () => {
    const analyzer = new SourceAnalyzer('/', '', []);
    const hash = analyzer.hashFile(fixturePath('sample.ts'));
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
  });

  test('should analyze TypeScript file', async () => {
    const analyzer = new SourceAnalyzer('/', '', []);
    const result = await analyzer.analyzeFile(fixturePath('sample.ts'));
    expect(result.isTypeScript).toBe(true);
    expect(result.functions.length).toBeGreaterThan(0);
    const addFn = result.functions.find((f) => f.name === 'add');
    expect(addFn).toBeDefined();
    expect(addFn!.isExported).toBe(true);
    expect(addFn!.parameters.length).toBe(2);
    expect(addFn!.returnType).toBe('number');
  });

  test('should detect async functions', async () => {
    const analyzer = new SourceAnalyzer('/', '', []);
    const result = await analyzer.analyzeFile(fixturePath('sample.ts'));
    const fetchFn = result.functions.find((f) => f.name === 'fetchData');
    expect(fetchFn).toBeDefined();
    expect(fetchFn!.isAsync).toBe(true);
    expect(fetchFn!.returnType).toContain('Promise');
  });

  test('should detect class methods', async () => {
    const analyzer = new SourceAnalyzer('/', '', []);
    const result = await analyzer.analyzeFile(fixturePath('sample.ts'));
    const calcMethods = result.functions.filter((f) => f.className === 'Calculator');
    expect(calcMethods.length).toBe(2);
    expect(calcMethods.some((f) => f.name === 'add')).toBe(true);
    expect(calcMethods.some((f) => f.name === 'multiply')).toBe(true);
  });

  test('should extract exports', async () => {
    const analyzer = new SourceAnalyzer('/', '', []);
    const result = await analyzer.analyzeFile(fixturePath('sample.ts'));
    expect(result.exports).toContain('add');
    expect(result.exports).toContain('greet');
    expect(result.exports).toContain('Calculator');
  });

  test('should analyze JavaScript file', async () => {
    const analyzer = new SourceAnalyzer('/', '', []);
    const result = await analyzer.analyzeFile(fixturePath('sample.js'));
    expect(result.isTypeScript).toBe(false);
    expect(result.functions.length).toBeGreaterThan(0);
    expect(result.functions.some((f) => f.name === 'reverse')).toBe(true);
    expect(result.imports.length).toBeGreaterThan(0);
  });

  test('should detect stale files', () => {
    const analyzer = new SourceAnalyzer('/', '', []);
    const path = fixturePath('sample.ts');
    const hash = analyzer.hashFile(path);
    expect(analyzer.isStale(path, hash)).toBe(false);
    expect(analyzer.isStale(path, 'wronghash')).toBe(true);
  });
});