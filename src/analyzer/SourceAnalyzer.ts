import { createHash } from 'crypto';
import { readFileSync, existsSync } from 'fs';
import { basename, extname, relative, join } from 'path';
import { glob } from 'glob';

export interface FunctionParameter {
  name: string;
  type: string;
  optional: boolean;
  default: string | null;
}

export interface AnalyzedFunction {
  name: string;
  signature: string;
  parameters: FunctionParameter[];
  returnType: string;
  isExported: boolean;
  kind: 'function' | 'method' | 'arrow' | 'class';
  className?: string;
  isAsync: boolean;
}

export interface AnalyzedImport {
  moduleName: string;
  namedImports: string[];
  defaultImport: string | null;
  namespaceImport: string | null;
}

export interface AnalyzedFile {
  filePath: string;
  relativePath: string;
  fileHash: string;
  functions: AnalyzedFunction[];
  imports: AnalyzedImport[];
  exports: string[];
  isTypeScript: boolean;
}

export class SourceAnalyzer {
  private rootPath: string;
  private sourceGlob: string;
  private excludeGlob: string[];

  constructor(rootPath: string, sourceGlob: string, excludeGlob: string[] = []) {
    this.rootPath = rootPath;
    this.sourceGlob = sourceGlob;
    this.excludeGlob = excludeGlob;
  }

  findSourceFiles(): string[] {
    const allPatterns = [this.sourceGlob, ...this.excludeGlob.map((e) => `!${e}`)];
    return glob.sync(allPatterns, {
      cwd: this.rootPath,
      absolute: true,
      nodir: true,
      ignore: this.excludeGlob,
    });
  }

  hashFile(filePath: string): string {
    const content = readFileSync(filePath);
    return createHash('sha256').update(content).digest('hex');
  }

  async analyzeFile(filePath: string): Promise<AnalyzedFile> {
    const content = readFileSync(filePath, 'utf-8');
    const fileHash = createHash('sha256').update(content).digest('hex');
    const ext = extname(filePath);
    const isTypeScript = ext === '.ts' || ext === '.tsx';

    if (isTypeScript) {
      return this.analyzeTypeScript(filePath, content, fileHash);
    }
    return this.analyzeJavaScript(filePath, content, fileHash);
  }

  private analyzeTypeScript(
    filePath: string,
    content: string,
    fileHash: string
  ): AnalyzedFile {
    const ts = require('typescript');
    const sourceFile = ts.createSourceFile(
      basename(filePath),
      content,
      ts.ScriptTarget.Latest,
      true,
      extname(filePath) === '.tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );

    const functions: AnalyzedFunction[] = [];
    const imports: AnalyzedImport[] = [];
    const exports: string[] = [];

    const visit = (node: any, className?: string) => {
      if (ts.isImportDeclaration(node)) {
        const moduleSpecifier = node.moduleSpecifier.getText(sourceFile).replace(/['"]/g, '');
        const named: string[] = [];
        let defaultImport: string | null = null;
        let namespaceImport: string | null = null;
        if (node.importClause) {
          if (node.importClause.name) {
            defaultImport = node.importClause.name.getText(sourceFile);
          }
          if (node.importClause.namedBindings) {
            if (ts.isNamedImports(node.importClause.namedBindings)) {
              node.importClause.namedBindings.elements.forEach((el: any) => {
                const localName = el.name.getText(sourceFile);
                const importedName = el.propertyName ? el.propertyName.getText(sourceFile) : localName;
                named.push(`${importedName} as ${localName}`);
              });
            } else if (ts.isNamespaceImport(node.importClause.namedBindings)) {
              namespaceImport = node.importClause.namedBindings.name.getText(sourceFile);
            }
          }
        }
        imports.push({ moduleName: moduleSpecifier, namedImports: named, defaultImport, namespaceImport });
      }

      if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) {
        functions.push(this.extractFunction(node, sourceFile, ts, className, 'function'));
      }

      if (ts.isClassDeclaration(node)) {
        const clsName = node.name ? node.name.getText(sourceFile) : 'Anonymous';
        if (node.modifiers?.some((m: any) => m.kind === ts.SyntaxKind.ExportKeyword)) {
          exports.push(clsName);
        }
        node.members.forEach((member: any) => {
          if (ts.isMethodDeclaration(member) || ts.isFunctionExpression(member)) {
            functions.push(this.extractFunction(member, sourceFile, ts, clsName, 'method'));
          }
        });
      }

      if (ts.isExportAssignment(node)) {
        if (node.expression && ts.isIdentifier(node.expression)) {
          exports.push(node.expression.getText(sourceFile));
        }
      }

      if (ts.isVariableDeclaration(node)) {
        const isExported = node.modifiers?.some((m: any) => m.kind === ts.SyntaxKind.ExportKeyword);
        if (isExported) exports.push(node.name.getText(sourceFile));
        if (node.initializer && (ts.isFunctionExpression(node.initializer) || ts.isArrowFunction(node.initializer))) {
          functions.push(this.extractFunction(node, sourceFile, ts, className, 'arrow'));
        }
      }

      ts.forEachChild(node, (child: any) => visit(child, className));
    };

    visit(sourceFile);

    const relPath = relative(this.rootPath, filePath);

    return {
      filePath,
      relativePath: relPath,
      fileHash,
      functions,
      imports,
      exports,
      isTypeScript: true,
    };
  }

  private extractFunction(
    node: any,
    sourceFile: any,
    ts: any,
    className: string | undefined,
    kind: 'function' | 'method' | 'arrow'
  ): AnalyzedFunction {
    const name = node.name ? node.name.getText(sourceFile) : (kind === 'arrow' ? 'anonymous' : className || 'anonymous');
    const isExported = node.modifiers?.some((m: any) => m.kind === ts.SyntaxKind.ExportKeyword) || false;
    const isAsync = node.modifiers?.some((m: any) => m.kind === ts.SyntaxKind.AsyncKeyword) || false;

    const parameters: FunctionParameter[] = (node.parameters || []).map((p: any) => {
      const paramName = p.name.getText(sourceFile);
      let paramType = 'any';
      if (p.type) {
        paramType = p.type.getText(sourceFile);
      }
      const optional = p.questionToken !== undefined || p.initializer !== undefined;
      const defaultVal = p.initializer ? p.initializer.getText(sourceFile) : null;
      return { name: paramName, type: paramType, optional, default: defaultVal };
    });

    let returnType = 'any';
    if (node.type) {
      returnType = node.type.getText(sourceFile);
    } else if (isAsync && returnType === 'any') {
      returnType = 'Promise<any>';
    }

    const paramSigStr = parameters.map((p) => `${p.name}: ${p.type}${p.optional ? '?' : ''}`).join(', ');
    const signature = `${name}(${paramSigStr}): ${returnType}`;

    return {
      name,
      signature,
      parameters,
      returnType,
      isExported,
      kind,
      className,
      isAsync,
    };
  }

  private analyzeJavaScript(
    filePath: string,
    content: string,
    fileHash: string
  ): AnalyzedFile {
    // Lightweight JS parser using regex + simple heuristics
    const functions: AnalyzedFunction[] = [];
    const imports: AnalyzedImport[] = [];
    const exports: string[] = [];

    const funcRegex = /(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g;
    const arrowRegex = /(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?\(([^)]*)\)\s*=>/g;
    const requireRegex = /(?:const|let|var)\s+\{([^}]+)\}\s*=\s*require\(['"]([^'"]+)['"]\)/g;
    const requireDefaultRegex = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\(['"]([^'"]+)['"]\)/g;
    const moduleExportsRegex = /module\.exports\s*=\s*([A-Za-z_$][\w$]*)/g;
    const exportNamedRegex = /export\s+(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/g;

    let match: RegExpExecArray | null;
    while ((match = funcRegex.exec(content)) !== null) {
      const name = match[1];
      const paramsRaw = match[2];
      const params = this.parseJsParams(paramsRaw);
      const sig = `${name}(${params.map((p) => p.name).join(', ')})`;
      functions.push({
        name, signature: sig, parameters: params, returnType: 'any',
        isExported: match[0].startsWith('export'), kind: 'function', isAsync: match[0].includes('async '),
      });
    }
    while ((match = arrowRegex.exec(content)) !== null) {
      const name = match[1];
      const paramsRaw = match[2];
      const params = this.parseJsParams(paramsRaw);
      const sig = `${name}(${params.map((p) => p.name).join(', ')})`;
      functions.push({
        name, signature: sig, parameters: params, returnType: 'any',
        isExported: match[0].startsWith('export'), kind: 'arrow', isAsync: match[0].includes('async '),
      });
    }
    while ((match = requireRegex.exec(content)) !== null) {
      const named = match[1].split(',').map((s) => s.trim());
      imports.push({ moduleName: match[2], namedImports: named, defaultImport: null, namespaceImport: null });
    }
    while ((match = requireDefaultRegex.exec(content)) !== null) {
      imports.push({ moduleName: match[2], namedImports: [], defaultImport: match[1], namespaceImport: null });
    }
    while ((match = moduleExportsRegex.exec(content)) !== null) {
      exports.push(match[1]);
    }
    while ((match = exportNamedRegex.exec(content)) !== null) {
      exports.push(match[1]);
    }

    return {
      filePath,
      relativePath: relative(this.rootPath, filePath),
      fileHash,
      functions,
      imports,
      exports,
      isTypeScript: false,
    };
  }

  private parseJsParams(raw: string): FunctionParameter[] {
    if (!raw.trim()) return [];
    return raw.split(',').map((p) => {
      const trimmed = p.trim();
      const parts = trimmed.split('=').map((s) => s.trim());
      const name = parts[0].replace(/[{}\[\]]/g, '').trim();
      return {
        name: name || 'arg',
        type: 'any',
        optional: parts.length > 1,
        default: parts[1] || null,
      };
    });
  }

  async analyzeAll(): Promise<AnalyzedFile[]> {
    const files = this.findSourceFiles();
    const results: AnalyzedFile[] = [];
    for (const file of files) {
      try {
        const analyzed = await this.analyzeFile(file);
        results.push(analyzed);
      } catch (e) {
        console.warn(`Warning: could not analyze ${file}: ${(e as Error).message}`);
      }
    }
    return results;
  }

  isStale(filePath: string, lastHash: string): boolean {
    if (!existsSync(filePath)) return false;
    const currentHash = this.hashFile(filePath);
    return currentHash !== lastHash;
  }
}