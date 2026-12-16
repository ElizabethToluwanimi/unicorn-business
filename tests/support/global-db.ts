import { startDatabase } from "./local-db.mjs";
export default async function setup({ provide }: { provide: (k: "databaseUrl", v: string) => void }) {
  const d = await startDatabase();
  provide("databaseUrl", d.url);
  return d.stop;
}
