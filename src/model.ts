import { cleanText, MAX_DONE, MAX_TODOS } from "./store";
import type { AppData, DoneRecord } from "./types";

/*
 * 状態を変える操作。どれも保存済みの最新データを受け取り、新しいデータを返す。
 * null は「ほかのタブで先に変わっていて、この操作の前提が崩れた」ことを表す。
 * 空欄や件数の上限のような入力の誤りは画面側で先に弾く。
 */

export function addTodo(data: AppData, title: string, id: string, now: number): AppData | null {
  const text = cleanText(title);
  if (!text || data.todos.length >= MAX_TODOS) return null;
  return { ...data, todos: [...data.todos, { id, title: text, createdAt: now }] };
}

export function editTodo(data: AppData, id: string, title: string): AppData | null {
  const text = cleanText(title);
  if (!text || !data.todos.some((t) => t.id === id)) return null;
  return { ...data, todos: data.todos.map((t) => (t.id === id ? { ...t, title: text } : t)) };
}

export function completeTodo(data: AppData, id: string, now: number): AppData | null {
  const todo = data.todos.find((t) => t.id === id);
  if (!todo) return null;
  const record: DoneRecord = { id: todo.id, title: todo.title, doneAt: now };
  return {
    ...data,
    todos: data.todos.filter((t) => t.id !== id),
    done: [record, ...data.done].slice(0, MAX_DONE),
  };
}

export function removeTodo(data: AppData, id: string): AppData | null {
  if (!data.todos.some((t) => t.id === id)) return null;
  return { ...data, todos: data.todos.filter((t) => t.id !== id) };
}

export function sameData(a: AppData, b: AppData): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export type UndoEntry = { before: AppData; after: AppData };

/** 保存中のデータが自分の操作の直後のままなら、操作の前に戻す。ほかのタブで変わっていたら null */
export function undoTo(latest: AppData, entry: UndoEntry): AppData | null {
  return sameData(latest, entry.after) ? entry.before : null;
}

/** その日（端末の時刻で0時〜24時）に済ませた件数 */
export function countToday(done: DoneRecord[], now: number): number {
  const d = new Date(now);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  return done.filter((r) => r.doneAt >= start && r.doneAt < end).length;
}

/** 済んだ記録を暦日（端末の時刻）ごとに束ねる。日も、日の中も新しい順。date は YYYY-MM-DD */
export function groupDone(done: DoneRecord[]): { date: string; items: DoneRecord[] }[] {
  const days = new Map<string, DoneRecord[]>();
  for (const r of [...done].sort((a, b) => b.doneAt - a.doneAt)) {
    const date = new Date(r.doneAt).toLocaleDateString("sv-SE");
    const list = days.get(date);
    if (list) list.push(r);
    else days.set(date, [r]);
  }
  return [...days].map(([date, items]) => ({ date, items }));
}
