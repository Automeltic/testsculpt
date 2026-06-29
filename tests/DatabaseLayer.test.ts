import { DatabaseLayer } from '../src/db/DatabaseLayer';
import { join } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';

describe('DatabaseLayer', () => {
  let db: DatabaseLayer;
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'ts-test-'));
    db = new DatabaseLayer(join(tmpDir, 'test.sqlite'));
  });

  afterEach(() => {
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  test('should create and retrieve a project', () => {
    const id = db.getOrCreateProject('/test/path', { runner: 'jest' });
    expect(id).toBeGreaterThan(0);
    const sameId = db.getOrCreateProject('/test/path', { runner: 'jest' });
    expect(sameId).toBe(id);
    const project = db.getProject('/test/path');
    expect(project).toBeDefined();
    expect(project!.root_path).toBe('/test/path');
  });

  test('should list projects', () => {
    db.getOrCreateProject('/path1', {});
    db.getOrCreateProject('/path2', {});
    const projects = db.listProjects();
    expect(projects.length).toBe(2);
  });

  test('should upsert source files', () => {
    const pid = db.getOrCreateProject('/test', {});
    const sfId = db.upsertSourceFile(pid, 'src/foo.ts', 'hash123');
    expect(sfId).toBeGreaterThan(0);
    const sameId = db.upsertSourceFile(pid, 'src/foo.ts', 'hash456');
    expect(sameId).toBe(sfId);
    const files = db.getSourceFiles(pid);
    expect(files.length).toBe(1);
    expect(files[0].file_hash).toBe('hash456');
  });

  test('should upsert functions', () => {
    const pid = db.getOrCreateProject('/test', {});
    const sfId = db.upsertSourceFile(pid, 'src/foo.ts', 'h');
    const fnId = db.upsertFunction(sfId, 'add', 'add(a, b)', [{ name: 'a', type: 'number' }], 'number', true);
    expect(fnId).toBeGreaterThan(0);
    const fns = db.getFunctionBySourceFile(sfId);
    expect(fns.length).toBe(1);
    expect(fns[0].name).toBe('add');
  });

  test('should clear functions for a source file', () => {
    const pid = db.getOrCreateProject('/test', {});
    const sfId = db.upsertSourceFile(pid, 'src/foo.ts', 'h');
    db.upsertFunction(sfId, 'add', 'add()', [], 'number', true);
    db.upsertFunction(sfId, 'sub', 'sub()', [], 'number', true);
    db.clearFunctionsForSourceFile(sfId);
    expect(db.getFunctionBySourceFile(sfId).length).toBe(0);
  });

  test('should upsert test files and test cases', () => {
    const pid = db.getOrCreateProject('/test', {});
    const sfId = db.upsertSourceFile(pid, 'src/foo.ts', 'h');
    const tfId = db.upsertTestFile(pid, sfId, 'tests/foo.test.ts', 'jest');
    expect(tfId).toBeGreaterThan(0);
    const tcId = db.addTestCase(tfId, null, 'should add', [1, 2], 3, true);
    expect(tcId).toBeGreaterThan(0);
    const cases = db.getTestCasesByTestFile(tfId);
    expect(cases.length).toBe(1);
    expect(cases[0].description).toBe('should add');
  });

  test('should toggle manual override', () => {
    const pid = db.getOrCreateProject('/test', {});
    const sfId = db.upsertSourceFile(pid, 'src/foo.ts', 'h');
    const tfId = db.upsertTestFile(pid, sfId, 'tests/foo.test.ts', 'jest');
    db.setTestFileManualOverride(tfId, true);
    const files = db.getTestFiles(pid);
    expect(files[0].is_manual_override).toBe(1);
  });

  test('should add and retrieve coverage snapshots', () => {
    const pid = db.getOrCreateProject('/test', {});
    db.addCoverageSnapshot(pid, 85, 75, 90);
    db.addCoverageSnapshot(pid, 90, 80, 95);
    const latest = db.getLatestCoverage(pid);
    expect(latest).toBeDefined();
    expect(latest!.lines).toBe(90);
    const history = db.getCoverageHistory(pid);
    expect(history.length).toBe(2);
  });

  test('should delete test cases', () => {
    const pid = db.getOrCreateProject('/test', {});
    const sfId = db.upsertSourceFile(pid, 'src/foo.ts', 'h');
    const tfId = db.upsertTestFile(pid, sfId, 'tests/foo.test.ts', 'jest');
    const tcId = db.addTestCase(tfId, null, 'test', [], null, false);
    db.deleteTestCase(tcId);
    expect(db.getTestCasesByTestFile(tfId).length).toBe(0);
  });

  test('should run transactions', () => {
    const pid = db.getOrCreateProject('/test', {});
    const result = db.transaction(() => db.upsertSourceFile(pid, 'src/x.ts', 'h'));
    expect(result).toBeGreaterThan(0);
  });
});