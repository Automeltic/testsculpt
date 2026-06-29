import { watch } from 'chokidar';
import { extname, join, isAbsolute, relative } from 'path';
import { SourceAnalyzer } from '../analyzer/SourceAnalyzer';
import { TestGenerator } from '../generator/TestGenerator';
import { AIProposer } from '../ai/AIProposer';
import { DatabaseLayer } from '../db/DatabaseLayer';
import { TestSculptConfig } from '../config/ConfigManager';

export interface WatcherOptions {
  rootPath: string;
  config: TestSculptConfig;
  db: DatabaseLayer;
  onRegenerate?: (filePath: string) => void;
}

export class TestWatcher {
  private opts: WatcherOptions;
  private analyzer: SourceAnalyzer;
  private generator: TestGenerator;
  private ai: AIProposer;
  private watcher: ReturnType<typeof watch> | null = null;

  constructor(opts: WatcherOptions) {
    this.opts = opts;
    this.analyzer = new SourceAnalyzer(opts.rootPath, opts.config.sourceGlob, opts.config.excludeGlob);
    this.generator = new TestGenerator(opts.config, opts.rootPath);
    this.ai = new AIProposer(opts.config.aiModelPath);
  }

  start(): void {
    this.watcher = watch(this.opts.config.sourceGlob, {
      cwd: this.opts.rootPath,
      ignored: this.opts.config.excludeGlob,
      persistent: true,
      ignoreInitial: true,
    });

    this.watcher.on('change', (filePath: string) => {
      this.handleFileChange(filePath).catch((e) => {
        console.error(`Error regenerating tests for ${filePath}:`, e);
      });
    });

    this.watcher.on('add', (filePath: string) => {
      this.handleFileChange(filePath).catch((e) => {
        console.error(`Error generating tests for new file ${filePath}:`, e);
      });
    });

    console.log(`Watching source files in ${this.opts.rootPath}...`);
  }

  stop(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
  }

  private async handleFileChange(relativePath: string): Promise<void> {
    const ext = extname(relativePath);
    if (!/\.(ts|js|tsx|jsx)$/.test(ext)) return;

    const fullPath = isAbsolute(relativePath) ? relativePath : join(this.opts.rootPath, relativePath);
    try {
      const projectId = this.opts.db.getOrCreateProject(this.opts.rootPath, this.opts.config as unknown as Record<string, unknown>);
      const analyzed = await this.analyzer.analyzeFile(fullPath);
      const fileHash = analyzed.fileHash;
      const sourceFileId = this.opts.db.upsertSourceFile(projectId, relativePath, fileHash);

      this.opts.db.clearFunctionsForSourceFile(sourceFileId);
      const edgeCaseMap = new Map<string, any[]>();
      for (const fn of analyzed.functions) {
        this.opts.db.upsertFunction(
          sourceFileId, fn.name, fn.signature, fn.parameters, fn.returnType, fn.isExported
        );
        const edgeCases = await this.ai.proposeEdgeCases(fn.name, fn.parameters, fn.returnType);
        edgeCaseMap.set(fn.name, edgeCases);
      }

      const generated = this.generator.generate(analyzed, edgeCaseMap);
      this.generator.writeTest(generated);

      const testFileId = this.opts.db.upsertTestFile(projectId, sourceFileId, generated.filePath, this.opts.config.runner);
      this.opts.db.clearTestCasesForFile(testFileId);

      for (const fn of analyzed.functions) {
        const cases = edgeCaseMap.get(fn.name) || [];
        const fnRows = this.opts.db.getFunctionBySourceFile(sourceFileId);
        const fnRow = fnRows.find((f) => f.name === fn.name);
        for (const c of cases) {
          this.opts.db.addTestCase(testFileId, fnRow?.id || null, c.description, c.input, c.expectedOutput, true);
        }
      }

      if (this.opts.onRegenerate) this.opts.onRegenerate(fullPath);
      console.log(`Regenerated tests for ${relativePath} -> ${relative(this.opts.rootPath, generated.filePath)}`);
    } catch (e) {
      console.error(`Failed to regenerate for ${relativePath}:`, (e as Error).message);
    }
  }
}