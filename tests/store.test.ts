import { beforeEach, describe, expect, it } from "vitest";
import {
  BACKUP_KEY,
  cleanText,
  DRAFT_KEY,
  hasDraft,
  LEGACY_KEY,
  loadData,
  loadDraft,
  loadTheme,
  MAX_DONE,
  MAX_TEXT,
  parseData,
  saveData,
  saveDraft,
  STORAGE_KEY,
} from "../src/store";
import type { AppData } from "../src/types";

const sample = (): AppData => ({
  version: 2,
  todos: [
    { id: "t1", title: "見積もりを頼む🏠", createdAt: 1, priority: "high", due: "2026-12-20" },
    { id: "t2", title: "鍵を返す", createdAt: 2, priority: "mid" },
  ],
  done: [{ id: "t0", title: "前のこと", doneAt: 0 }],
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("cleanText", () => {
  it("改行と連続空白をまとめて前後を落とす", () => {
    expect(cleanText("  a\n\n b\t c  ")).toBe("a b c");
  });
  it("長すぎる文は文字数で切り、絵文字を壊さない", () => {
    const long = "😀".repeat(MAX_TEXT + 5);
    expect(Array.from(cleanText(long))).toHaveLength(MAX_TEXT);
    expect(cleanText(long).endsWith("😀")).toBe(true);
  });
});

describe("parseData", () => {
  it("保存→読み込みで元に戻る", () => {
    expect(parseData(JSON.stringify(sample()))).toEqual(sample());
  });
  it("壊れた JSON・知らない版は null", () => {
    expect(parseData("{")).toBeNull();
    expect(parseData(JSON.stringify({ ...sample(), version: 3 }))).toBeNull();
    expect(parseData(JSON.stringify({ version: 2, done: [] }))).toBeNull();
  });
  it("優先度の無い項目は中、読めない期限は外す", () => {
    const raw = JSON.stringify({ version: 2, todos: [{ id: "a", title: "x", createdAt: 1, priority: "max", due: "12/20" }], done: [] });
    expect(parseData(raw)?.todos).toEqual([{ id: "a", title: "x", createdAt: 1, priority: "mid" }]);
  });
  it("読めないリンクは外し、http(s) のリンクは残す", () => {
    const todo = (url: string) => ({ id: "a", title: "x", createdAt: 1, priority: "mid", url });
    const raw = JSON.stringify({ version: 2, todos: [todo("https://example.com/"), { ...todo("javascript:alert(1)"), id: "b" }], done: [] });
    expect(parseData(raw)?.todos).toEqual([todo("https://example.com/"), { id: "b", title: "x", createdAt: 1, priority: "mid" }]);
  });
  it("壊れた項目だけ捨てる", () => {
    const raw = JSON.stringify({ ...sample(), todos: [{ id: "x", title: "" }, ...sample().todos] });
    expect(parseData(raw)?.todos).toEqual(sample().todos);
  });
  it("版1の今やることは一覧の1件に読み替え、最初の一手は捨てる", () => {
    const v1 = {
      version: 1,
      current: { id: "t1", title: "見積もり", firstStep: "サイトを開く", createdAt: 5 },
      done: [{ id: "t0", title: "前", doneAt: 0 }],
    };
    expect(parseData(JSON.stringify(v1))).toEqual({
      version: 2,
      todos: [{ id: "t1", title: "見積もり", createdAt: 5, priority: "mid" }],
      done: [{ id: "t0", title: "前", doneAt: 0 }],
    });
    expect(parseData(JSON.stringify({ ...v1, current: null }))?.todos).toEqual([]);
    expect(parseData(JSON.stringify({ ...v1, current: { id: "x", title: "" } }))).toBeNull();
  });
  it("壊れた済み記録だけ捨て、上限で切る", () => {
    const done = Array.from({ length: MAX_DONE + 3 }, (_, i) => ({ id: `d${i}`, title: "x", doneAt: i }));
    const raw = JSON.stringify({ ...sample(), done: [{ id: "bad" }, ...done] });
    const parsed = parseData(raw);
    expect(parsed?.done).toHaveLength(MAX_DONE);
    expect(parsed?.done[0].id).toBe("d0");
  });
});

describe("loadData / saveData", () => {
  it("何も無ければ空で始まる", () => {
    expect(loadData(localStorage)).toEqual({ version: 2, todos: [], done: [] });
  });
  it("保存したものを読める", () => {
    expect(saveData(sample(), localStorage)).toBe(true);
    expect(loadData(localStorage)).toEqual(sample());
  });
  it("読めないデータは退避してから空で始める", () => {
    localStorage.setItem(STORAGE_KEY, "壊れた");
    expect(loadData(localStorage).todos).toEqual([]);
    expect(localStorage.getItem(BACKUP_KEY)).toBe("壊れた");
  });
  it("版2が無ければ版1の置き場を読み替え、保存は版2の置き場にだけ書く", () => {
    const v1 = JSON.stringify({ version: 1, current: { id: "t1", title: "a", firstStep: "b", createdAt: 1 }, done: [] });
    localStorage.setItem(LEGACY_KEY, v1);
    const data = loadData(localStorage);
    expect(data.todos.map((t) => t.title)).toEqual(["a"]);
    saveData(data, localStorage);
    expect(localStorage.getItem(LEGACY_KEY)).toBe(v1);
    expect(loadData(localStorage)).toEqual(data);
  });
  it("版2があれば、古いタブが版1の置き場を書き換えても版2を読む", () => {
    saveData(sample(), localStorage);
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ version: 1, current: null, done: [] }));
    expect(loadData(localStorage)).toEqual(sample());
  });
  it("保存先が無いときは空で始まり、保存は false", () => {
    expect(loadData(null).todos).toEqual([]);
    expect(saveData(sample(), null)).toBe(false);
  });
});

describe("theme", () => {
  it("既定はライト", () => {
    expect(loadTheme(localStorage)).toBe("light");
    localStorage.setItem("hitotsume:theme", "dark");
    expect(loadTheme(localStorage)).toBe("dark");
  });
});

describe("draft", () => {
  it("書きかけを残して読み戻せる。空になると無くなる", () => {
    saveDraft({ add: "", edit: { id: "t1", title: "メールを開く", due: "2026-12-20", priority: "high", url: "" } }, sessionStorage);
    expect(loadDraft(sessionStorage)).toEqual({ add: "", edit: { id: "t1", title: "メールを開く", due: "2026-12-20", priority: "high", url: "" } });
    expect(hasDraft(sessionStorage)).toBe(true);
    saveDraft({ add: "", edit: null }, sessionStorage);
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(hasDraft(sessionStorage)).toBe(false);
  });
  it("空白だけの書きかけは書きかけとみなさない", () => {
    saveDraft({ add: "  ", edit: null }, sessionStorage);
    expect(hasDraft(sessionStorage)).toBe(false);
  });
  it("版1の書きかけは読まない", () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ mode: "next", taskId: "t1", title: "", firstStep: "x" }));
    expect(loadDraft(sessionStorage)).toBeNull();
  });
});
