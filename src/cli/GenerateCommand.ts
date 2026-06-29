import { relative, basename, extname, join } from 'path';
import { SourceAnalyzer } from '../analyzer/SourceAnalyzer';
import { TestGenerator } from '../generator/TestGenerator';
import { AIProposer } from '../ai/AIProposer';
import { DatabaseLayer, getDatabase } from '../db/DatabaseLayer';
import { TestSculptConfig } from '../config/ConfigManager';
import { ConfigManager } from '../config/ConfigManager';

export interface GenerateOptions {
  file?: string;
  verbose?: boolean;
  optimize?: boolean;
}

export async function generateForProject(
  rootPath: string,
  config: TestSculptConfig,
  db: DatabaseLayer,
  verbose = false
): Promise<{ generated: number; skipped: number }> {
  const analyzer = new SourceAnalyzer(rootPath, config.sourceGlob, config.excludeGlob);
  const generator = new TestGenerator(config, rootPath);
  const ai = new AIProposer(config.aiModelPath);

  const projectId = db.getOrCreateProject(rootPath, config as unknown as Record<string, unknown>);
  const files = analyzer.findSourceFiles();
  let generated = 0;
  let skipped = 0;

  for (const file of files) {
    try {
      const analyzed = await analyzer.analyzeFile(file);
      const relPath = relative(rootPath, file);
      const sourceFileId = db.upsertSourceFile(projectId, relPath, analyzed.fileHash);

      // Skip if manual override on existing test file
      const testFileName = basename(file).replace(/\.(ts|tsx|js|jsx)$/, '') + '.test.' + (extname(file).replace('x', '') || 'ts');
      const testFilePath = join(rootPath, config.testDir, testFileName);
      if (generator.isManualOverride(testFilePath)) {
        skipped++;
        if (verbose) console.log(`Skipped (manual override): ${relPath}`);
        continue;
      }

      // Clear and re-add functions
      db.clearFunctionsForSourceFile(sourceFileId);
      const edgeCaseMap = new Map<string, any[]>();

      for (const fn of analyzed.functions) {
        const fnId = db.upsertFunction(
          sourceFileId, fn.name, fn.signature, fn.parameters, fn.returnType, fn.isExported
        );
        const edgeCases = await ai.proposeEdgeCases(fn.name, fn.parameters, fn.returnType);
        edgeCaseMap.set(fn.name, edgeCases);
        if (verbose) console.log(`  ${fn.name}: ${edgeCases.length} edge cases`);
        void fnId;
      }

      const generatedTest = generator.generate(analyzed, edgeCaseMap);
      generator.writeTest(generatedTest);

      const testFileId = db.upsertTestFile(projectId, sourceFileId, generatedTest.filePath, config.runner);
      db.clearTestCasesForFile(testFileId);

      for (const fn of analyzed.functions) {
        const cases = edgeCaseMap.get(fn.name) || [];
        const fnRows = db.getFunctionBySourceFile(sourceFileId);
        const fnRow = fnRows.find((f) => f.name === fn.name);
        for (const c of cases) {
          db.addTestCase(testFileId, fnRow?.id || null, c.description, c.input, c.expectedOutput, true);
        }
      }

      generated++;
      if (verbose) console.log(`Generated: ${relative(rootPath, generatedTest.filePath)}`);
    } catch (e) {
      console.error(`Error processing ${file}: ${(e as Error).message}`);
      skipped++;
    }
  }

  console.log(`Generation complete: ${generated} files generated, ${skipped} skipped.`);
  return { generated, skipped };
}

export async function generateCommand(rootPath: string, options: GenerateOptions): Promise<void> {
  const config = ConfigManager.load(rootPath);
  const db = getDatabase(process.env.TESTSCULPT_DB_PATH || join(rootPath, '.testsculpt.sqlite'));

  if (options.file) {
    const fullPath = join(rootPath, options.file);
    await generateSingleFile(rootPath, fullPath, config, db, options.verbose || false);
  } else {
    await generateForProject(rootPath, config, db, options.verbose || false);
  }

  if (options.optimize) {
    const { TestOptimizer } = require('../optimizer/TestOptimizer');
    const projectId = db.getOrCreateProject(rootPath, config as unknown as Record<string, unknown>);
    const optimizer = new TestOptimizer(db);
    const result = optimizer.optimize(projectId);
    console.log(`Optimized: removed ${result.removedDuplicates} duplicates.`);
  }
}

async function generateSingleFile(
  rootPath: string,
  filePath: string,
  config: TestSculptConfig,
  db: DatabaseLayer,
  verbose: boolean
): Promise<void> {
  const analyzer = new SourceAnalyzer(rootPath, config.sourceGlob, config.excludeGlob);
  const generator = new TestGenerator(config, rootPath);
  const ai = new AIProposer(config.aiModelPath);
  const projectId = db.getOrCreateProject(rootPath, config as unknown as Record<string, unknown>);

  const analyzed = await analyzer.analyzeFile(filePath);
  const relPath = relative(rootPath, filePath);
  const sourceFileId = db.upsertSourceFile(projectId, relPath, analyzed.fileHash);

  db.clearFunctionsForSourceFile(sourceFileId);
  const edgeCaseMap = new Map<string, any[]>();
  for (const fn of analyzed.functions) {
    db.upsertFunction(sourceFileId, fn.name, fn.signature, fn.parameters, fn.returnType, fn.isExported);
    const edgeCases = await ai.proposeEdgeCases(fn.name, fn.parameters, fn.returnType);
    edgeCaseMap.set(fn.name, edgeCases);
    if (verbose) console.log(`  ${fn.name}: ${edgeCases.length} edge cases`);
  }

  const generated = generator.generate(analyzed, edgeCaseMap);
  generator.writeTest(generated);
  console.log(`Generated: ${generated.filePath}`);
}