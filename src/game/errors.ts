// Everything that went wrong on the page, for window.__game.errors() and the smoke test: uncaught errors, rejected
// promises, console.error (three.js reports shader failures there) and, separately, console.warn.

const errors: string[] = [];
const warnings: string[] = [];
const LIMIT = 200;

function push(list: string[], text: string): void {
  if (list.length < LIMIT) list.push(text);
}

function describe(value: unknown): string {
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function captureErrors(): void {
  window.addEventListener('error', (e) => push(errors, `error: ${e.message} (${e.filename}:${e.lineno})`));
  window.addEventListener('unhandledrejection', (e) => push(errors, `unhandled rejection: ${describe(e.reason)}`));
  const error = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    push(errors, `console.error: ${args.map(describe).join(' ')}`);
    error(...args);
  };
  const warn = console.warn.bind(console);
  console.warn = (...args: unknown[]) => {
    push(warnings, `console.warn: ${args.map(describe).join(' ')}`);
    warn(...args);
  };
}

export const capturedErrors = (): string[] => errors.slice();
export const capturedWarnings = (): string[] => warnings.slice();
