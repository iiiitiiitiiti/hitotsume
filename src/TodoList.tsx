import type { FormEvent, KeyboardEvent } from "react";
import { MAX_TEXT, MAX_TODOS } from "./store";
import type { Priority, Todo } from "./types";

export const ADD_FIELD = "todo-add";
export const EDIT_FIELD = "todo-edit";
export const checkId = (id: string) => `todo-check-${id}`;
export const editButtonId = (id: string) => `todo-edit-${id}`;
export const priorityId = (id: string) => `todo-priority-${id}`;

type Props = {
  /** 並べ替え済みの一覧 */
  todos: Todo[];
  /** 今日（YYYY-MM-DD・端末の暦） */
  today: string;
  add: string;
  addDue: string;
  edit: { id: string; title: string; due: string } | null;
  onAddChange: (field: "title" | "due", value: string) => void;
  onAdd: () => void;
  onComplete: (id: string) => void;
  onPriority: (id: string, priority: Priority) => void;
  onRemove: (id: string) => void;
  onEditStart: (todo: Todo) => void;
  onEditChange: (field: "title" | "due", value: string) => void;
  onEditSave: () => void;
  onEditCancel: () => void;
};

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "high", label: "高" },
  { value: "mid", label: "中" },
  { value: "low", label: "低" },
];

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
  const { todos, today, add, addDue, edit } = props;
  const full = todos.length >= MAX_TODOS;

  const submitAdd = (e: FormEvent) => {
    e.preventDefault();
    if (add.trim() && !full) props.onAdd();
  };

  const submitEdit = (e: FormEvent) => {
    e.preventDefault();
    if (edit?.title.trim()) props.onEditSave();
  };

  const onEditKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Escape" && !isComposing(e)) {
      e.preventDefault();
      props.onEditCancel();
    }
  };

  return (
    <>
      {todos.length > 0 && (
        <ul className="todos">
          {todos.map((t) => {
            if (edit?.id === t.id) {
              return (
                <li key={t.id} className="todo">
                  <form className="todo__edit" onSubmit={submitEdit} onKeyDown={onEditKey}>
                    <input
                      id={EDIT_FIELD}
                      className="mini-input"
                      type="text"
                      value={edit.title}
                      maxLength={MAX_TEXT}
                      aria-label={`「${t.title}」を書き直す`}
                      autoComplete="off"
                      enterKeyHint="done"
                      onChange={(e) => props.onEditChange("title", e.target.value)}
                      onKeyDown={blockImeEnter}
                    />
                    <input
                      className="mini-input todo__date"
                      type="date"
                      value={edit.due}
                      aria-label="期限"
                      onChange={(e) => props.onEditChange("due", e.target.value)}
                    />
                    <span className="todo__edit-actions">
                      <button type="submit" className="pill pill--go">
                        保存
                      </button>
                      <button type="button" className="pill" onClick={props.onEditCancel} aria-keyshortcuts="Escape">
                        やめる
                      </button>
                    </span>
                  </form>
                </li>
              );
            }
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
                <select
                  id={priorityId(t.id)}
                  className={`todo__priority todo__priority--${t.priority}`}
                  value={t.priority}
                  onChange={(e) => props.onPriority(t.id, e.target.value as Priority)}
                  aria-label={`「${t.title}」の優先度`}
                >
                  {PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <span className="todo__title">{t.title}</span>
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

      <form className="todo-add" onSubmit={submitAdd}>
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
          onChange={(e) => props.onAddChange("title", e.target.value)}
          onKeyDown={blockImeEnter}
        />
        <input
          className="field__input todo__date"
          type="date"
          value={addDue}
          aria-label="期限（なくてもよい）"
          disabled={full}
          onChange={(e) => props.onAddChange("due", e.target.value)}
        />
        <button type="submit" className="pill pill--go" disabled={full}>
          足す
        </button>
      </form>
      {full && <p className="field__error">{MAX_TODOS}件までです。済んだものか要らないものを消すと足せます</p>}
    </>
  );
}
