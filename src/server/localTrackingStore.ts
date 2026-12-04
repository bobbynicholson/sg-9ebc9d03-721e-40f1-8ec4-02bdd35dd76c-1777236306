import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isLocalTrackingMode, type LocalTrackingTable } from "@/lib/localTrackingMode";

export type LocalTrackingRow = Record<string, any> & { driver_id: string; company_id: string };
const root = path.join(process.cwd(), "tmp", "local-tracking");
function directory(companyId: string, table: LocalTrackingTable) {
  if (!isLocalTrackingMode()) throw new Error("Local GPS storage is disabled outside development.");
  if (!/^[a-zA-Z0-9_-]+$/.test(companyId)) throw new Error("Invalid company identifier.");
  return path.join(root, companyId, table);
}

export async function saveLocalTrackingRow(table: LocalTrackingTable, row: LocalTrackingRow) {
  const dir = directory(row.company_id, table);
  if (!/^[a-zA-Z0-9_-]+$/.test(row.driver_id)) throw new Error("Invalid staff identifier.");
  await mkdir(dir, { recursive: true });
  const id = table === "gps_tracking" ? randomUUID() : row.driver_id;
  const target = path.join(dir, `${id}.json`);
  const temporary = path.join(dir, `${id}.${randomUUID()}.tmp`);
  await writeFile(temporary, JSON.stringify({ ...row, id, source: "local-test" }), { mode: 0o600 });
  await rename(temporary, target);
}

export async function readLocalTrackingRows(companyId: string, table: LocalTrackingTable): Promise<LocalTrackingRow[]> {
  const dir = directory(companyId, table);
  let files: string[];
  try { files = await readdir(dir); }
  catch (error: any) { if (error.code === "ENOENT") return []; throw error; }
  return Promise.all(files.filter((file) => file.endsWith(".json")).map(async (file) => JSON.parse(await readFile(path.join(dir, file), "utf8"))));
}
