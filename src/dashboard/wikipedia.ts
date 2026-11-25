export type Article = { title: string; extract: string; url: string; image: string | null };

/** 1回に引く件数。この中から読みごたえのある1件を選ぶ */
const DRAW = 8;
/** 冒頭がこれより短い項目（書きかけ・地名だけの項目など）は選ばない */
const MIN_EXTRACT = 80;

/**
 * ランダムな記事を DRAW 件、冒頭の文・画像・アドレスつきで引く。
 * 以前は1件ずつ引いていたが、1〜2文だけの項目がよく出た。まとめて引いて選ぶと、問い合わせは1回のまま中身のある記事を出せる。
 */
export const RANDOM_URL = `https://ja.wikipedia.org/w/api.php?${new URLSearchParams({
  action: "query",
  generator: "random",
  grnnamespace: "0",
  grnlimit: String(DRAW),
  prop: "extracts|pageimages|info|pageprops",
  exintro: "1",
  explaintext: "1",
  exlimit: String(DRAW),
  piprop: "thumbnail",
  pithumbsize: "480",
  inprop: "url",
  ppprop: "disambiguation",
  format: "json",
  formatversion: "2",
  origin: "*",
})}`;

const str = (v: unknown): v is string => typeof v === "string";

/** 応答から、出せる記事だけを取り出す（曖昧さ回避・一覧・短すぎる項目は外す） */
export function parseRandom(raw: unknown): Article[] {
  const pages = (raw as { query?: { pages?: unknown } } | null)?.query?.pages;
  if (!Array.isArray(pages)) return [];
  const out: Article[] = [];
  for (const v of pages) {
    const p = v as {
      title?: unknown;
      extract?: unknown;
      fullurl?: unknown;
      thumbnail?: { source?: unknown };
      pageprops?: { disambiguation?: unknown };
    };
    if (!str(p.title) || !str(p.extract) || !str(p.fullurl)) continue;
    if (!p.fullurl.startsWith("https://ja.wikipedia.org/")) continue;
    if (p.pageprops && "disambiguation" in p.pageprops) continue;
    if (/一覧$|の一覧/.test(p.title)) continue;
    // 冒頭の文は段落の切れ目で改行が入る。1段落として出す
    const extract = p.extract.replace(/\s+/g, " ").trim();
    if (extract.length < MIN_EXTRACT) continue;
    const src = p.thumbnail?.source;
    const image = str(src) && /^https:\/\/[a-z.]+\.wikimedia\.org\//.test(src) ? src : null;
    out.push({ title: p.title, extract, url: p.fullurl, image });
  }
  return out;
}

/** 画像のある記事を先に並べる。引いた順はランダムなので、引くたびに違う並びになる */
export function orderArticles(list: Article[]): Article[] {
  return [...list.filter((a) => a.image), ...list.filter((a) => !a.image)];
}
