import { useCallback, useEffect, useRef, useState } from "react";
import { Celebration } from "./Celebration";
import { formatBackupAt, useBackup } from "./dashboard/backup";
import { UsageBox, WeatherBox } from "./dashboard/Boxes";
import { DayAxis, DayNav, RANGE, shiftDay } from "./dashboard/DayAxis";
import { Links } from "./dashboard/Links";
import { Note, Seeds, TechNews, Wikipedia } from "./dashboard/Reads";
import { loadPlace, type Place } from "./dashboard/settings";
import { retryHelper, useHelperDown, useRemote } from "./dashboard/useRemote";
import { forecastUrl, formatDay, parseForecast } from "./dashboard/weather";
import { completeTask, countToday, editTask, groupDone, nextStep, sameData, startTask, undoTo, type UndoEntry } from "./model";
import {
  loadData,
  loadDraft,
  loadTheme,
  localStore,
  newId,
  saveData,
  saveDraft,
  saveTheme,
  STORAGE_KEY,
  THEME_KEY,
} from "./store";
import { STEP_FIELD, TaskForm, TITLE_FIELD } from "./TaskForm";
import type { AppData, DoneRecord, Draft, Theme } from "./types";
import { useNow } from "./useNow";

const storage = localStore();

const NEXT_BUTTON = "button-next";
const EDIT_BUTTON = "button-edit";
const TOAST_MS = 8000;
const THEME_COLOR: Record<Theme, string> = { light: "#EEF0F2", dark: "#11161B" };

type Toast = { id: number; text: string; undo?: UndoEntry };

const focusLater = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

export function App() {
  const [data, setData] = useState<AppData>(() => loadData(storage));
  /** 保存できないブラウザでは、これが最新のデータになる */
  const memory = useRef(data);
  const [draft, setDraftState] = useState<Draft | null>(() => loadDraft());
  const [toast, setToast] = useState<Toast | null>(null);
  const [toastPaused, setToastPaused] = useState(false);
  const toastSeq = useRef(0);
  const [celebration, setCelebration] = useState(0);
  const [theme, setTheme] = useState<Theme>(() => loadTheme(storage));
  // 日付が変わったら「今日済んだこと」を数え直すため、毎分描き直す
  const now = useNow(60_000);
  const [place, setPlace] = useState<Place>(loadPlace);
  /** 予定の軸に出す日。今日から何日ずらすか */
  const [dayOffset, setDayOffset] = useState(0);
  const day = shiftDay(now, dayOffset);
  const helperDown = useHelperDown();
  const backup = useBackup();
  // 押したことが見えるよう、少しの間「つないでいます…」にする。つながれば案内ごと消える
  const [reconnecting, setReconnecting] = useState(false);
  const reconnect = useCallback(() => {
    setReconnecting(true);
    retryHelper();
    window.setTimeout(() => setReconnecting(false), 2_000);
  }, []);
  const help = useRef<HTMLDialogElement>(null);
  const doneBox = useRef<HTMLDialogElement>(null);
  /** 済んだことの一覧は、開いている間だけ中身を描く */
  const [doneOpen, setDoneOpen] = useState(false);
  const openDone = () => {
    setDoneOpen(true);
    doneBox.current?.showModal();
  };
  const [forecast, reloadForecast] = useRemote(
    forecastUrl(place.latitude, place.longitude),
    30 * 60_000,
    parseForecast,
    false,
  );

  const current = data.current;
  const mode: Draft["mode"] | "view" = !current
    ? "start"
    : draft && draft.mode !== "start" && draft.taskId === current.id
      ? draft.mode
      : "view";
  const formTitle = draft && draft.mode === mode ? draft.title : "";
  const formStep = draft && draft.mode === mode ? draft.firstStep : "";

  const readLatest = () => (storage ? loadData(storage) : memory.current);

  const show = (next: Omit<Toast, "id">) => {
    toastSeq.current += 1;
    setToastPaused(false);
    setToast({ id: toastSeq.current, ...next });
  };

  const setDraft = (next: Draft | null) => {
    setDraftState(next);
    saveDraft(next);
  };

  const commit = (next: AppData) => {
    memory.current = next;
    setData(next);
    if (storage && !saveData(next, storage)) show({ text: "保存できませんでした。ブラウザの空き容量を確かめてください" });
  };

  /** 最新のデータに操作を当てる。ほかのタブで前提が変わっていたら何もせず最新を映す */
  const apply = (run: (latest: AppData) => AppData | null, text: string, focusId: string, celebrate = false) => {
    const before = readLatest();
    const after = run(before);
    setDraft(null);
    if (!after) {
      memory.current = before;
      setData(before);
      show({ text: "ほかのタブで変わったので、最新の内容を表示しました" });
      return;
    }
    commit(after);
    show({ text, undo: { before, after } });
    if (celebrate) setCelebration((n) => n + 1);
    focusLater(focusId);
  };

  const undo = () => {
    if (!toast?.undo) return;
    const latest = readLatest();
    const restored = undoTo(latest, toast.undo);
    if (!restored) {
      memory.current = latest;
      setData(latest);
      show({ text: "ほかのタブで変わったので戻せません" });
      return;
    }
    commit(restored);
    setDraft(null);
    show({ text: "元に戻しました" });
    focusLater(restored.current ? NEXT_BUTTON : TITLE_FIELD);
  };

  const submitStart = () =>
    apply((d) => startTask(d, { title: formTitle, firstStep: formStep }, newId(), Date.now()), "決めました", NEXT_BUTTON);

  const openNext = () => {
    if (!current) return;
    setDraft({ mode: "next", taskId: current.id, title: "", firstStep: "" });
    focusLater(STEP_FIELD);
  };

  const submitNext = () => {
    if (!current) return;
    apply((d) => nextStep(d, current.id, formStep), "次の一手にしました", NEXT_BUTTON);
  };

  const openEdit = () => {
    if (!current) return;
    setDraft({ mode: "edit", taskId: current.id, title: current.title, firstStep: current.firstStep });
    focusLater(TITLE_FIELD);
  };

  const submitEdit = () => {
    if (!current) return;
    apply((d) => editTask(d, current.id, { title: formTitle, firstStep: formStep }), "書き直しました", EDIT_BUTTON);
  };

  const cancel = () => {
    const back = mode === "next" ? NEXT_BUTTON : EDIT_BUTTON;
    setDraft(null);
    focusLater(back);
  };

  const complete = () => {
    if (!current) return;
    apply((d) => completeTask(d, current.id, Date.now()), "済みにしました", TITLE_FIELD, true);
  };

  const change = (field: "title" | "firstStep", value: string) => {
    if (mode === "view") return;
    setDraft({
      mode,
      taskId: current?.id ?? null,
      title: field === "title" ? value : formTitle,
      firstStep: field === "firstStep" ? value : formStep,
    });
  };

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    saveTheme(next, storage);
  };

  const address = new URL(import.meta.env.BASE_URL, window.location.origin).href;
  // 使い方の枠の上で結果を見せる（トーストは枠の裏に隠れる）
  const [copied, setCopied] = useState<"" | "ok" | "ng">("");
  const copyAddress = () => {
    if (!navigator.clipboard) return setCopied("ng");
    navigator.clipboard.writeText(address).then(
      () => setCopied("ok"),
      () => setCopied("ng"),
    );
  };

  // ほかのタブの変更と、タブへ戻ってきたときの最新化。入力中の欄はタブごとの書きかけなので消えない
  useEffect(() => {
    const refresh = () => {
      const latest = storage ? loadData(storage) : memory.current;
      memory.current = latest;
      setData((prev) => (sameData(prev, latest) ? prev : latest));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) refresh();
      if (e.key === THEME_KEY || e.key === null) setTheme(loadTheme(storage));
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // ほかのタブで今やることが変わり、書きかけの前提が無くなったら捨てる
  useEffect(() => {
    if (!draft) return;
    const stale = draft.mode === "start" ? current !== null : draft.taskId !== current?.id;
    if (stale) {
      setDraftState(null);
      saveDraft(null);
    }
  }, [draft, current]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
  }, [theme]);

  useEffect(() => {
    if (!toast || toastPaused) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast, toastPaused]);

  // キー操作。入力欄の中では効かせない（Ctrl+Z も入力欄では文字の取り消しのまま）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const key = e.key.toLowerCase();
      // 使い方や済んだことの枠を開いている間は、裏の今やることを動かさない（元に戻すも含む）
      if (help.current?.open || doneBox.current?.open) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && key === "z") {
        if (isTyping(e.target) || !toast?.undo) return;
        e.preventDefault();
        undo();
        return;
      }
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey || e.repeat || mode !== "view") return;
      const action = { n: openNext, d: complete, e: openEdit }[key];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const endCelebration = useCallback(() => setCelebration(0), []);
  const today = countToday(data.done, now);

  const taskBox =
    mode === "view" && current ? (
      <section className="box task" aria-labelledby="task-heading">
        <div className="box__heading">
          <h2 id="task-heading">今やること</h2>
          <Tally today={today} onOpen={openDone} />
        </div>
        <p className="task__title">{current.title}</p>
        <p key={current.firstStep} className="task__step">
          {current.firstStep}
        </p>
        <div className="task__foot">
          <button id={NEXT_BUTTON} type="button" className="pill pill--go" onClick={openNext} aria-keyshortcuts="N">
            一手済んだ <kbd>N</kbd>
          </button>
          <button type="button" className="pill" onClick={complete} aria-keyshortcuts="D">
            全部済んだ <kbd>D</kbd>
          </button>
          <button id={EDIT_BUTTON} type="button" className="pill" onClick={openEdit} aria-keyshortcuts="E">
            書き直す <kbd>E</kbd>
          </button>
        </div>
      </section>
    ) : (
      <section className="box task" aria-labelledby="task-heading">
        <div className="box__heading">
          <h2 id="task-heading">今やること</h2>
          <Tally today={today} onOpen={openDone} />
        </div>
        {mode === "next" && current && <p className="task__title">{current.title}</p>}
        <TaskForm
          key={mode}
          mode={mode === "view" ? "start" : mode}
          title={formTitle}
          firstStep={formStep}
          onChange={change}
          onSubmit={mode === "next" ? submitNext : mode === "edit" ? submitEdit : submitStart}
          onCancel={mode === "start" ? undefined : cancel}
        />
      </section>
    );

  return (
    <div className="app">
      <header className="top">
        <h1 className="visually-hidden">ひとつめ</h1>
        <DayNav
          offset={dayOffset}
          date={day.date}
          onShift={(n) => setDayOffset((o) => Math.max(-RANGE, Math.min(RANGE, o + n)))}
          onToday={() => setDayOffset(0)}
        />
        <Links />
        <button
          type="button"
          className="theme-toggle"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "画面を明るくする" : "画面を暗くする"}
        >
          {theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </button>
        <button
          type="button"
          className="theme-toggle help-toggle"
          onClick={() => help.current?.showModal()}
          aria-label="使い方"
          aria-haspopup="dialog"
        >
          <HelpIcon />
        </button>
      </header>

      {helperDown && (
        <p className="notice notice--helper" role="status">
          <span>
            PC の係につながりません。予定・ニュース・作問の種・note・使用量は、係が立ち上がると自動で出ます（PC の起動直後は数分かかります）。
          </span>
          <button type="button" className="text-button" onClick={reconnect} disabled={reconnecting}>
            {reconnecting ? "つないでいます…" : "つなぎ直す"}
          </button>
        </p>
      )}

      {backup.wiped && (
        <p className="notice notice--helper" role="status">
          <span>
            このブラウザの保存が消えています。{formatBackupAt(backup.wiped.at)} の控えから、よく見るサイト・今やること・設定などを戻せます。
          </span>
          <span className="notice__actions">
            <button type="button" className="text-button" onClick={backup.restore}>
              控えから戻す
            </button>
            <button type="button" className="text-button" onClick={backup.dismiss}>
              戻さない
            </button>
          </span>
        </p>
      )}

      {!storage && (
        <p className="notice">このブラウザでは書いた内容を残せません。タブを閉じると消えます。</p>
      )}

      <main className="main">
        <DayAxis offset={dayOffset} day={day} />

        <div className="row">
          {taskBox}
          <UsageBox />
          <WeatherBox place={place} forecast={forecast} onRetry={reloadForecast} onPlace={setPlace} />
        </div>

        <div className="reads">
          <TechNews />
          <Seeds />
          <Wikipedia />
          <Note />
        </div>
      </main>

      <dialog
        ref={help}
        className="help"
        aria-labelledby="help-title"
        onClose={() => setCopied("")}
        onClick={(e) => {
          // 枠の外（背景）を押したら閉じる。dialog 自体は余白を持たず、中身は help__inner が包む
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="help__inner">
          <div className="help__top">
            <h2 id="help-title" className="help__title">
              使い方
            </h2>
            <button type="button" className="text-button" onClick={() => help.current?.close()}>
              閉じる
            </button>
          </div>
          <div className="help__body">
            <h3 className="help__heading">新しいタブに出すには</h3>
            <ol className="help__steps">
              <li>Vivaldi の設定を開く</li>
              <li>「タブ」の設定にある新しいタブのページで「特定のページ」を選ぶ</li>
              <li>下のアドレスを貼り付ける</li>
            </ol>
            <div className="help__address">
              <code>{address}</code>
              <button type="button" className="pill" onClick={copyAddress}>
                {copied === "ok" ? "コピーしました" : "コピー"}
              </button>
            </div>
            {copied === "ng" && <p className="help__notes">コピーできませんでした。アドレスを選んでコピーしてください</p>}
            <h3 className="help__heading">予定・ニュース・使用量が出ないとき</h3>
            <ul className="help__notes">
              <li>これらは PC で動いている係から届きます。PC を起動し直すと係も動き出します。</li>
              <li>
                Vivaldi に、このページがローカル ネットワーク（この PC の中）へつなぐのを許可するか聞かれたら、許可を押してください。断ったときは、アドレスバー左のサイト情報から許可に戻せます。
              </li>
            </ul>
            <ul className="help__notes">
              <li>書いた内容とリンクはこの端末のブラウザにだけ保存されます。別の端末には引き継がれません。</li>
              <li>キー操作は画面を一度クリックすると効きます。</li>
            </ul>
          </div>
        </div>
      </dialog>

      <dialog
        ref={doneBox}
        className="help"
        aria-labelledby="done-title"
        onClose={() => setDoneOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="help__inner">
          <div className="help__top">
            <h2 id="done-title" className="help__title">
              済んだこと
            </h2>
            <button type="button" className="text-button" onClick={() => doneBox.current?.close()}>
              閉じる
            </button>
          </div>
          {doneOpen && <DoneList done={data.done} />}
        </div>
      </dialog>

      <div className="toast-region" aria-live="polite" aria-atomic="true">
        {toast && (
          <div
            key={toast.id}
            className="toast"
            onMouseEnter={() => setToastPaused(true)}
            onMouseLeave={() => setToastPaused(false)}
            onFocus={() => setToastPaused(true)}
            onBlur={() => setToastPaused(false)}
          >
            <span className="toast__text">{toast.text}</span>
            {toast.undo && (
              <button type="button" className="toast__undo" onClick={undo} aria-keyshortcuts="Control+Z">
                元に戻す <kbd>Ctrl+Z</kbd>
              </button>
            )}
          </div>
        )}
      </div>

      {celebration > 0 && <Celebration key={celebration} onDone={endCelebration} />}
    </div>
  );
}

/** 今日済んだ数。押すと、済んだことの一覧を開く */
function Tally({ today, onOpen }: { today: number; onOpen: () => void }) {
  return (
    <button type="button" className="tally" onClick={onOpen} aria-haspopup="dialog">
      今日済んだこと <b className="num">{today}</b>
    </button>
  );
}

const clockOf = (at: number) => {
  const d = new Date(at);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** 済んだことを日付ごとに新しい順で並べる */
function DoneList({ done }: { done: DoneRecord[] }) {
  const days = groupDone(done);
  if (days.length === 0) return <p className="box__quiet">まだありません</p>;
  return (
    <div className="help__body">
      {days.map((day) => (
        <div key={day.date}>
          <h3 className="help__heading">
            {formatDay(day.date)}
            <span className="done__count num">{day.items.length}</span>
          </h3>
          <ul className="done">
            {day.items.map((r) => (
              <li key={`${r.id}-${r.doneAt}`}>
                <time className="num" dateTime={new Date(r.doneAt).toISOString()}>
                  {clockOf(r.doneAt)}
                </time>
                <span>{r.title}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="currentColor" />
    </svg>
  );
}

function HelpIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path
        d="M9.4 9.3a2.7 2.7 0 0 1 5.2 1c0 1.8-2.6 2.2-2.6 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="12" cy="17.4" r="1.25" fill="currentColor" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle cx="12" cy="12" r="4.5" fill="currentColor" />
      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
      </g>
    </svg>
  );
}
