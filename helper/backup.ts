// 画面から届いた保存（localStorage）の控えを PC のファイルに残す。
// ブラウザが github.io の保存を丸ごと消しても、ここから戻せるようにする（2026-12-17 に実際に消えた）
import { mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
const MAX_KEYS = 500;
const MAX_KEY_LENGTH = 200;
/** 日ごとの控えを残す日数 */
export const KEEP_DAYS = 30;

export type Backup = { at: string; items: Record<string, string> };

/** 届いた中身が「文字列のキー → 文字列の値」の表で、大きすぎないときだけ通す */
export function parseBackupItems(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const items = (raw as { items?: unknown }).items;
  if (!items || typeof items !== "object" || Array.isArray(items)) return null;
  const entries = Object.entries(items as Record<string, unknown>);
  if (entries.length > MAX_KEYS) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of entries) {
    if (!k || k.length > MAX_KEY_LENGTH || typeof v !== "string") return null;
    out[k] = v;
  }
  return out;
}

/**
 * ひとつめ自身の保存が1つも無い控えは受け取らない。ブラウザが保存を消した直後の空の中身で、
 * 良い控えを上書きしないため（開いたままのタブが消えたあとに送ってくることがある）
 */
export function hasOwnItems(items: Record<string, string>): boolean {
  return Object.keys(items).some((k) => k.startsWith("hitotsume:") && k !== "hitotsume:probe" && k !== "hitotsume:icons");
}

/** 日ごとの控えのファイル名（2026-12-17.json）。latest.json などはこの形に当たらない */
const DAILY = /^\d{4}-\d{2}-\d{2}\.json$/;

/** 消してよい古い日ごとの控え。新しい順に keep 個を残す */
export function oldDailyFiles(names: string[], keep = KEEP_DAYS): string[] {
  return names
    .filter((n) => DAILY.test(n))
    .sort()
    .reverse()
    .slice(keep);
}

async function writeAtomic(path: string, text: string) {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, text, "utf8");
  await rename(tmp, path);
}

/** latest.json と、その日の控え（日付.json）を書き、古い日の控えを消す */
export async function saveBackup(dir: string, items: Record<string, string>, day: string, now = new Date()) {
  await mkdir(dir, { recursive: true });
  const text = JSON.stringify({ at: now.toISOString(), items } satisfies Backup);
  await writeAtomic(join(dir, "latest.json"), text);
  await writeAtomic(join(dir, `${day}.json`), text);
  for (const name of oldDailyFiles(await readdir(dir))) await unlink(join(dir, name)).catch(() => {});
}

export async function loadBackup(dir: string): Promise<Backup | null> {
  try {
    const v = JSON.parse(await readFile(join(dir, "latest.json"), "utf8")) as { at?: unknown };
    const items = parseBackupItems(v);
    if (!items || typeof v.at !== "string") return null;
    return { at: v.at, items };
  } catch {
    return null;
  }
}
