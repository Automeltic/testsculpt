import { relative, join } from 'path';
import { SourceAnalyzer } from '../analyzer/SourceAnalyzer';
import { DatabaseLayer, getDatabase } from '../db/DatabaseLayer';
import { TestSculptConfig } from '../config/ConfigManager';

export interface CheckOptions {
  coverage?: boolean;
  strict?: boolean;
}

export interface StaleTestResult {
  staleFiles: { filePath: string; reason: string }[];
  coverageResult?: { passed: boolean; failures: string[]; lines: number; branches: number; functions: number };
}

export async function checkCommand(rootPath: string, options: CheckOptions): Promise<StaleTestResult> {
  const { ConfigManager } = require('../config/ConfigManager');
  const config = ConfigManager.load(rootPath);
  const db = getDatabase(process.env.TESTSCULPT_DB_PATH || join(rootPath, '.testsculpt.sqlite'));
  const projectId = db.getOrCreateProject(rootPath, config as unknown as Record<string, unknown>);

  const analyzer = new SourceAnalyzer(rootPath, config.sourceGlob, config.excludeGlob);
  const sourceFiles = db.getSourceFiles(projectId);
  const staleFiles: { filePath: string; reason: string }[] = [];

  for (const sf of sourceFiles) {
    const currentHash = analyzer.hashFile(join(rootPath, sf.file_path));
    if (sf.file_hash !== currentHash) {
      staleFiles.push({ filePath: sf.file_path, reason: 'Source file modified since last analysis' });
    }
  }

  if (staleFiles.length > 0) {
    console.log(`Found ${staleFiles.length} stale test(s):`);
    staleFiles.forEach((s) => console.log(`  - ${s.filePath}: ${s.reason}`));
  } else {
    console.log('No stale tests detected.');
  }

  let coverageResult: StaleTestResult['coverageResult'];
  if (options.coverage) {
    const { CoverageEnforcer } = require('../coverage/CoverageEnforcer');
    const enforcer = new CoverageEnforcer(config, rootPath);
    const result = enforcer.enforce();
    db.addCoverageSnapshot(projectId, result.lines, result.branches, result.functions);
    coverageResult = {
      passed: result.passed,
      failures: result.failures,
      lines: result.lines,
      branches: result.branches,
      functions: result.functions,
    };
    if (result.passed) {
      console.log(`Coverage check passed: lines ${result.lines}%, branches ${result.branches}%, functions ${result.functions}%`);
    } else {
      console.log('Coverage check failed:');
      result.failures.forEach((f: string) => console.log('  - ' + f));
      if (options.strict) process.exit(1);
    }
  }

  return { staleFiles, coverageResult };
}