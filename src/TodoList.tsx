import { useEffect, useRef, type FormEvent, type KeyboardEvent } from "react";
import { cleanUrl, MAX_TEXT, MAX_TODOS, MAX_URL } from "./store";
import type { Priority, Todo } from "./types";

export const ADD_FIELD = "todo-add";
export const EDIT_FIELD = "todo-edit";
export const checkId = (id: string) => `todo-check-${id}`;
export const editButtonId = (id: string) => `todo-edit-${id}`;

type Props = {
  /** 並べ替え済みの一覧 */
  todos: Todo[];
  /** 今日（YYYY-MM-DD・端末の暦） */
  today: string;
  add: string;
  edit: { id: string; title: string; due: string; priority: Priority; url: string } | null;
  onAddChange: (value: string) => void;
  onAdd: () => void;
  onComplete: (id: string) => void;
  onRemove: (id: string) => void;
  onEditStart: (todo: Todo) => void;
  onEditChange: (field: "title" | "due" | "priority" | "url", value: string) => void;
  onEditSave: () => void;
  onEditCancel: () => void;
};

const PRIORITY_LABEL: Record<Priority, string> = { high: "高", mid: "中", low: "低" };
const PRIORITIES: Priority[] = ["high", "mid", "low"];

/** 一覧に出すリンクの文。頭の https:// と www. を省く */
function linkLabel(url: string): string {
  const u = new URL(url);
  const rest = `${u.pathname === "/" ? "" : u.pathname}${u.search}${u.hash}`;
  let readable = rest;
  try {
    readable = decodeURI(rest);
  } catch {
    // 読めない % の並びはそのまま出す
  }
  return `${u.hostname.replace(/^www\./, "")}${readable}`;
}

/** 日本語入力の変換を確定する Enter かどうか */
const isComposing = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229;

const blockImeEnter = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === "Enter" && isComposing(e)) e.preventDefault();
};

/** 右端に収まるよう短く書く。過ぎたことは色と読み上げの文で伝える */
function dueLabel(due: string, today: string): { text: string; spoken: string; tone: "over" | "today" | "" } {
  const [, m, d] = due.split("-").map(Number);
  const text = `${m}/${d}`;
  if (due < today) return { text, spoken: `期限 ${m}月${d}日（過ぎています）`, tone: "over" };
  if (due === today) return { text: "今日", spoken: "期限 今日", tone: "today" };
  return { text, spoken: `期限 ${m}月${d}日`, tone: "" };
}

export function TodoList(props: Props) {
  const { todos, today, add, edit } = props;
  const full = todos.length >= MAX_TODOS;

  const submitAdd = (e: FormEvent) => {
    e.preventDefault();
    if (add.trim() && !full) props.onAdd();
  };

  const badUrl = !!edit && edit.url.trim() !== "" && !cleanUrl(edit.url);
  const canSave = !!edit?.title.trim() && !badUrl;

  const submitEdit = (e: FormEvent) => {
    e.preventDefault();
    if (canSave) props.onEditSave();
  };

  const editing = edit ? todos.find((t) => t.id === edit.id) : undefined;

  // 箱の余白や裏を押すと焦点が箱の外へ出るので、Esc は画面全体で受ける
  const cancelRef = useRef(props.onEditCancel);
  cancelRef.current = props.onEditCancel;
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      cancelRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing]);

  return (
    <>
      {todos.length > 0 && (
        <ul className="todos" inert={!!editing}>
          {todos.map((t) => {
            const due = t.due ? dueLabel(t.due, today) : null;
            return (
              <li key={t.id} className="todo">
                <button
                  id={checkId(t.id)}
                  type="button"
                  className="todo__check"
                  onClick={() => props.onComplete(t.id)}
                  aria-label={`「${t.title}」を済みにする`}
                >
                  <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <span className={`todo__priority todo__priority--${t.priority}`}>
                  <span className="visually-hidden">優先度</span>
                  {PRIORITY_LABEL[t.priority]}
                </span>
                <span className="todo__body">
                  <span className="todo__title">{t.title}</span>
                  {t.url && (
                    <a className="todo__link" href={t.url} target="_blank" rel="noopener noreferrer" title={t.url}>
                      {linkLabel(t.url)}
                    </a>
                  )}
                </span>
                {due && (
                  <span className={`todo__due${due.tone ? ` todo__due--${due.tone}` : ""}`}>
                    <span aria-hidden="true">{due.text}</span>
                    <span className="visually-hidden">{due.spoken}</span>
                  </span>
                )}
                <span className="todo__actions">
                  <button
                    id={editButtonId(t.id)}
                    type="button"
                    className="text-button"
                    onClick={() => props.onEditStart(t)}
                    aria-label={`「${t.title}」を書き直す`}
                  >
                    書き直す
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => props.onRemove(t.id)}
                    aria-label={`「${t.title}」を消す`}
                  >
                    消す
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <form className="todo-add" onSubmit={submitAdd} inert={!!editing}>
        <input
          id={ADD_FIELD}
          className="field__input"
          type="text"
          value={add}
          maxLength={MAX_TEXT}
          placeholder="やることを書いて Enter"
          aria-label="やることを足す"
          autoComplete="off"
          enterKeyHint="done"
          disabled={full}
          onChange={(e) => props.onAddChange(e.target.value)}
          onKeyDown={blockImeEnter}
        />
        <button type="submit" className="pill pill--go" disabled={full}>
          足す
        </button>
      </form>
      {full && <p className="field__error">{MAX_TODOS}件までです。済んだものか要らないものを消すと足せます</p>}

      {/* 書き直しは TODOリストの箱の中に重ねて開く。裏の一覧と足す欄は inert で届かないようにする */}
      {edit && editing && (
        <div className="todo-pop" role="dialog" aria-modal="true" aria-labelledby="todo-pop-heading">
          <form className="todo-pop__form" onSubmit={submitEdit}>
            <h3 id="todo-pop-heading" className="todo-pop__heading">
              書き直す
            </h3>
            <label className="todo-pop__field">
              <span>やること</span>
              <input
                id={EDIT_FIELD}
                className="field__input"
                type="text"
                value={edit.title}
                maxLength={MAX_TEXT}
                autoComplete="off"
                enterKeyHint="done"
                onChange={(e) => props.onEditChange("title", e.target.value)}
                onKeyDown={blockImeEnter}
              />
            </label>
            <div className="todo-pop__row">
              <label className="todo-pop__field">
                <span>期限</span>
                <input
                  className="field__input"
                  type="date"
                  value={edit.due}
                  onChange={(e) => props.onEditChange("due", e.target.value)}
                />
              </label>
              <label className="todo-pop__field">
                <span>優先度</span>
                <select
                  className="field__input"
                  value={edit.priority}
                  onChange={(e) => props.onEditChange("priority", e.target.value)}
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABEL[p]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="todo-pop__field">
              <span>リンク</span>
              <input
                className="field__input"
                type="url"
                inputMode="url"
                value={edit.url}
                maxLength={MAX_URL}
                placeholder="https://"
                autoComplete="off"
                aria-invalid={badUrl || undefined}
                aria-describedby={badUrl ? "todo-pop-url-error" : undefined}
                onChange={(e) => props.onEditChange("url", e.target.value)}
                onKeyDown={blockImeEnter}
              />
            </label>
            {badUrl && (
              <p id="todo-pop-url-error" className="field__error todo-pop__error">
                https:// から始まるリンクを貼ってください
              </p>
            )}
            <div className="todo-pop__actions">
              <button type="button" className="pill" onClick={props.onEditCancel} aria-keyshortcuts="Escape">
                やめる
              </button>
              <button type="submit" className="pill pill--go" disabled={!canSave}>
                保存
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
