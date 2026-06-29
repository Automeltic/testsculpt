#!/usr/bin/env node

import { Command } from 'commander';
import { join } from 'path';
import { version } from '../version';

const program = new Command();

program
  .name('testsculpt')
  .description('Turn your code into a living suite of unit tests')
  .version(version);

program
  .command('init')
  .description('Initialize TestSculpt in the current project')
  .option('-r, --runner <runner>', 'Test runner (jest, mocha, vitest)')
  .option('-t, --test-dir <dir>', 'Test output directory')
  .option('-s, --source-glob <glob>', 'Source file glob pattern')
  .option('-f, --force', 'Overwrite existing config')
  .option('-y, --yes', 'Skip prompts and use defaults')
  .action(async (options) => {
    const { initCommand } = require('./InitCommand');
    await initCommand(process.cwd(), options);
  });

program
  .command('generate')
  .description('Generate test skeletons from source files')
  .option('-f, --file <file>', 'Generate for a specific file only')
  .option('-v, --verbose', 'Show detailed output')
  .option('-o, --optimize', 'Run test optimization after generation')
  .action(async (options) => {
    const { generateCommand } = require('./GenerateCommand');
    await generateCommand(process.cwd(), options);
  });

program
  .command('check')
  .description('Check for stale tests and enforce coverage thresholds')
  .option('-c, --coverage', 'Run tests and check coverage thresholds')
  .option('--strict', 'Exit with non-zero code if coverage is below threshold')
  .action(async (options) => {
    const { checkCommand } = require('./CheckCommand');
    await checkCommand(process.cwd(), options);
  });

program
  .command('watch')
  .description('Watch source files and regenerate tests on change')
  .option('--schedule <cron>', 'Cron expression for scheduled regeneration (e.g. "0 2 * * *")')
  .action(async (options) => {
    const { watchCommand } = require('./WatchCommand');
    await watchCommand(process.cwd(), options);
  });

program
  .command('dashboard')
  .description('Start the web dashboard')
  .option('-p, --port <port>', 'Dashboard server port')
  .option('-h, --host <host>', 'Dashboard server host')
  .action(async (options) => {
    const { dashboardCommand } = require('./DashboardCommand');
    await dashboardCommand(process.cwd(), options);
  });

program
  .command('optimize')
  .description('Optimize test suite by removing duplicate test cases')
  .action(async () => {
    const { ConfigManager } = require('../config/ConfigManager');
    const { getDatabase } = require('../db/DatabaseLayer');
    const { TestOptimizer } = require('../optimizer/TestOptimizer');
    const config = ConfigManager.load(process.cwd());
    const db = getDatabase(process.env.TESTSCULPT_DB_PATH || join(process.cwd(), '.testsculpt.sqlite'));
    const projectId = db.getOrCreateProject(process.cwd(), config);
    const optimizer = new TestOptimizer(db);
    const result = optimizer.optimize(projectId);
    console.log(`Optimization complete: removed ${result.removedDuplicates} duplicates.`);
    console.log(`Total test cases: ${result.totalCasesBefore} -> ${result.totalCasesAfter}`);
  });

program.parse(process.argv);