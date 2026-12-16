export const ANON: string;
export const SERVICE: string;
export function sign(p: object): string;
export function startStandin(port?: number): Promise<{
  url: string;
  admin: (q: string, a?: unknown[]) => Promise<Record<string, unknown>[]>;
  stop: () => Promise<void>;
}>;
