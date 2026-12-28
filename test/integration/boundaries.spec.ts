import { relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const allowed: Record<string, string[]> = {
  admin: [
    'users',
    'businesses',
    'memberships',
    'settings',
    'audit-logs',
    'analytics',
  ],
  memberships: ['users', 'businesses', 'auth'],
  auth: ['users'],
  'business-profile': ['users'],
  inventory: ['products'],
  orders: ['products', 'customers', 'inventory'],
  analytics: [
    'orders',
    'products',
    'inventory',
    'customers',
    'auth',
    'memberships',
  ],
  'sales-assistant': [
    'auth',
    'memberships',
    'business-profile',
    'products',
    'inventory',
    'customers',
    'orders',
  ],
};

const root = resolve('src');
const config = ts.readConfigFile('tsconfig.json', (path) =>
  ts.sys.readFile(path),
);
const { options, fileNames } = ts.parseJsonConfigFileContent(
  config.config,
  ts.sys,
  process.cwd(),
);

function sourcePath(file: string) {
  return relative(root, file).split(sep).join('/');
}

function isControllerFile(path: string) {
  return (
    path.startsWith('modules/') &&
    (path.includes('/controllers/') || path.endsWith('.controller.ts'))
  );
}

function checkDependency(from: string, to: string) {
  const [layer, owner, sublayer] = from.split('/');
  const [target, dependency, targetSublayer] = to.split('/');
  if (
    isControllerFile(from) &&
    (target === 'generated' ||
      to.startsWith('infrastructure/database/') ||
      (target === 'modules' &&
        dependency === owner &&
        targetSublayer === 'repositories'))
  ) {
    return 'Controllers must delegate persistence and Prisma access to services';
  }
  if (
    layer === 'modules' &&
    (sublayer === 'services' || sublayer === 'policies') &&
    target === 'modules' &&
    dependency === owner &&
    (targetSublayer === 'controllers' || to.endsWith('.controller.ts'))
  ) {
    return 'Services and policies cannot depend on controllers';
  }
  if (
    layer === 'modules' &&
    sublayer === 'repositories' &&
    target === 'modules' &&
    dependency === owner &&
    (targetSublayer === 'controllers' ||
      targetSublayer === 'services' ||
      to.endsWith('.controller.ts'))
  ) {
    return 'Repositories cannot depend on controllers or services';
  }
  if (
    layer === 'modules' &&
    owner === 'admin' &&
    (target === 'generated' || to.startsWith('infrastructure/database/')) &&
    !from.startsWith('modules/admin/repositories/')
  )
    return 'Keep admin persistence in access repositories';
  if (target !== 'modules') return;
  if (layer === 'infrastructure' || layer === 'common' || layer === 'config') {
    return 'Infrastructure and common code cannot depend on business modules';
  }
  if (layer === 'modules' && owner === dependency) return;
  if (to !== `modules/${dependency}/index.ts`)
    return 'Use the public module entry point';
  if (
    ['orders', 'inventory', 'customers', 'business-profile', 'admin'].includes(
      owner,
    ) &&
    ['auth', 'memberships'].includes(dependency)
  )
    return;
  if (layer === 'modules' && !allowed[owner]?.includes(dependency)) {
    return 'Dependency is outside the module matrix';
  }
}

it('resolves local dependencies and enforces backend boundaries without cycles', () => {
  const errors: string[] = [];
  const graph = new Map<string, string[]>();
  for (const file of fileNames) {
    const from = sourcePath(file);
    if (
      from.startsWith('generated/prisma/') ||
      from.startsWith('../') ||
      file.endsWith('.d.ts')
    )
      continue;
    const edges: string[] = [];
    graph.set(from, edges);
    const source = ts.sys.readFile(file);
    if (source === undefined) throw new Error(`Missing source: ${from}`);
    for (const { fileName: specifier } of ts.preProcessFile(source, true, true)
      .importedFiles) {
      if (!specifier.startsWith('.') && !specifier.startsWith('@/')) continue;
      const result = ts.resolveModuleName(
        specifier,
        file,
        options,
        ts.sys,
      ).resolvedModule;
      if (!result) {
        errors.push(`${from} cannot resolve ${specifier}`);
        continue;
      }
      const to = sourcePath(result.resolvedFileName);
      const violation = checkDependency(from, to);
      if (violation) errors.push(`${from} -> ${to}: ${violation}`);
      edges.push(to);
    }
  }

  const visited = new Set<string>();
  const stack = new Set<string>();
  function visit(file: string) {
    if (stack.has(file)) {
      errors.push(`Cycle: ${[...stack, file].join(' -> ')}`);
      return;
    }
    if (visited.has(file)) return;
    visited.add(file);
    stack.add(file);
    for (const dependency of graph.get(file) ?? []) visit(dependency);
    stack.delete(file);
  }
  expect(graph.has('main.ts')).toBe(true);
  for (const file of graph.keys()) visit(file);
  expect(errors).toEqual([]);
});
