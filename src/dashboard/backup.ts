// 保存（localStorage）の控えを PC の係に預け、ブラウザが保存を丸ごと消したら戻せるようにする。
// 同じ github.io にある自作アプリ（フォーメーション帳・スコアボードなど）の保存もまとめて預ける。
// 2026-12-17 にブラウザがこのサイトの保存を丸ごと消した。
import { useCallback, useEffect, useRef, useState } from "react";
import { HELPER } from "./useRemote";

/** 預けないキー。保存できるかの試し書きと、取り直せるアイコンの控え */
const SKIP = new Set(["hitotsume:probe", "hitotsume:icons"]);
const OWN = "hitotsume:";
const BACKUP_MS = 5 * 60_000;

/**
 * ページを開いた時点の保存のキー。画面が描かれて何かを書く前に読むため、モジュールを読み込んだときに取る。
 * 消えたかどうかはこれで判断する（開いたあとに書いたキーで「消えていない」と見誤らない）
 */
const keysAtStart: string[] = (() => {
  try {
    return Object.keys(localStorage);
  } catch {
    return [];
  }
})();

export function collectItems(storage: Storage): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k === null || SKIP.has(k)) continue;
    const v = storage.getItem(k);
    if (v !== null) out[k] = v;
  }
  return out;
}

/** 控えにはひとつめの保存があるのに、開いた時点でひとつめの保存が1つも無い。ブラウザが丸ごと消したとみなす */
const isOwn = (k: string) => k.startsWith(OWN) && !SKIP.has(k);

export function looksWiped(keysNow: string[], backup: Record<string, string>): boolean {
  return Object.keys(backup).some(isOwn) && !keysNow.some(isOwn);
}

/** 控えから戻す。今ある値は上書きしない。戻した数を返す */
export function restoreItems(storage: Storage, backup: Record<string, string>): number {
  let n = 0;
  for (const [k, v] of Object.entries(backup)) {
    if (storage.getItem(k) !== null) continue;
    storage.setItem(k, v);
    n++;
  }
  return n;
}

export function parseBackup(raw: unknown): { items: Record<string, string>; at: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { ok?: unknown; data?: { items?: unknown }; at?: unknown };
  if (r.ok !== true || typeof r.at !== "string" || !r.data || typeof r.data.items !== "object" || !r.data.items) return null;
  const items: Record<string, string> = {};
  for (const [k, v] of Object.entries(r.data.items as Record<string, unknown>)) if (typeof v === "string") items[k] = v;
  return { items, at: r.at };
}

export type Wiped = { at: string; items: Record<string, string> };

/**
 * 開いたら係の控えを確かめ、消えていなければ5分ごと（と裏に回るとき）に控えを預ける。
 * 消えていたら預けるのを止めて wiped を返す（空の保存で控えを上書きしない）。
 */
export function useBackup(): { wiped: Wiped | null; restore: () => void; dismiss: () => void } {
  const [wiped, setWiped] = useState<Wiped | null>(null);
  /** 控えを確かめ終え、預けてよい状態 */
  const [ready, setReady] = useState(false);
  const lastSent = useRef("");

  useEffect(() => {
    let alive = true;
    let timer = 0;
    const check = () => {
      fetch(`${HELPER}/backup`, { cache: "no-store" })
        .then((r) => r.json())
        .then((raw: unknown) => {
          if (!alive) return;
          const b = parseBackup(raw);
          if (b && looksWiped(keysAtStart, b.items)) setWiped(b);
          else setReady(true);
        })
        // 係が立ち上がる前かもしれない。少し待って確かめ直す
        .catch(() => {
          if (alive) timer = window.setTimeout(check, 30_000);
        });
    };
    check();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const send = () => {
      let items: Record<string, string>;
      try {
        items = collectItems(localStorage);
      } catch {
        return;
      }
      // 開いている間にブラウザが保存を消したら、空の中身で控えを上書きしない
      if (!Object.keys(items).some(isOwn)) return;
      const body = JSON.stringify({ items });
      if (body === lastSent.current) return;
      fetch(`${HELPER}/backup`, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60_000 })
        .then((r) => {
          if (r.ok) lastSent.current = body;
        })
        .catch(() => {});
    };
    send();
    const timer = window.setInterval(send, BACKUP_MS);
    const onHide = () => {
      if (document.visibilityState === "hidden") send();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [ready]);

  const restore = useCallback(() => {
    if (!wiped) return;
    try {
      restoreItems(localStorage, wiped.items);
    } catch {
      return;
    }
    location.reload();
  }, [wiped]);

  const dismiss = useCallback(() => {
    setWiped(null);
    setReady(true);
  }, []);

  return { wiped, restore, dismiss };
}

/** 「12月17日 12:40」の形 */
export function formatBackupAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}
