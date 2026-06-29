import { existsSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { ConfigManager, TestSculptConfig, DEFAULT_CONFIG } from '../config/ConfigManager';
import { DatabaseLayer, getDatabase } from '../db/DatabaseLayer';
import inquirer from 'inquirer';

export interface InitOptions {
  runner?: string;
  testDir?: string;
  sourceGlob?: string;
  force?: boolean;
  yes?: boolean;
}

export async function initCommand(rootPath: string, options: InitOptions): Promise<void> {
  const configPath = join(rootPath, '.testsculptrc.yaml');
  if (existsSync(configPath) && !options.force) {
    console.log('.testsculptrc.yaml already exists. Use --force to overwrite.');
    return;
  }

  let config: TestSculptConfig = { ...DEFAULT_CONFIG };

  if (!options.yes) {
    const answers = await inquirer.prompt([
      {
        type: 'list',
        name: 'runner',
        message: 'Which test runner would you like to use?',
        choices: ['jest', 'mocha', 'vitest'],
        default: options.runner || 'jest',
      },
      {
        type: 'input',
        name: 'testDir',
        message: 'Where should tests be generated?',
        default: options.testDir || 'tests',
      },
      {
        type: 'input',
        name: 'sourceGlob',
        message: 'Source file glob pattern:',
        default: options.sourceGlob || 'src/**/*.{ts,js,tsx,jsx}',
      },
      {
        type: 'number',
        name: 'linesThreshold',
        message: 'Line coverage threshold (%)',
        default: 80,
      },
      {
        type: 'number',
        name: 'branchThreshold',
        message: 'Branch coverage threshold (%)',
        default: 75,
      },
    ]);
    config.runner = answers.runner;
    config.testDir = answers.testDir;
    config.sourceGlob = answers.sourceGlob;
    config.coverageThresholds.lines = answers.linesThreshold;
    config.coverageThresholds.branches = answers.branchThreshold;
  } else {
    if (options.runner) config.runner = options.runner as TestSculptConfig['runner'];
    if (options.testDir) config.testDir = options.testDir;
    if (options.sourceGlob) config.sourceGlob = options.sourceGlob;
  }

  const errors = ConfigManager.validate(config);
  if (errors.length > 0) {
    console.error('Config errors:');
    errors.forEach((e) => console.error(' - ' + e));
    process.exit(1);
  }

  ConfigManager.save(rootPath, config);
  ConfigManager.ensureTestDir(rootPath, config.testDir);
  console.log(`Created ${join(rootPath, '.testsculptrc.yaml')}`);
  console.log(`Created test directory: ${config.testDir}/`);

  // Initialize database
  const dbPath = process.env.TESTSCULPT_DB_PATH || join(rootPath, '.testsculpt.sqlite');
  const db = getDatabase(dbPath);
  db.getOrCreateProject(rootPath, config as unknown as Record<string, unknown>);
  console.log(`Initialized SQLite database: ${dbPath}`);

  // Create runner config snippet
  const adapter = require('../generator/TestGenerator').getAdapter(config.runner);
  const snippet = adapter.configSnippet();
  let snippetPath = '';
  if (config.runner === 'jest') {
    snippetPath = join(rootPath, 'jest.config.js');
  } else if (config.runner === 'vitest') {
    snippetPath = join(rootPath, 'vitest.config.ts');
  } else {
    snippetPath = join(rootPath, '.mocharc.json');
  }
  writeFileSync(snippetPath, snippet, 'utf-8');
  console.log(`Created ${config.runner} config: ${snippetPath}`);

  // Copy .env.example if missing
  const envExample = join(rootPath, '.env.example');
  if (!existsSync(envExample)) {
    const template = `# TestSculpt Environment Configuration
TESTSCULPT_AI_MODEL_PATH=
TESTSCULPT_AI_MODEL_ID=codebert-tiny-onnx
TESTSCULPT_LOG_LEVEL=info
TESTSCULPT_DB_PATH=
TESTSCULPT_DASHBOARD_PORT=4173
TESTSCULPT_DASHBOARD_HOST=localhost
`;
    writeFileSync(envExample, template, 'utf-8');
    console.log('Created .env.example');
  }

  console.log('\nTestSculpt initialized successfully!');
  console.log('Run "testsculpt generate" to generate test skeletons.');
}