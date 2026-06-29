import { cosmiconfigSync } from 'cosmiconfig';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface TestSculptConfig {
  runner: 'jest' | 'mocha' | 'vitest';
  sourceGlob: string;
  testDir: string;
  coverageThresholds: {
    lines: number;
    branches: number;
    functions: number;
  };
  aiModelPath: string;
  watch: boolean;
  schedule: string | null;
  manualOverrideMarker: string;
  excludeGlob: string[];
  mockAllImports: boolean;
}

export const DEFAULT_CONFIG: TestSculptConfig = {
  runner: 'jest',
  sourceGlob: 'src/**/*.{ts,js,tsx,jsx}',
  testDir: 'tests',
  coverageThresholds: {
    lines: 80,
    branches: 75,
    functions: 80,
  },
  aiModelPath: '',
  watch: false,
  schedule: null,
  manualOverrideMarker: '@testsculpt-manual',
  excludeGlob: ['node_modules/**', 'dist/**', 'coverage/**'],
  mockAllImports: true,
};

const CONFIG_FILENAMES = [
  '.testsculptrc',
  '.testsculptrc.json',
  '.testsculptrc.yaml',
  '.testsculptrc.yml',
  'testsculpt.config.js',
];

export class ConfigManager {
  static load(rootPath: string): TestSculptConfig {
    const explorer = cosmiconfigSync('testsculpt', {
      searchPlaces: [
        '.testsculptrc',
        '.testsculptrc.json',
        '.testsculptrc.yaml',
        '.testsculptrc.yml',
        '.testsculptrc.js',
        'testsculpt.config.js',
      ],
    });
    const result = explorer.search(rootPath);
    let config: TestSculptConfig = { ...DEFAULT_CONFIG };
    if (result && result.config) {
      config = { ...config, ...result.config };
      if (result.config.coverageThresholds) {
        config.coverageThresholds = {
          ...DEFAULT_CONFIG.coverageThresholds,
          ...result.config.coverageThresholds,
        };
      }
    }
    // env overrides
    if (process.env.TESTSCULPT_AI_MODEL_PATH) {
      config.aiModelPath = process.env.TESTSCULPT_AI_MODEL_PATH;
    }
    return config;
  }

  static save(rootPath: string, config: TestSculptConfig): string {
    const yamlPath = join(rootPath, '.testsculptrc.yaml');
    writeFileSync(yamlPath, stringifyYaml(config), 'utf-8');
    return yamlPath;
  }

  static createDefault(rootPath: string): string {
    const config: TestSculptConfig = { ...DEFAULT_CONFIG };
    return this.save(rootPath, config);
  }

  static loadFromPath(path: string): TestSculptConfig {
    if (!existsSync(path)) return { ...DEFAULT_CONFIG };
    const content = readFileSync(path, 'utf-8');
    if (path.endsWith('.json')) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(content) };
    }
    return { ...DEFAULT_CONFIG, ...parseYaml(content) };
  }

  static findConfigFile(rootPath: string): string | null {
    for (const name of CONFIG_FILENAMES) {
      const p = join(rootPath, name);
      if (existsSync(p)) return p;
    }
    return null;
  }

  static validate(config: TestSculptConfig): string[] {
    const errors: string[] = [];
    if (!['jest', 'mocha', 'vitest'].includes(config.runner)) {
      errors.push(`Invalid runner: ${config.runner}. Must be jest, mocha, or vitest.`);
    }
    if (config.coverageThresholds.lines < 0 || config.coverageThresholds.lines > 100) {
      errors.push('coverageThresholds.lines must be between 0 and 100');
    }
    if (config.coverageThresholds.branches < 0 || config.coverageThresholds.branches > 100) {
      errors.push('coverageThresholds.branches must be between 0 and 100');
    }
    if (config.coverageThresholds.functions < 0 || config.coverageThresholds.functions > 100) {
      errors.push('coverageThresholds.functions must be between 0 and 100');
    }
    return errors;
  }

  static ensureTestDir(rootPath: string, testDir: string): string {
    const fullPath = join(rootPath, testDir);
    if (!existsSync(fullPath)) {
      mkdirSync(fullPath, { recursive: true });
    }
    return fullPath;
  }
}