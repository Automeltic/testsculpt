import { AIProposer } from '../src/ai/AIProposer';
import { FunctionParameter } from '../src/analyzer/SourceAnalyzer';

describe('AIProposer', () => {
  let proposer: AIProposer;

  beforeEach(() => {
    proposer = new AIProposer('');
  });

  test('should fall back to heuristic when no model', async () => {
    const cases = await proposer.proposeEdgeCases('add', [
      { name: 'a', type: 'number', optional: false, default: null },
      { name: 'b', type: 'number', optional: false, default: null },
    ], 'number');
    expect(cases.length).toBeGreaterThan(0);
    expect(cases.some((c) => c.description.includes('default'))).toBe(true);
  });

  test('should propose default case', async () => {
    const cases = await proposer.proposeEdgeCases('greet', [
      { name: 'name', type: 'string', optional: false, default: null },
    ], 'string');
    const defaultCase = cases.find((c) => c.description.includes('default'));
    expect(defaultCase).toBeDefined();
    expect(defaultCase!.input.length).toBe(1);
  });

  test('should propose null case', async () => {
    const cases = await proposer.proposeEdgeCases('fn', [
      { name: 'x', type: 'string', optional: true, default: null },
    ], 'string');
    expect(cases.some((c) => c.description.includes('null'))).toBe(true);
  });

  test('should propose empty case', async () => {
    const cases = await proposer.proposeEdgeCases('fn', [
      { name: 's', type: 'string', optional: false, default: null },
    ], 'string');
    const emptyCase = cases.find((c) => c.description.includes('empty'));
    expect(emptyCase).toBeDefined();
    expect(emptyCase!.input[0]).toBe('');
  });

  test('should propose boundary case for numbers', async () => {
    const cases = await proposer.proposeEdgeCases('fn', [
      { name: 'n', type: 'number', optional: false, default: null },
    ], 'number');
    const boundaryCase = cases.find((c) => c.description.includes('boundary'));
    expect(boundaryCase).toBeDefined();
  });

  test('should propose error case', async () => {
    const cases = await proposer.proposeEdgeCases('fn', [
      { name: 'n', type: 'number', optional: false, default: null },
    ], 'number');
    expect(cases.some((c) => c.description.includes('error'))).toBe(true);
  });

  test('should handle functions with no parameters', async () => {
    const cases = await proposer.proposeEdgeCases('fn', [], 'void');
    expect(cases.length).toBeGreaterThan(0);
  });

  test('should init with non-existent model path', async () => {
    const p = new AIProposer('/nonexistent/model.onnx');
    const result = await p.init();
    expect(result).toBe(false);
  });
});