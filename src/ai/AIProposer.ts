import { existsSync } from 'fs';
import { FunctionParameter } from '../analyzer/SourceAnalyzer';

export interface EdgeCase {
  description: string;
  input: unknown[];
  expectedOutput: unknown;
}

export class AIProposer {
  private modelPath: string;
  private session: any = null;
  private initialized = false;

  constructor(modelPath: string = '') {
    this.modelPath = modelPath;
  }

  async init(): Promise<boolean> {
    if (this.initialized) return this.session !== null;
    this.initialized = true;

    const path = this.modelPath || process.env.TESTSCULPT_AI_MODEL_PATH || '';
    if (!path || !existsSync(path)) {
      return false;
    }
    try {
      const ort = require('onnxruntime-node');
      this.session = await ort.InferenceSession.create(path);
      return true;
    } catch {
      this.session = null;
      return false;
    }
  }

  async proposeEdgeCases(
    functionName: string,
    parameters: FunctionParameter[],
    returnType: string
  ): Promise<EdgeCase[]> {
    const hasModel = await this.init();
    if (hasModel) {
      try {
        return await this.modelPropose(functionName, parameters, returnType);
      } catch {
        // fall back to heuristic
      }
    }
    return this.heuristicPropose(functionName, parameters, returnType);
  }

  private async modelPropose(
    functionName: string,
    parameters: FunctionParameter[],
    returnType: string
  ): Promise<EdgeCase[]> {
    if (!this.session) return this.heuristicPropose(functionName, parameters, returnType);
    const ort = require('onnxruntime-node');
    const inputText = `${functionName}(${parameters.map((p) => p.name).join(', ')}): ${returnType}`;
    const inputTensor = this.tokenize(inputText);
    const feeds: Record<string, any> = {};
    const inputName = this.session.inputNames[0];
    feeds[inputName] = new ort.Tensor('int64', inputTensor, [inputTensor.length]);
    const result = await this.session.run(feeds);
    const outputName = this.session.outputNames[0];
    const output = result[outputName].data as Float32Array;
    const categories = ['null', 'empty', 'boundary', 'error', 'default'] as const;
    const threshold = 0.5;
    const selected = categories.filter((_, idx) => output[idx] > threshold);
    return this.heuristicPropose(functionName, parameters, returnType, selected.length > 0 ? selected : undefined);
  }

  private tokenize(text: string): BigInt64Array {
    const tokens = text.split('').map((c) => c.charCodeAt(0) % 1000);
    return BigInt64Array.from(tokens.map((n) => BigInt(n)));
  }

  private heuristicPropose(
    functionName: string,
    parameters: FunctionParameter[],
    returnType: string,
    categories?: string[]
  ): EdgeCase[] {
    const cases: EdgeCase[] = [];
    const cats = categories || ['null', 'empty', 'boundary', 'error', 'default'];

    const defaultInputs = parameters.map((p) => this.defaultValue(p));

    if (cats.includes('default')) {
      cases.push({
        description: `should return expected result for default inputs: ${functionName}(${defaultInputs.map((i) => JSON.stringify(i)).join(', ')})`,
        input: defaultInputs,
        expectedOutput: this.defaultValueForType(returnType),
      });
    }

    if (cats.includes('null')) {
      const nullInputs = parameters.map((p) => p.optional ? null : this.defaultValue(p));
      cases.push({
        description: `should handle null input for ${functionName}`,
        input: nullInputs,
        expectedOutput: null,
      });
    }

    if (cats.includes('empty')) {
      const emptyInputs = parameters.map((p) => {
        if (p.type.includes('string') || p.type === 'any') return '';
        if (p.type.includes('[]') || p.type.includes('Array')) return [];
        if (p.type.includes('number')) return 0;
        if (p.type.includes('boolean')) return false;
        if (p.type.includes('object') || p.type.includes('{')) return {};
        return null;
      });
      cases.push({
        description: `should handle empty input for ${functionName}`,
        input: emptyInputs,
        expectedOutput: this.defaultValueForType(returnType),
      });
    }

    if (cats.includes('boundary')) {
      const boundaryInputs = parameters.map((p) => {
        if (p.type.includes('number')) {
          return Math.random() > 0.5 ? Number.MAX_SAFE_INTEGER : Number.MIN_SAFE_INTEGER;
        }
        if (p.type.includes('string') || p.type === 'any') {
          return 'a'.repeat(1000);
        }
        return this.defaultValue(p);
      });
      cases.push({
        description: `should handle boundary values for ${functionName}`,
        input: boundaryInputs,
        expectedOutput: this.defaultValueForType(returnType),
      });
    }

    if (cats.includes('error')) {
      const errorInputs = parameters.map((p) => {
        if (p.type.includes('number')) return NaN;
        if (p.type.includes('string')) return undefined;
        return this.defaultValue(p);
      });
      cases.push({
        description: `should handle error/invalid inputs for ${functionName}`,
        input: errorInputs,
        expectedOutput: undefined,
      });
    }

    return cases;
  }

  private defaultValue(p: FunctionParameter): unknown {
    if (p.default !== null) {
      try {
        return JSON.parse(p.default);
      } catch {
        return p.default;
      }
    }
    return this.defaultValueForType(p.type, p.optional);
  }

  private defaultValueForType(type: string, optional = false): unknown {
    if (optional) return undefined;
    if (type.includes('string')) return '';
    if (type.includes('number')) return 0;
    if (type.includes('boolean')) return false;
    if (type.includes('[]') || type.includes('Array')) return [];
    if (type.includes('Promise<')) return null;
    if (type.includes('void')) return undefined;
    if (type.includes('null')) return null;
    if (type.includes('undefined')) return undefined;
    if (type.includes('object') || type.includes('{')) return {};
    return null;
  }
}