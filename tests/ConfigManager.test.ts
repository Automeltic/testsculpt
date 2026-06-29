import { ConfigManager, DEFAULT_CONFIG } from '../src/config/ConfigManager';
import { mkdtempSync, rmSync, existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

describe('ConfigManager', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'ts-cfg-'));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  test('should load defaults when no config exists', () => {
    const config = ConfigManager.load(tmpDir);
    expect(config.runner).toBe(DEFAULT_CONFIG.runner);
    expect(config.coverageThresholds.lines).toBe(DEFAULT_CONFIG.coverageThresholds.lines);
  });

  test('should save and load config', () => {
    const custom = { ...DEFAULT_CONFIG, runner: 'vitest' as const, testDir: '__tests__' };
    ConfigManager.save(tmpDir, custom);
    const loaded = ConfigManager.load(tmpDir);
    expect(loaded.runner).toBe('vitest');
    expect(loaded.testDir).toBe('__tests__');
  });

  test('should create default config file', () => {
    const path = ConfigManager.createDefault(tmpDir);
    expect(existsSync(path)).toBe(true);
  });

  test('should validate config', () => {
    const bad = { ...DEFAULT_CONFIG, runner: 'invalid' as any };
    const errors = ConfigManager.validate(bad);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toContain('Invalid runner');
  });

  test('should validate coverage thresholds', () => {
    const bad = {
      ...DEFAULT_CONFIG,
      coverageThresholds: { lines: 150, branches: 75, functions: 80 },
    };
    const errors = ConfigManager.validate(bad);
    expect(errors.some((e) => e.includes('lines'))).toBe(true);
  });

  test('should find config file', () => {
    ConfigManager.createDefault(tmpDir);
    const found = ConfigManager.findConfigFile(tmpDir);
    expect(found).not.toBeNull();
  });

  test('should ensure test directory exists', () => {
    const dir = ConfigManager.ensureTestDir(tmpDir, 'my-tests');
    expect(existsSync(dir)).toBe(true);
  });
});