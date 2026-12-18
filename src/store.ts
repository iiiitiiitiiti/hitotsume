import type { AppData, DoneRecord, Draft, Priority, Theme, Todo } from "./types";

export const STORAGE_KEY = "hitotsume:v2";
/**
 * 版1（今やることを1件だけ持つ形）の置き場。版2が無いときだけ読んで一覧に読み替え、書き込まない。
 * 同じキーに版2を書くと、入れ替わる前の古いタブが版2を読めずに空から始め、版1で一覧ごと上書きしうるため分けた
 */
export const LEGACY_KEY = "hitotsume:v1";
/** 読めなかった保存データの退避先（次の保存で上書きして消さないため） */
export const BACKUP_KEY = "hitotsume:unreadable-backup";
/** public/theme.js も同じキーを読む */
export const THEME_KEY = "hitotsume:theme";
/** 書きかけの文。タブごとに残したいので sessionStorage に置く */
export const DRAFT_KEY = "hitotsume:draft";
export const MAX_DONE = 500;
export const MAX_TODOS = 50;
export const MAX_TEXT = 200;

export function emptyData(): AppData {
  return { version: 2, todos: [], done: [] };
}

export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 改行と連続する空白を1つの空白にまとめ、前後の空白を落とし、長すぎる文を切る */
export function cleanText(input: string): string {
  return Array.from(input.replace(/\s+/g, " ").trim()).slice(0, MAX_TEXT).join("");
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

export const MAX_URL = 2000;

/** 書かれたリンクを http(s) の URL に整える。「example.com/a」のように頭が無ければ https:// を補う。読めなければ空 */
export function cleanUrl(input: string): string {
  const text = input.trim();
  if (!text || text.length > MAX_URL || /\s/.test(text)) return "";
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname.includes(".")) return "";
    return url.href;
  } catch {
    return "";
  }
}

const isUrl = (v: unknown): v is string => typeof v === "string" && v !== "" && cleanUrl(v) === v;
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export const isPriority = (v: unknown): v is Priority => v === "high" || v === "mid" || v === "low";

/** 暦にある YYYY-MM-DD だけ通す */
export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** 優先度が無い・読めないものは「中」、期限が読めないものは期限なしにする（優先度と期限は後から足した） */
function toTodo(v: unknown): Todo | null {
  if (!isObj(v)) return null;
  const { id, title, createdAt } = v;
  if (!isText(id) || !isText(title) || !isTime(createdAt)) return null;
  const todo: Todo = { id, title, createdAt, priority: isPriority(v.priority) ? v.priority : "mid" };
  if (isDay(v.due)) todo.due = v.due;
  if (isUrl(v.url)) todo.url = v.url;
  return todo;
}

function toDone(v: unknown): DoneRecord | null {
  if (!isObj(v)) return null;
  const { id, title, doneAt } = v;
  if (!isText(id) || !isText(title) || !isTime(doneAt)) return null;
  return { id, title, doneAt };
}

/**
 * 形が違えば null。壊れた項目だけ捨てる。
 * 版1（今やることを1件だけ持つ形）は、その1件を一覧の先頭に読み替える。最初の一手の文は捨てる
 */
export function parseData(raw: string): AppData | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(v) || !Array.isArray(v.done)) return null;
  let todos: Todo[];
  if (v.version === 2 && Array.isArray(v.todos)) {
    todos = v.todos.map(toTodo).filter((t): t is Todo => t !== null);
  } else if (v.version === 1) {
    const current = v.current == null ? null : toTodo(v.current);
    if (v.current != null && current === null) return null;
    todos = current ? [current] : [];
  } else {
    return null;
  }
  const done = v.done.map(toDone).filter((d): d is DoneRecord => d !== null).slice(0, MAX_DONE);
  return { version: 2, todos: todos.slice(0, MAX_TODOS), done };
}

function storageOf(kind: "local" | "session"): Storage | null {
  try {
    const storage = kind === "local" ? window.localStorage : window.sessionStorage;
    const probe = "hitotsume:probe";
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/** 保存できないブラウザ（設定で止めている等）では null。そのときは画面の中だけで動かす */
export function localStore(): Storage | null {
  return storageOf("local");
}

export function loadData(storage: Storage | null = localStore()): AppData {
  if (!storage) return emptyData();
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY) ?? storage.getItem(LEGACY_KEY);
  } catch {
    return emptyData();
  }
  if (raw === null) return emptyData();
  const data = parseData(raw);
  if (data) return data;
  try {
    storage.setItem(BACKUP_KEY, raw);
  } catch {
    // 退避できなくても起動は続ける
  }
  return emptyData();
}

export function saveData(data: AppData, storage: Storage | null = localStore()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function loadTheme(storage: Storage | null = localStore()): Theme {
  try {
    return storage?.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function saveTheme(theme: Theme, storage: Storage | null = localStore()): void {
  try {
    storage?.setItem(THEME_KEY, theme);
  } catch {
    // 保存できなくても切り替え自体は効かせる
  }
}

// 版1の書きかけ（mode・firstStep の形）は読まない
export function loadDraft(storage: Storage | null = storageOf("session")): Draft | null {
  try {
    const raw = storage?.getItem(DRAFT_KEY);
    if (!raw) return null;
    const v: unknown = JSON.parse(raw);
    if (!isObj(v) || typeof v.add !== "string") return null;
    const e = v.edit;
    const edit =
      isObj(e) && typeof e.id === "string" && typeof e.title === "string"
        ? { id: e.id, title: e.title, due: isDay(e.due) ? e.due : "", priority: isPriority(e.priority) ? e.priority : "mid", url: typeof e.url === "string" ? e.url : "" }
        : null;
    return { add: v.add, edit };
  } catch {
    return null;
  }
}

export function saveDraft(draft: Draft | null, storage: Storage | null = storageOf("session")): void {
  try {
    if (draft && (draft.add !== "" || draft.edit)) storage?.setItem(DRAFT_KEY, JSON.stringify(draft));
    else storage?.removeItem(DRAFT_KEY);
  } catch {
    // 書きかけが残らないだけなので無視する
  }
}

/** 書きかけの文があるか。あるうちはアプリの更新で再読み込みしない */
export function hasDraft(storage: Storage | null = storageOf("session")): boolean {
  const draft = loadDraft(storage);
  return draft !== null && (draft.add.trim() !== "" || draft.edit !== null);
}
