import Database from 'better-sqlite3';
import { existsSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';

export interface ProjectRow {
  id: number;
  root_path: string;
  config: string;
  created_at: string;
  updated_at: string;
}

export interface SourceFileRow {
  id: number;
  project_id: number;
  file_path: string;
  file_hash: string;
  last_analyzed_at: string;
}

export interface FunctionRow {
  id: number;
  source_file_id: number;
  name: string;
  signature: string;
  parameters: string;
  return_type: string;
  is_exported: boolean;
}

export interface TestFileRow {
  id: number;
  project_id: number;
  source_file_id: number | null;
  file_path: string;
  runner: string;
  generation_timestamp: string;
  is_manual_override: boolean;
}

export interface TestCaseRow {
  id: number;
  test_file_id: number;
  function_id: number | null;
  description: string;
  input: string;
  expected_output: string;
  is_ai_suggested: boolean;
  is_manual_override: boolean;
}

export interface CoverageSnapshotRow {
  id: number;
  project_id: number;
  run_timestamp: string;
  lines: number;
  branches: number;
  functions: number;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  root_path TEXT UNIQUE NOT NULL,
  config JSON TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS source_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  file_path TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  last_analyzed_at TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id),
  UNIQUE(project_id, file_path)
);

CREATE TABLE IF NOT EXISTS functions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_file_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  signature TEXT,
  parameters JSON TEXT,
  return_type TEXT,
  is_exported BOOLEAN DEFAULT 1,
  FOREIGN KEY (source_file_id) REFERENCES source_files(id)
);

CREATE TABLE IF NOT EXISTS test_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  source_file_id INTEGER,
  file_path TEXT NOT NULL,
  runner TEXT CHECK(runner IN ('jest','mocha','vitest')),
  generation_timestamp TEXT,
  is_manual_override BOOLEAN DEFAULT 0,
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (source_file_id) REFERENCES source_files(id)
);

CREATE TABLE IF NOT EXISTS test_cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  test_file_id INTEGER NOT NULL,
  function_id INTEGER,
  description TEXT,
  input JSON TEXT,
  expected_output JSON TEXT,
  is_ai_suggested BOOLEAN DEFAULT 0,
  is_manual_override BOOLEAN DEFAULT 0,
  FOREIGN KEY (test_file_id) REFERENCES test_files(id),
  FOREIGN KEY (function_id) REFERENCES functions(id)
);

CREATE TABLE IF NOT EXISTS coverage_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  run_timestamp TEXT DEFAULT (datetime('now')),
  lines REAL,
  branches REAL,
  functions REAL,
  FOREIGN KEY (project_id) REFERENCES projects(id)
);
`;

export class DatabaseLayer {
  private db: Database.Database;

  constructor(dbPath: string) {
    const dir = dirname(dbPath);
    if (dir && !existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(SCHEMA_SQL);
  }

  getDatabase(): Database.Database {
    return this.db;
  }

  close(): void {
    this.db.close();
  }

  getOrCreateProject(rootPath: string, config: Record<string, unknown>): number {
    const existing = this.db
      .prepare('SELECT id FROM projects WHERE root_path = ?')
      .get(rootPath) as { id: number } | undefined;
    if (existing) {
      this.db
        .prepare(
          "UPDATE projects SET config = ?, updated_at = datetime('now') WHERE id = ?"
        )
        .run(JSON.stringify(config), existing.id);
      return existing.id;
    }
    const result = this.db
      .prepare(
        'INSERT INTO projects (root_path, config) VALUES (?, ?)'
      )
      .run(rootPath, JSON.stringify(config));
    return result.lastInsertRowid as number;
  }

  getProject(rootPath: string): ProjectRow | undefined {
    return this.db
      .prepare('SELECT * FROM projects WHERE root_path = ?')
      .get(rootPath) as ProjectRow | undefined;
  }

  listProjects(): ProjectRow[] {
    return this.db.prepare('SELECT * FROM projects').all() as ProjectRow[];
  }

  upsertSourceFile(
    projectId: number,
    filePath: string,
    fileHash: string
  ): number {
    const existing = this.db
      .prepare(
        'SELECT id FROM source_files WHERE project_id = ? AND file_path = ?'
      )
      .get(projectId, filePath) as { id: number } | undefined;
    if (existing) {
      this.db
        .prepare(
          "UPDATE source_files SET file_hash = ?, last_analyzed_at = datetime('now') WHERE id = ?"
        )
        .run(fileHash, existing.id);
      return existing.id;
    }
    const result = this.db
      .prepare(
        `INSERT INTO source_files (project_id, file_path, file_hash, last_analyzed_at)
         VALUES (?, ?, ?, datetime('now'))`
      )
      .run(projectId, filePath, fileHash);
    return result.lastInsertRowid as number;
  }

  getSourceFiles(projectId: number): SourceFileRow[] {
    return this.db
      .prepare('SELECT * FROM source_files WHERE project_id = ?')
      .all(projectId) as SourceFileRow[];
  }

  getSourceFile(projectId: number, filePath: string): SourceFileRow | undefined {
    return this.db
      .prepare(
        'SELECT * FROM source_files WHERE project_id = ? AND file_path = ?'
      )
      .get(projectId, filePath) as SourceFileRow | undefined;
  }

  getFunctionBySourceFile(sourceFileId: number): FunctionRow[] {
    return this.db
      .prepare('SELECT * FROM functions WHERE source_file_id = ?')
      .all(sourceFileId) as FunctionRow[];
  }

  upsertFunction(
    sourceFileId: number,
    name: string,
    signature: string,
    parameters: unknown[],
    returnType: string,
    isExported: boolean
  ): number {
    const existing = this.db
      .prepare(
        'SELECT id FROM functions WHERE source_file_id = ? AND name = ?'
      )
      .get(sourceFileId, name) as { id: number } | undefined;
    if (existing) {
      this.db
        .prepare(
          `UPDATE functions SET signature = ?, parameters = ?, return_type = ?, is_exported = ?
           WHERE id = ?`
        )
        .run(
          signature,
          JSON.stringify(parameters),
          returnType,
          isExported ? 1 : 0,
          existing.id
        );
      return existing.id;
    }
    const result = this.db
      .prepare(
        `INSERT INTO functions (source_file_id, name, signature, parameters, return_type, is_exported)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        sourceFileId,
        name,
        signature,
        JSON.stringify(parameters),
        returnType,
        isExported ? 1 : 0
      );
    return result.lastInsertRowid as number;
  }

  clearFunctionsForSourceFile(sourceFileId: number): void {
    this.db.prepare('DELETE FROM functions WHERE source_file_id = ?').run(sourceFileId);
  }

  getFunctionsByProject(projectId: number): FunctionRow[] {
    return this.db
      .prepare(
        `SELECT f.* FROM functions f
         JOIN source_files s ON f.source_file_id = s.id
         WHERE s.project_id = ?`
      )
      .all(projectId) as FunctionRow[];
  }

  upsertTestFile(
    projectId: number,
    sourceFileId: number | null,
    filePath: string,
    runner: string,
    isManualOverride = false
  ): number {
    const existing = this.db
      .prepare('SELECT id FROM test_files WHERE file_path = ? AND project_id = ?')
      .get(filePath, projectId) as { id: number } | undefined;
    if (existing) {
      this.db
        .prepare(
          `UPDATE test_files
           SET source_file_id = ?, runner = ?, generation_timestamp = datetime('now')
           WHERE id = ?`
        )
        .run(sourceFileId, runner, existing.id);
      return existing.id;
    }
    const result = this.db
      .prepare(
        `INSERT INTO test_files (project_id, source_file_id, file_path, runner, generation_timestamp, is_manual_override)
         VALUES (?, ?, ?, ?, datetime('now'), ?)`
      )
      .run(projectId, sourceFileId, filePath, runner, isManualOverride ? 1 : 0);
    return result.lastInsertRowid as number;
  }

  getTestFiles(projectId: number): TestFileRow[] {
    return this.db
      .prepare('SELECT * FROM test_files WHERE project_id = ?')
      .all(projectId) as TestFileRow[];
  }

  getTestFileByPath(projectId: number, filePath: string): TestFileRow | undefined {
    return this.db
      .prepare(
        'SELECT * FROM test_files WHERE project_id = ? AND file_path = ?'
      )
      .get(projectId, filePath) as TestFileRow | undefined;
  }

  setTestFileManualOverride(testFileId: number, isOverride: boolean): void {
    this.db
      .prepare('UPDATE test_files SET is_manual_override = ? WHERE id = ?')
      .run(isOverride ? 1 : 0, testFileId);
  }

  addTestCase(
    testFileId: number,
    functionId: number | null,
    description: string,
    input: unknown,
    expectedOutput: unknown,
    isAiSuggested: boolean,
    isManualOverride = false
  ): number {
    const result = this.db
      .prepare(
        `INSERT INTO test_cases (test_file_id, function_id, description, input, expected_output, is_ai_suggested, is_manual_override)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        testFileId,
        functionId,
        description,
        JSON.stringify(input),
        JSON.stringify(expectedOutput),
        isAiSuggested ? 1 : 0,
        isManualOverride ? 1 : 0
      );
    return result.lastInsertRowid as number;
  }

  getTestCasesByTestFile(testFileId: number): TestCaseRow[] {
    return this.db
      .prepare('SELECT * FROM test_cases WHERE test_file_id = ?')
      .all(testFileId) as TestCaseRow[];
  }

  getAllTestCases(projectId: number): TestCaseRow[] {
    return this.db
      .prepare(
        `SELECT tc.* FROM test_cases tc
         JOIN test_files tf ON tc.test_file_id = tf.id
         WHERE tf.project_id = ?`
      )
      .all(projectId) as TestCaseRow[];
  }

  deleteTestCase(testCaseId: number): void {
    this.db.prepare('DELETE FROM test_cases WHERE id = ?').run(testCaseId);
  }

  clearTestCasesForFile(testFileId: number): void {
    this.db.prepare('DELETE FROM test_cases WHERE test_file_id = ?').run(testFileId);
  }

  addCoverageSnapshot(
    projectId: number,
    lines: number,
    branches: number,
    functions: number
  ): void {
    this.db
      .prepare(
        `INSERT INTO coverage_snapshots (project_id, lines, branches, functions)
         VALUES (?, ?, ?, ?)`
      )
      .run(projectId, lines, branches, functions);
  }

  getLatestCoverage(projectId: number): CoverageSnapshotRow | undefined {
    return this.db
      .prepare(
        'SELECT * FROM coverage_snapshots WHERE project_id = ? ORDER BY run_timestamp DESC LIMIT 1'
      )
      .get(projectId) as CoverageSnapshotRow | undefined;
  }

  getCoverageHistory(projectId: number, limit = 50): CoverageSnapshotRow[] {
    return this.db
      .prepare(
        `SELECT * FROM coverage_snapshots WHERE project_id = ?
         ORDER BY run_timestamp DESC LIMIT ?`
      )
      .all(projectId, limit) as CoverageSnapshotRow[];
  }

  deleteStaleData(projectId: number): void {
    this.db.prepare('DELETE FROM test_cases WHERE test_file_id IN (SELECT id FROM test_files WHERE project_id = ?)').run(projectId);
    this.db.prepare('DELETE FROM test_files WHERE project_id = ?').run(projectId);
  }

  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  removeTestFile(testFileId: number): void {
    this.db.prepare('DELETE FROM test_cases WHERE test_file_id = ?').run(testFileId);
    this.db.prepare('DELETE FROM test_files WHERE id = ?').run(testFileId);
  }
}

let _instance: DatabaseLayer | null = null;

export function getDatabase(dbPath?: string): DatabaseLayer {
  if (_instance && !dbPath) return _instance;
  const path = dbPath || process.env.TESTSCULPT_DB_PATH || join(process.cwd(), '.testsculpt.sqlite');
  _instance = new DatabaseLayer(path);
  return _instance;
}

export function resetDatabaseInstance(): void {
  if (_instance) {
    _instance.close();
    _instance = null;
  }
}