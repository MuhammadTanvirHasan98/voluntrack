import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
const modules = new Map();
// Execute server TypeScript with its server-only marker stubbed. All MongoDB
// operations still use the real official driver; no fake transaction behavior.
export function loadServer(filename) {
  const path = resolve(filename);
  if (modules.has(path)) return modules.get(path).exports;
  const module = { exports: {} };
  modules.set(path, module);
  const nativeRequire = createRequire(path);
  const require = (name) => {
    if (name === 'server-only') return {};
    if (name.startsWith('.')) {
      const target = resolve(dirname(path), name);
      if (existsSync(target + '.ts')) return loadServer(target + '.ts');
    }
    return nativeRequire(name);
  };
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  new Function('require', 'module', 'exports', outputText)(
    require,
    module,
    module.exports,
  );
  return module.exports;
}
