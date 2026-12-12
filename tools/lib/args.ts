// Command-line options for the tools: --name value, --name=value and bare --flags.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

export function args(argv: string[]) {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      positional.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    if (eq > 0) values.set(a.slice(2, eq), a.slice(eq + 1));
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) values.set(a.slice(2), argv[++i]);
    else flags.add(a.slice(2));
  }
  return {
    positional,
    has: (name: string) => values.has(name) || flags.has(name),
    flag: (name: string) => flags.has(name) || values.get(name) === 'true',
    string: (name: string, fallback: string) => values.get(name) ?? fallback,
    optional: (name: string) => values.get(name),
    number: (name: string, fallback: number) => (values.has(name) ? Number(values.get(name)) : fallback),
    /** "1-200" or "3,5,9" as a list of numbers. */
    range: (name: string): number[] | undefined => {
      const v = values.get(name);
      if (!v) return undefined;
      if (v.includes('-')) {
        const [a, b] = v.split('-').map(Number);
        return Array.from({ length: b - a + 1 }, (_, i) => a + i);
      }
      return v.split(',').map(Number);
    },
  };
}
