// ひとつめの「係」。PC の中の情報（予定・Tech News・作問の種・note・Claude の使用量）を
// 127.0.0.1 だけで待ち受けて、ひとつめの画面にだけ JSON で渡す。
// 起動: node helper/server.ts（Node 24 の型の読み飛ばしで動く。依存パッケージなし）
import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hasOwnItems, loadBackup, MAX_BACKUP_BYTES, parseBackupItems, saveBackup } from "./backup.ts";
import { checkDay, isPrTitle, isPublicUrl, keepNote, parseNoteApi, parseNoteTags, pickIcon, parseNoteRss, parseSeeds, parseTechNews, parseTechNewsMore, pickDailyFile, toEvents, toUsage } from "./parse.ts";

export const PORT = 47615;
// 2: note を {order, items} で返す・/calendar に date を足した。3: /icon を足した。4: /usage に取った時刻 at を足した。
// 5: 保存の控え（GET・POST /backup）を足した。6: 使用量のログインが切れたら Claude Code に延ばしてもらう
const VERSION = "6";
// 手元の開発ページは HITOTSUME_DEV=1 のときだけ許す。ふだんは別プロジェクトの開発ページから読まれないようにする
const ALLOWED_ORIGINS = new Set([
  "https://iiiitiiitiiti.github.io",
  ...(process.env.HITOTSUME_DEV ? ["http://localhost:5173", "http://localhost:4173"] : []),
]);
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

const TECHNEWS_DIR = process.env.HITOTSUME_TECHNEWS_DIR ?? "G:\\マイドライブ\\Bookmarklet plug-in\\local\\docs\\technews";
const SEEDS_DIR = process.env.HITOTSUME_SEEDS_DIR ?? "G:\\マイドライブ\\クイズ\\Claude資料\\作問の種";
const BACKUP_DIR = process.env.HITOTSUME_BACKUP_DIR ?? join(homedir(), ".hitotsume", "backups");
const CREDENTIALS = join(homedir(), ".claude", ".credentials.json");
const CLAUDE_EXE = join(homedir(), ".local", "bin", "claude.exe");
const VSCODE_EXTENSIONS = join(homedir(), ".vscode", "extensions");
const OUTLOOK_SCRIPT = fileURLToPath(new URL("./outlook-today.ps1", import.meta.url));

/** at: 係が取りに行った時刻（ISO）。控えを返すときも取った時刻のまま */
type Result = { ok: true; data: unknown; date?: string; at?: string } | { ok: false; reason: string };

/** 端点ごとの控え。期限内なら控えを返し、取りに行っている最中の要求は同じ結果に相乗りさせる */
const cache = new Map<string, { at: number; value?: Result; pending?: Promise<Result> }>();
function cached(key: string, ttlMs: number, load: () => Promise<Result>): Promise<Result> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit?.value && now - hit.at < ttlMs) return Promise.resolve(hit.value);
  if (hit?.pending) return hit.pending;
  const pending = load()
    .catch((): Result => ({ ok: false, reason: "failed" }))
    .then((value) => {
      // 失敗は短く控えて、すぐ取り直せるようにする
      cache.set(key, { at: value.ok ? Date.now() : Date.now() - ttlMs + 30_000, value });
      return value;
    });
  cache.set(key, { at: hit?.at ?? 0, value: hit?.value, pending });
  return pending;
}

function localDate(d = new Date()): string {
  return d.toLocaleDateString("sv-SE"); // YYYY-MM-DD（この PC の時刻で）
}

/** Outlook の読み取りは1本ずつ流す。日を続けて送られても PowerShell を同時に何本も起こさない */
let outlookQueue: Promise<unknown> = Promise.resolve();
function runOutlook(date: string): Promise<Result> {
  const run = outlookQueue.then(() => readOutlook(date));
  outlookQueue = run;
  return run;
}

function readOutlook(date: string): Promise<Result> {
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", OUTLOOK_SCRIPT, "-Date", date],
      { timeout: 20_000, windowsHide: true, encoding: "utf8", maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err) return resolve({ ok: false, reason: "read_failed" });
        try {
          const raw: unknown = JSON.parse(stdout.replace(/^\uFEFF/, "").trim() || "[]");
          if (raw && typeof raw === "object" && !Array.isArray(raw) && "error" in raw)
            return resolve({ ok: false, reason: String((raw as { error: unknown }).error) });
          resolve({ ok: true, data: toEvents(raw), date });
        } catch {
          resolve({ ok: false, reason: "read_failed" });
        }
      },
    );
  });
}

async function readDaily(dir: string): Promise<{ text: string; date: string } | null> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return null;
  }
  const pick = pickDailyFile(names, localDate());
  if (!pick) return null;
  return { text: await readFile(join(dir, pick.name), "utf8"), date: pick.date };
}

async function loadTechNews(): Promise<Result> {
  const f = await readDaily(TECHNEWS_DIR);
  if (!f) return { ok: false, reason: "no_file" };
  return { ok: true, data: { highlights: parseTechNews(f.text), more: parseTechNewsMore(f.text) }, date: f.date };
}

async function loadSeeds(): Promise<Result> {
  const f = await readDaily(SEEDS_DIR);
  if (!f) return { ok: false, reason: "no_file" };
  return { ok: true, data: parseSeeds(f.text), date: f.date };
}

/** タグの人気記事。人気順の窓口（非公式）が使えなければ、公式の RSS の新着に切り替える */
const noteInit = () => ({ headers: { "User-Agent": "hitotsume-helper/1" }, signal: AbortSignal.timeout(10_000) });

/** 記事ごとのタグ。記事のタグはめったに変わらないので1日控える。読めなければ null（その記事は出さない） */
const noteTagCache = new Map<string, { at: number; tags: string[] | null }>();
async function noteTags(key: string): Promise<string[] | null> {
  const hit = noteTagCache.get(key);
  if (hit && Date.now() - hit.at < 24 * 60 * MIN) return hit.tags;
  let tags: string[] | null = null;
  try {
    const res = await fetch(`https://note.com/api/v3/notes/${key}`, noteInit());
    if (res.ok) tags = parseNoteTags(await res.json());
  } catch {
    // 読めなかった記事は出さない
  }
  if (noteTagCache.size > 2000) noteTagCache.clear();
  noteTagCache.set(key, { at: Date.now(), tags });
  return tags;
}

/** 人気の上位から、タグを付けすぎた記事と PR の記事を外して5件。一度に読む記事の詳しい情報は20件まで */
async function loadNote(tagName: string): Promise<Result> {
  const t = encodeURIComponent(tagName);
  try {
    const res = await fetch(`https://note.com/api/v3/hashtags/${t}/notes?order=hot&page=1`, noteInit());
    if (res.ok) {
      const candidates = parseNoteApi(await res.json(), 50).filter((n) => !isPrTitle(n.title));
      const items = [];
      for (const n of candidates.slice(0, 20)) {
        const tags = await noteTags(n.url.slice(n.url.lastIndexOf("/") + 1));
        if (tags && keepNote(n.title, tags)) items.push(n);
        if (items.length >= 5) break;
      }
      if (items.length > 0) return { ok: true, data: { order: "hot", items } };
    }
  } catch {
    // RSS へ
  }
  const res = await fetch(`https://note.com/hashtag/${t}/rss`, noteInit());
  if (!res.ok) return { ok: false, reason: "fetch_failed" };
  return { ok: true, data: { order: "new", items: parseNoteRss(await res.text(), 5) } };
}

type Login = { token?: string; expiresAt: number };

/** Mac の Claude Code はログインをファイルでなくキーチェーンに置く。初回は macOS が読んでよいかを持ち主に聞く */
function readKeychainLogin(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "/usr/bin/security",
      ["find-generic-password", "-s", "Claude Code-credentials", "-w"],
      { timeout: 60_000, encoding: "utf8" },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
  });
}

async function readLogin(): Promise<Login | null> {
  try {
    const text = process.platform === "darwin" ? await readKeychainLogin() : await readFile(CREDENTIALS, "utf8");
    const cred = JSON.parse(text) as {
      claudeAiOauth?: { accessToken?: string; expiresAt?: number };
    };
    return { token: cred.claudeAiOauth?.accessToken, expiresAt: cred.claudeAiOauth?.expiresAt ?? 0 };
  } catch {
    return null;
  }
}

const expired = (l: Login) => l.expiresAt > 0 && l.expiresAt < Date.now() + 60_000;

let lastRenew = 0;

/** Claude Code の本体。Mac は PATH に無く VS Code 拡張の中にあり、拡張の更新で版の付いたフォルダ名が変わるので毎回いちばん新しいものを選ぶ */
async function claudeExe(): Promise<string> {
  if (process.platform !== "darwin") return CLAUDE_EXE;
  try {
    const ver = (n: string) => (n.match(/^anthropic\.claude-code-([\d.]+)-darwin-/)?.[1] ?? "").split(".").map(Number);
    const dirs = (await readdir(VSCODE_EXTENSIONS)).filter((n) => ver(n).length > 1);
    dirs.sort((a, b) => {
      const [x, y] = [ver(a), ver(b)];
      for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
      return 0;
    });
    const latest = dirs.at(-1);
    if (latest) return join(VSCODE_EXTENSIONS, latest, "resources", "native-binary", "claude");
  } catch {
    // 拡張が無ければ下へ
  }
  return join(homedir(), ".local", "bin", "claude");
}

/**
 * 保存済みのログインが切れたら、持ち主の Claude Code に延ばしてもらう（`claude auth status` を動かすと延びる。2026-12-17 確認）。
 * 係が自分で更新の手続きをしないのは、ログインを回すのは Claude Code に任せ、両者で取り合わないため。
 * Claude のアプリから起動された係でもこの PC のログインを使わせるよう、アプリが渡す環境変数を外す。10分に1回まで。
 */
async function renewLogin(): Promise<void> {
  if (Date.now() - lastRenew < 10 * 60_000) return;
  lastRenew = Date.now();
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/i.test(k)));
  const exe = await claudeExe();
  return new Promise((resolve) => {
    execFile(exe, ["auth", "status"], { env, timeout: 30_000, windowsHide: true }, () => resolve());
  });
}

/** Claude の使用量。この PC に保存済みのログインを読む。切れていれば Claude Code に延ばしてもらってから読み直す */
async function loadUsage(): Promise<Result> {
  let login = await readLogin();
  if (login && (!login.token || expired(login))) {
    await renewLogin();
    login = await readLogin();
  }
  if (!login?.token) return { ok: false, reason: "no_login" };
  if (expired(login)) return { ok: false, reason: "expired" };
  const res = await fetch("https://api.anthropic.com/api/oauth/usage", {
    headers: { Authorization: `Bearer ${login.token}`, "anthropic-beta": "oauth-2025-04-20" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return { ok: false, reason: res.status === 401 ? "expired" : "fetch_failed" };
  const windows = toUsage(await res.json());
  if (windows.length === 0) return { ok: false, reason: "unknown_shape" };
  return { ok: true, data: windows, at: new Date().toISOString() };
}

const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

/**
 * よく見るサイトのアイコンを探す。見つけた画像の URL を返し、画面はそれを直接読む。
 * 1. ページが指定するアイコン（Google マップのピンなど。サイト共通の favicon.ico とは違うことがある）
 * 2. Google が控えているそのページのアイコン（Gmail のようにログイン画面へ飛ばされるページ用。
 *    無いページには地球の絵を 404 つきで返すので、200 のときだけ使う）
 * 3. サイト共通の /favicon.ico
 */
async function loadIcon(page: string): Promise<Result> {
  const req = new URL(page);
  const signal = () => AbortSignal.timeout(8_000);
  try {
    const res = await fetch(page, {
      headers: { "User-Agent": BROWSER_UA, Accept: "text/html", "Accept-Language": "ja" },
      signal: signal(),
    });
    // 別のホスト（ログイン画面など）へ飛ばされたら、そのページのアイコンは当てにしない
    if (res.ok && new URL(res.url).hostname === req.hostname && (res.headers.get("content-type") ?? "").includes("html")) {
      const icon = pickIcon((await res.text()).slice(0, 512_000), res.url);
      if (icon) return { ok: true, data: { icon } };
    }
  } catch {
    // 次の手へ
  }
  const google = `https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=64&url=${encodeURIComponent(page)}`;
  try {
    const res = await fetch(google, { signal: signal() });
    if (res.status === 200) return { ok: true, data: { icon: google } };
  } catch {
    // 次の手へ
  }
  try {
    const res = await fetch(`${req.origin}/favicon.ico`, { headers: { "User-Agent": BROWSER_UA }, signal: signal() });
    if (res.ok && (res.headers.get("content-type") ?? "").startsWith("image/")) return { ok: true, data: { icon: res.url } };
  } catch {
    // 見つからない
  }
  return { ok: true, data: { icon: null } };
}

const MIN = 60_000;

async function route(url: URL): Promise<{ status: number; body: Result | { ok: true; version: string } }> {
  switch (url.pathname) {
    case "/version":
      return { status: 200, body: { ok: true, version: VERSION } };
    case "/calendar": {
      const day = url.searchParams.get("date") ?? localDate();
      if (!checkDay(day, localDate())) return { status: 400, body: { ok: false, reason: "bad_date" } };
      return { status: 200, body: await cached(`calendar:${day}`, 5 * MIN, () => runOutlook(day)) };
    }
    case "/technews":
      return { status: 200, body: await cached("technews", 10 * MIN, loadTechNews) };
    case "/seeds":
      return { status: 200, body: await cached("seeds", 10 * MIN, loadSeeds) };
    case "/usage":
      return { status: 200, body: await cached("usage", 5 * MIN, loadUsage) };
    case "/icon": {
      const page = url.searchParams.get("url") ?? "";
      if (page.length > 2000 || !isPublicUrl(page)) return { status: 400, body: { ok: false, reason: "bad_url" } };
      return { status: 200, body: await cached(`icon:${page}`, 24 * 60 * MIN, () => loadIcon(page)) };
    }
    case "/backup": {
      const b = await loadBackup(BACKUP_DIR);
      return { status: 200, body: b ? { ok: true, data: { items: b.items }, at: b.at } : { ok: false, reason: "none" } };
    }
    case "/note": {
      const t = (url.searchParams.get("tag") ?? "").trim().replace(/^#/, "");
      if (!t || t.length > 40 || /[/?#\\%]/.test(t)) return { status: 400, body: { ok: false, reason: "bad_tag" } };
      return { status: 200, body: await cached(`note:${t}`, 30 * MIN, () => loadNote(t)) };
    }
    default:
      return { status: 404, body: { ok: false, reason: "not_found" } };
  }
}

function send(res: ServerResponse, status: number, body: unknown, origin?: string) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

/** 画面から届いた控えを受け取って書く。大きすぎる・形が違うものは書かない */
function receiveBackup(req: IncomingMessage, res: ServerResponse, origin: string) {
  const chunks: Buffer[] = [];
  let size = 0;
  let tooBig = false;
  req.on("data", (c: Buffer) => {
    size += c.length;
    if (size > MAX_BACKUP_BYTES) tooBig = true;
    else chunks.push(c);
  });
  req.on("end", () => {
    if (tooBig) return send(res, 413, { ok: false, reason: "too_big" }, origin);
    let items: Record<string, string> | null = null;
    try {
      items = parseBackupItems(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    } catch {
      items = null;
    }
    if (!items) return send(res, 400, { ok: false, reason: "bad_backup" }, origin);
    if (!hasOwnItems(items)) return send(res, 409, { ok: false, reason: "looks_wiped" }, origin);
    saveBackup(BACKUP_DIR, items, localDate())
      .then(() => send(res, 200, { ok: true, data: null }, origin))
      .catch(() => send(res, 500, { ok: false, reason: "failed" }, origin));
  });
}

export function handle(req: IncomingMessage, res: ServerResponse) {
  const origin = req.headers.origin;
  // 何かをする前に、相手がひとつめの画面か・宛先がこの PC かを確かめる
  if (!ALLOWED_HOSTS.has(req.headers.host ?? "") || !origin || !ALLOWED_ORIGINS.has(origin)) {
    return send(res, 403, { ok: false, reason: "forbidden" });
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Private-Network": "true",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    });
    return res.end();
  }
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  if (req.method === "POST" && url.pathname === "/backup") return receiveBackup(req, res, origin);
  if (req.method !== "GET") return send(res, 405, { ok: false, reason: "method" }, origin);
  route(url)
    .then(({ status, body }) => send(res, status, body, origin))
    .catch(() => send(res, 500, { ok: false, reason: "failed" }, origin));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = createServer(handle);
  server.on("error", (e: NodeJS.ErrnoException) => {
    // すでに別の係が動いていれば、こちらは何もせず終わる
    if (e.code === "EADDRINUSE") process.exit(0);
    throw e;
  });
  server.listen(PORT, "127.0.0.1");
}
