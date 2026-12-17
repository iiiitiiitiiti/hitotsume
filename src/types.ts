export type Todo = {
  id: string;
  title: string;
  createdAt: number;
};

export type DoneRecord = { id: string; title: string; doneAt: number };

export type AppData = {
  version: 2;
  /** 足した順 */
  todos: Todo[];
  /** 新しい順 */
  done: DoneRecord[];
};

export type Theme = "light" | "dark";

/** 書きかけの文。add は足す欄、edit は書き直している項目とその欄の文 */
export type Draft = {
  add: string;
  edit: { id: string; title: string } | null;
};
