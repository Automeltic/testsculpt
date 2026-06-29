import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

export const FIXTURES_DIR = join(__dirname, '..', 'fixtures');

export function readFixture(name: string): string {
  const path = join(FIXTURES_DIR, name);
  if (!existsSync(path)) throw new Error(`Fixture not found: ${path}`);
  return readFileSync(path, 'utf-8');
}

export function fixturePath(name: string): string {
  return join(FIXTURES_DIR, name);
}