import { useCallback } from "react";

/**
 * 広い画面では欄の高さが決まっていて、入りきらない行は CSS で右の見えない列へ回る（styles.css の「1画面に収める」）。
 * 回った行は見えないので、キーボードで移ってもどこにいるか分からなくなる。そこで inert にして届かないようにする。
 * 行が入れ替わったときと、欄の大きさが変わったときに測り直す。
 *
 * hideCut: 欄が1行より低いと、最初の行だけは折り返されずに下が切れて見える。そうした行も隠す（data-cut を付け、CSS で見えなくする）。
 */
export function useFitList<T extends HTMLElement>(hideCut = false) {
  return useCallback((el: T | null) => {
    if (!el) return;
    const mark = () => {
      const box = el.getBoundingClientRect();
      for (const item of el.children) {
        if (!(item instanceof HTMLElement)) continue;
        const r = item.getBoundingClientRect();
        const cut = hideCut && r.bottom > box.top + el.clientHeight + 1;
        item.inert = r.left - box.left >= el.clientWidth || cut;
        item.toggleAttribute("data-cut", cut);
      }
    };
    mark();
    const ro = new ResizeObserver(mark);
    ro.observe(el);
    const mo = new MutationObserver(mark);
    mo.observe(el, { childList: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [hideCut]);
}

/**
 * 包む枠に入る行数を数え、中の本文を切る行数（--lines）にする。狭い画面では CSS の行数（6行）のまま。
 * 本文そのものではなく枠を測るのは、本文の高さを欄から決めると Chrome が行数の指定を効かせなかったため。
 *
 * 本文が枠に入りきるときは、枠を中身の高さにする（read__fit--loose）。枠が欄いっぱいに広がったままだと、
 * 本文の下に置く出典などが欄の一番下まで離れる（高さ1290px の画面で実際に離れた）。
 * 測るときは毎回いったん広げた形に戻すので、欄が狭くなれば切る形に戻る。
 *
 * onClip には本文が切れているかを渡す（「続きを読む」を出すかどうかに使う）。
 * 本文と親も見張るのは、たたんだときや欄だけが縮んだときに、枠の大きさが変わらないことがあるため。
 */
export function useFitLines<T extends HTMLElement>(onClip?: (clipped: boolean) => void) {
  return useCallback(
    (el: T | null) => {
      if (!el) return;
      const text = el.firstElementChild;
      if (!(text instanceof HTMLElement)) return;
      const fit = () => {
        el.style.removeProperty("--lines");
        el.classList.remove("read__fit--loose", "read__fit--tight");
        // 高さが欄から決まるのは広い画面だけ（CSS で contain: size を付けたとき）
        if (!getComputedStyle(el).contain.includes("size")) {
          onClip?.(text.scrollHeight > text.clientHeight + 1);
          return;
        }
        const css = getComputedStyle(text);
        const line = parseFloat(css.lineHeight);
        const room = el.clientHeight - parseFloat(css.marginTop);
        if (!(line > 0)) return;
        if (text.scrollHeight <= room + 1) {
          el.classList.add("read__fit--loose");
          onClip?.(false);
        } else {
          const lines = Math.floor(room / line);
          el.style.setProperty("--lines", String(Math.max(1, lines)));
          // 1行も入らないときは、半端に切れた行を見せない
          if (lines < 1) el.classList.add("read__fit--tight");
          onClip?.(true);
        }
      };
      fit();
      const ro = new ResizeObserver(fit);
      ro.observe(el);
      ro.observe(text);
      if (el.parentElement) ro.observe(el.parentElement);
      return () => ro.disconnect();
    },
    [onClip],
  );
}
