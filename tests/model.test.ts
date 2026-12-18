import { describe, expect, it } from "vitest";
import { addTodo, completeTodo, countToday, editTodo, groupDone, removeTodo, sortTodos, undoTo } from "../src/model";
import { MAX_TODOS } from "../src/store";
import type { AppData } from "../src/types";

const empty = (): AppData => ({ version: 2, todos: [], done: [] });
const two = () => addTodo(addTodo(empty(), "a", "t1", 1)!, "b", "t2", 2)!;

describe("addTodo", () => {
  it("足した順に下へ並ぶ（空白は整える）", () => {
    const next = addTodo(two(), " 見積もり\nを頼む ", "t3", 3);
    expect(next?.todos.map((t) => t.title)).toEqual(["a", "b", "見積もり を頼む"]);
    expect(next?.todos[2]).toEqual({ id: "t3", title: "見積もり を頼む", createdAt: 3, priority: "mid" });
  });
  it("空白だけなら null", () => {
    expect(addTodo(empty(), "   ", "t1", 1)).toBeNull();
  });
  it("上限に達していたら null", () => {
    let d = empty();
    for (let i = 0; i < MAX_TODOS; i++) d = addTodo(d, `x${i}`, `t${i}`, i)!;
    expect(addTodo(d, "y", "over", 99)).toBeNull();
  });
});

describe("editTodo / removeTodo", () => {
  it("その項目だけ書き直す", () => {
    expect(editTodo(two(), "t2", { title: "c", due: "", priority: "mid", url: "" })?.todos.map((t) => t.title)).toEqual(["a", "c"]);
  });
  it("その項目だけ消す。記録には入れない", () => {
    const next = removeTodo(two(), "t1")!;
    expect(next.todos.map((t) => t.id)).toEqual(["t2"]);
    expect(next.done).toEqual([]);
  });
  it("ほかのタブで消えていたら null", () => {
    expect(editTodo(two(), "gone", { title: "c", due: "", priority: "mid", url: "" })).toBeNull();
    expect(removeTodo(two(), "gone")).toBeNull();
  });
  it("書き直しが空白だけなら null", () => {
    expect(editTodo(two(), "t1", { title: " ", due: "", priority: "mid", url: "" })).toBeNull();
  });
});

describe("期限と優先度", () => {
  it("足すときは優先度 中・期限なしで始まる", () => {
    expect(addTodo(empty(), "a", "t1", 1)!.todos[0]).toEqual({ id: "t1", title: "a", createdAt: 1, priority: "mid" });
  });
  it("書き直しで期限と優先度を付け外しする。読めない日付は期限なし", () => {
    const d = editTodo(two(), "t2", { title: "b", due: "2026-12-20", priority: "high", url: "" })!;
    expect(d.todos[1]).toMatchObject({ priority: "high", due: "2026-12-20" });
    expect(d.todos[0].priority).toBe("mid");
    expect("due" in editTodo(d, "t2", { title: "b", due: "", priority: "low", url: "" })!.todos[1]).toBe(false);
    expect(editTodo(d, "t2", { title: "b", due: "2026-02-30", priority: "mid", url: "" })!.todos[1].due).toBeUndefined();
  });
  it("並びは優先度→期限の近い順（期限なしは後ろ）→足した順", () => {
    const t = (id: string, priority: "high" | "mid" | "low", due?: string) => ({ id, title: id, createdAt: 0, priority, ...(due ? { due } : {}) });
    const list = [t("m-none", "mid"), t("l", "low", "2026-01-01"), t("m-late", "mid", "2026-12-31"), t("h", "high"), t("m-soon", "mid", "2026-12-01"), t("m-none2", "mid")];
    expect(sortTodos(list).map((x) => x.id)).toEqual(["h", "m-soon", "m-late", "m-none", "m-none2", "l"]);
  });
});

describe("completeTodo と undoTo", () => {
  it("済みにすると一覧から消え、記録の先頭に入る", () => {
    const done = completeTodo(two(), "t1", 99)!;
    expect(done.todos.map((t) => t.id)).toEqual(["t2"]);
    expect(done.done[0]).toEqual({ id: "t1", title: "a", doneAt: 99 });
  });
  it("ほかのタブで消えていたら null", () => {
    expect(completeTodo(two(), "gone", 99)).toBeNull();
  });
  it("直後なら元に戻せる", () => {
    const base = two();
    const done = completeTodo(base, "t1", 99)!;
    expect(undoTo(done, { before: base, after: done })).toEqual(base);
  });
  it("ほかのタブで変わったあとは戻さない", () => {
    const base = two();
    const done = completeTodo(base, "t1", 99)!;
    const other = addTodo(done, "c", "t3", 100)!;
    expect(undoTo(other, { before: base, after: done })).toBeNull();
  });
});

describe("countToday", () => {
  it("端末の時刻で今日の分だけ数える", () => {
    const noon = new Date(2026, 9, 19, 12).getTime();
    const done = [
      { id: "a", title: "x", doneAt: new Date(2026, 9, 19, 0, 0).getTime() },
      { id: "b", title: "x", doneAt: new Date(2026, 9, 19, 23, 59).getTime() },
      { id: "c", title: "x", doneAt: new Date(2026, 9, 18, 23, 59).getTime() },
      { id: "d", title: "x", doneAt: new Date(2026, 9, 20, 0, 0).getTime() },
    ];
    expect(countToday(done, noon)).toBe(2);
  });
});

describe("groupDone", () => {
  it("暦日ごとに束ね、日も中身も新しい順に並べる", () => {
    const at = (d: number, h: number) => new Date(2026, 9, d, h).getTime();
    const done = [
      { id: "a", title: "a", doneAt: at(18, 9) },
      { id: "b", title: "b", doneAt: at(19, 23) },
      { id: "c", title: "c", doneAt: at(19, 0) },
    ];
    expect(groupDone(done)).toEqual([
      { date: "2026-10-19", items: [done[1], done[2]] },
      { date: "2026-10-18", items: [done[0]] },
    ]);
    expect(groupDone([])).toEqual([]);
  });
});

describe("リンク", () => {
  it("書き直しでリンクを付け外しする。頭が無ければ https:// を補う", () => {
    const d = editTodo(two(), "t1", { title: "a", due: "", priority: "mid", url: " example.com/a?b=1 " })!;
    expect(d.todos[0].url).toBe("https://example.com/a?b=1");
    const off = editTodo(d, "t1", { title: "a", due: "", priority: "mid", url: "" })!;
    expect(off.todos[0]).not.toHaveProperty("url");
  });
  it("http(s) 以外と読めない文は付けない", () => {
    for (const url of ["javascript:alert(1)", "file:///C:/a.txt", "a b", "localhost"]) {
      expect(editTodo(two(), "t1", { title: "a", due: "", priority: "mid", url })!.todos[0]).not.toHaveProperty("url");
    }
  });
});
