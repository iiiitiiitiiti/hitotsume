export type Priority = "high" | "mid" | "low";

export type Todo = {
  id: string;
  title: string;
  createdAt: number;
  priority: Priority;
  /** 期限の日（YYYY-MM-DD・端末の暦）。無ければ付けない */
  due?: string;
};

export type DoneRecord = { id: string; title: string; doneAt: number };

export type AppData = {
  version: 2;
  /** 足した順。画面では sortTodos の順に並べる */
  todos: Todo[];
  /** 新しい順 */
  done: DoneRecord[];
};

export type Theme = "light" | "dark";

/** 書きかけの文。add は足す欄、edit は書き直している項目とその欄の文 */
export type Draft = {
  add: string;
  /** 足す欄の期限（YYYY-MM-DD か空） */
  addDue: string;
  edit: { id: string; title: string; due: string } | null;
};
