import type { FormEvent, KeyboardEvent } from "react";
import { MAX_TEXT, MAX_TODOS } from "./store";
import type { Todo } from "./types";

export const ADD_FIELD = "todo-add";
export const EDIT_FIELD = "todo-edit";
export const checkId = (id: string) => `todo-check-${id}`;
export const editButtonId = (id: string) => `todo-edit-${id}`;

type Props = {
  todos: Todo[];
  add: string;
  edit: { id: string; title: string } | null;
  onAddChange: (value: string) => void;
  onAdd: () => void;
  onComplete: (id: string) => void;
  onRemove: (id: string) => void;
  onEditStart: (todo: Todo) => void;
  onEditChange: (value: string) => void;
  onEditSave: () => void;
  onEditCancel: () => void;
};

/** 日本語入力の変換を確定する Enter かどうか */
const isComposing = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229;

const blockImeEnter = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === "Enter" && isComposing(e)) e.preventDefault();
};

export function TodoList(props: Props) {
  const { todos, add, edit } = props;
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
          {todos.map((t) =>
            edit?.id === t.id ? (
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
                    onChange={(e) => props.onEditChange(e.target.value)}
                    onKeyDown={blockImeEnter}
                  />
                  <button type="submit" className="pill pill--go">
                    保存
                  </button>
                  <button type="button" className="pill" onClick={props.onEditCancel} aria-keyshortcuts="Escape">
                    やめる
                  </button>
                </form>
              </li>
            ) : (
              <li key={t.id} className="todo">
                <button
                  id={checkId(t.id)}
                  type="button"
                  className="todo__check"
                  onClick={() => props.onComplete(t.id)}
                  aria-label={`「${t.title}」を済みにする`}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <span className="todo__title">{t.title}</span>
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
            ),
          )}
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
          onChange={(e) => props.onAddChange(e.target.value)}
          onKeyDown={blockImeEnter}
        />
        <button type="submit" className="pill pill--go" disabled={full}>
          足す
        </button>
      </form>
      {full && <p className="field__error">{MAX_TODOS}件までです。済んだものか要らないものを消すと足せます</p>}
    </>
  );
}
