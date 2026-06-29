import { DatabaseLayer, TestCaseRow } from '../db/DatabaseLayer';

export interface OptimizationResult {
  removedDuplicates: number;
  mergedCases: number;
  totalCasesBefore: number;
  totalCasesAfter: number;
}

export class TestOptimizer {
  private db: DatabaseLayer;

  constructor(db: DatabaseLayer) {
    this.db = db;
  }

  optimize(projectId: number): OptimizationResult {
    const cases = this.db.getAllTestCases(projectId);
    const before = cases.length;

    // Find duplicates by signature: description + input + expected_output
    const seen = new Map<string, TestCaseRow>();
    const toRemove: number[] = [];

    for (const tc of cases) {
      const key = `${tc.description}::${tc.input}::${tc.expected_output}::${tc.test_file_id}`;
      if (seen.has(key)) {
        toRemove.push(tc.id);
      } else {
        seen.set(key, tc);
      }
    }

    toRemove.forEach((id) => this.db.deleteTestCase(id));

    const after = before - toRemove.length;

    return {
      removedDuplicates: toRemove.length,
      mergedCases: 0,
      totalCasesBefore: before,
      totalCasesAfter: after,
    };
  }
}