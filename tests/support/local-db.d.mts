export function startDatabase(port?: number): Promise<{ url: string; stop: () => Promise<void> }>;
