import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hasOwnItems, loadBackup, oldDailyFiles, parseBackupItems, saveBackup } from "../helper/backup";
import { collectItems, formatBackupAt, looksWiped, parseBackup, restoreItems } from "../src/dashboard/backup";

function memoryStorage(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
  };
}

describe("ページ側の控え", () => {
  it("試し書きとアイコンの控えは預けない", () => {
    const s = memoryStorage({ "hitotsume:links": "[]", "hitotsume:probe": "1", "hitotsume:icons": "{}", "formation:theme": "light" });
    expect(collectItems(s)).toEqual({ "hitotsume:links": "[]", "formation:theme": "light" });
  });

  it("ひとつめの保存が1つも無く控えにはあるときだけ、消えたとみなす", () => {
    const backup = { "hitotsume:v1": "{}", "formation:theme": "light" };
    expect(looksWiped([], backup)).toBe(true);
    // ほかのアプリが先に書いていても、ひとつめの保存が無ければ消えたとみなす
    expect(looksWiped(["formation:theme", "hitotsume:probe"], backup)).toBe(true);
    expect(looksWiped(["hitotsume:v1"], backup)).toBe(false);
    // 初めて使うとき（控えにひとつめの保存が無い）は案内を出さない
    expect(looksWiped([], { "formation:theme": "light" })).toBe(false);
  });

  it("戻すときは今ある値を上書きしない", () => {
    const s = memoryStorage({ "hitotsume:theme": "dark" });
    expect(restoreItems(s, { "hitotsume:theme": "light", "hitotsume:links": "[1]" })).toBe(1);
    expect(s.getItem("hitotsume:theme")).toBe("dark");
    expect(s.getItem("hitotsume:links")).toBe("[1]");
  });

  it("係の返事を読み、文字列でない値は捨てる", () => {
    expect(parseBackup({ ok: true, at: "2026-12-17T03:40:00Z", data: { items: { a: "1", b: 2 } } })).toEqual({ at: "2026-12-17T03:40:00Z", items: { a: "1" } });
    expect(parseBackup({ ok: false, reason: "none" })).toBeNull();
  });

  it("控えの時刻は「12月17日 12:40」の形", () => {
    expect(formatBackupAt(new Date(2026, 11, 17, 12, 40).toISOString())).toBe("12月17日 12:40");
    expect(formatBackupAt("x")).toBe("");
  });
});

describe("係側の控え", () => {
  it("文字列の表だけを通す", () => {
    expect(parseBackupItems({ items: { a: "1" } })).toEqual({ a: "1" });
    expect(parseBackupItems({ items: { a: 1 } })).toBeNull();
    expect(parseBackupItems({ items: [] })).toBeNull();
    expect(parseBackupItems(null)).toBeNull();
  });

  it("ひとつめ自身の保存が無い中身は控えにしない", () => {
    expect(hasOwnItems({ "formation:theme": "light" })).toBe(false);
    expect(hasOwnItems({ "hitotsume:icons": "{}" })).toBe(false);
    expect(hasOwnItems({ "hitotsume:links": "[]" })).toBe(true);
  });

  it("日ごとの控えは新しい30日ぶんを残す", () => {
    const names = Array.from({ length: 32 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}.json`);
    expect(oldDailyFiles([...names, "latest.json"])).toEqual(["2026-11-02.json", "2026-11-01.json"]);
  });

  it("書いて読み戻せる", async () => {
    const dir = await mkdtemp(join(tmpdir(), "hitotsume-backup-"));
    try {
      await saveBackup(dir, { "hitotsume:links": "[]" }, "2026-12-17", new Date("2026-12-17T03:40:00Z"));
      expect(await loadBackup(dir)).toEqual({ at: "2026-12-17T03:40:00.000Z", items: { "hitotsume:links": "[]" } });
      expect((await readdir(dir)).sort()).toEqual(["2026-12-17.json", "latest.json"]);
      expect(JSON.parse(await readFile(join(dir, "2026-12-17.json"), "utf8")).items).toEqual({ "hitotsume:links": "[]" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
