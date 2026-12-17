import { useState, type CSSProperties, type FormEvent } from "react";
import type { UsageWindow } from "../../helper/parse";
import { useFitList } from "./fit";
import { HelperTrouble } from "./HelperTrouble";
import { savePlace, type Place } from "./settings";
import { getJson, HELPER, isArrayOf, isObj, str, useRemote, type Remote } from "./useRemote";
import {
  describeWeather,
  formatDay,
  geocodeUrl,
  mergeHits,
  parseGeocode,
  placeQueries,
  type Day,
  type Forecast,
  type PlaceHit,
  type Sky,
} from "./weather";

const isWindow = (v: unknown): v is UsageWindow => isObj(v) && str(v.label) && typeof v.percent === "number";
const parseWindows = isArrayOf(isWindow);
const WEEK = ["日", "月", "火", "水", "木", "金", "土"];

function formatReset(iso: string | null, now: number): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  // 10:00 ちょうどの前後で 9:59 と出ないよう、分に丸める
  const d = new Date(Math.round(t / 60_000) * 60_000);
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const sameDay = new Date(now).toDateString() === d.toDateString();
  return sameDay ? `${time} に戻る` : `${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）${time} に戻る`;
}

/** 「12:45現在」。取った時刻が読めなければ空 */
export function formatAsOf(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = new Date(t);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}現在`;
}

export function UsageBox() {
  const [usage, reload] = useRemote(`${HELPER}/usage`, 5 * 60_000, parseWindows);
  return (
    <section className="box" aria-labelledby="usage-heading">
      <div className="box__heading">
        <h2 id="usage-heading">Claude の使用量</h2>
        {usage.state === "ok" && <span className="num">{formatAsOf(usage.at)}</span>}
      </div>
      {usage.state === "ok" && usage.data.length > 0 ? (
        <ul className="bars">
          {usage.data.slice(0, 3).map((u, i) => {
            const p = Math.min(100, Math.max(0, u.percent));
            return (
              <li key={u.label} className={`bar${p >= 80 ? " bar--hot" : ""}`} style={{ "--i": i } as CSSProperties}>
                <p className="bar__head">
                  <span className="bar__label">{u.label}</span>
                  <b className="num">{u.percent}%</b>
                </p>
                <div
                  className="bar__track"
                  role="meter"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={p}
                  aria-label={`${u.label}の使用量`}
                >
                  <span className="bar__fill" style={{ "--p": p } as CSSProperties} />
                </div>
                <p className="bar__reset">{formatReset(u.resetsAt, Date.now())}</p>
              </li>
            );
          })}
        </ul>
      ) : usage.state === "error" ? (
        <HelperTrouble reason={usage.reason} onRetry={reload} />
      ) : (
        <p className="box__quiet">読み込み中</p>
      )}
    </section>
  );
}

export function SkyIcon({ sky }: { sky: Sky }) {
  const sun = (
    <g className="sky__sun">
      <circle cx="24" cy="24" r="9" fill="var(--c3)" />
      <g stroke="var(--c3)" strokeWidth="3" strokeLinecap="round">
        <path d="M24 5v5M24 38v5M5 24h5M38 24h5M10.6 10.6l3.5 3.5M33.9 33.9l3.5 3.5M10.6 37.4l3.5-3.5M33.9 14.1l3.5-3.5" />
      </g>
    </g>
  );
  const cloud = (x = 0, y = 0) => (
    <g transform={`translate(${x} ${y})`}>
      <path className="sky__cloud" d="M14 36h20a8 8 0 0 0 0-16 11 11 0 0 0-21-2 9 9 0 0 0 1 18Z" fill="var(--sky-cloud)" />
    </g>
  );
  return (
    <svg className="sky" viewBox="0 0 48 48" aria-hidden="true">
      {sky === "sun" && sun}
      {sky === "partly" && (
        <>
          <g transform="translate(-6 -6) scale(.8)">{sun}</g>
          {cloud(2, 4)}
        </>
      )}
      {(sky === "cloud" || sky === "fog") && cloud(0, 0)}
      {sky === "fog" && <path d="M8 42h32M12 46h24" stroke="var(--sub)" strokeWidth="2.5" strokeLinecap="round" />}
      {(sky === "rain" || sky === "storm") && (
        <>
          {cloud(0, -4)}
          {sky === "rain" ? (
            <g className="sky__rain" stroke="var(--c1)" strokeWidth="3" strokeLinecap="round">
              <path d="M16 38l-2 6" />
              <path d="M25 38l-2 6" />
              <path d="M34 38l-2 6" />
            </g>
          ) : (
            <path className="sky__bolt" d="M26 34l-6 8h6l-4 6" fill="none" stroke="var(--c3)" strokeWidth="3" strokeLinejoin="round" />
          )}
        </>
      )}
      {sky === "snow" && (
        <>
          {cloud(0, -4)}
          <g className="sky__rain" fill="var(--c1)">
            <circle cx="16" cy="41" r="2.4" />
            <circle cx="25" cy="44" r="2.4" />
            <circle cx="34" cy="41" r="2.4" />
          </g>
        </>
      )}
    </svg>
  );
}

export function WeatherBox({
  place,
  forecast,
  onRetry,
  onPlace,
}: {
  place: Place;
  forecast: Remote<Forecast>;
  onRetry: () => void;
  onPlace: (p: Place) => void;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <section className="box" aria-labelledby="weather-heading">
      <h2 id="weather-heading" className="box__heading">
        天気
        <button type="button" className="text-button" onClick={() => setPicking((v) => !v)} aria-expanded={picking}>
          {place.name}
        </button>
      </h2>
      {picking ? (
        <PlacePicker
          onPick={(p) => {
            savePlace(p);
            onPlace(p);
            setPicking(false);
          }}
          onCancel={() => setPicking(false)}
        />
      ) : forecast.state === "ok" ? (
        <WeatherView f={forecast.data} />
      ) : forecast.state === "error" ? (
        <p className="trouble">
          <span>天気を取れませんでした</span>
          <button type="button" className="text-button" onClick={onRetry}>
            取り直す
          </button>
        </p>
      ) : (
        <p className="box__quiet">読み込み中</p>
      )}
    </section>
  );
}

function WeatherView({ f }: { f: Forecast }) {
  const later = useFitList<HTMLOListElement>(true);
  return (
    <>
      <div className="wx">
        <WeatherDay label="今日" day={f.today} now={f.now} />
        {f.tomorrow && <WeatherDay label="明日" day={f.tomorrow} />}
      </div>
      {f.later.length > 0 && (
        <ol ref={later} className="wx__later" aria-label="この先の天気">
          {f.later.map((d) => {
            const w = describeWeather(d.code);
            return (
              <li key={d.date} className="wx__row">
                <span className="wx__row-date">{formatDay(d.date)}</span>
                <SkyIcon sky={w.sky} />
                <span className="visually-hidden">{w.text}</span>
                <span className="wx__row-temp num">
                  {d.max}°<small>{d.min}°</small>
                </span>
                <span className="wx__row-rain num">
                  {d.rain !== null && (
                    <>
                      <span className="visually-hidden">降水確率</span>
                      {d.rain}%
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <p className="wx__source">
        予報:{" "}
        <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
          Open-Meteo
        </a>
      </p>
    </>
  );
}

function WeatherDay({ label, day, now }: { label: string; day: Day; now?: number }) {
  const w = describeWeather(day.code);
  return (
    <div className="wx__day">
      <p className="wx__when">
        <b>{label}</b> {formatDay(day.date)}
      </p>
      <SkyIcon sky={w.sky} />
      <p className="wx__temp num">
        {day.max}°<small>{day.min}°</small>
      </p>
      <p className="wx__text">
        {w.text}
        {now !== undefined && <span className="wx__now">今 {now}°</span>}
      </p>
      {day.rain !== null && (
        <p className="wx__rain">
          降水確率 <b className="num">{day.rain}%</b>
        </p>
      )}
    </div>
  );
}

function PlacePicker({ onPick, onCancel }: { onPick: (p: Place) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const [hits, setHits] = useState<PlaceHit[] | null>(null);
  const [error, setError] = useState(false);

  const search = (e: FormEvent) => {
    e.preventDefault();
    const queries = placeQueries(text);
    if (queries.length === 0) return;
    setError(false);
    Promise.allSettled(queries.map((q) => getJson(geocodeUrl(q)).then(parseGeocode))).then((results) => {
      const lists = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      if (lists.length === 0) return setError(true);
      setHits(mergeHits(lists));
    });
  };

  return (
    <div className="picker">
      <form className="picker__form" onSubmit={search}>
        <label className="visually-hidden" htmlFor="place-input">
          地名
        </label>
        <input
          id="place-input"
          className="mini-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="地名（例: 横浜）"
          autoComplete="off"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Escape") onCancel();
          }}
        />
        <button type="submit" className="pill">
          探す
        </button>
      </form>
      {error && <p className="box__quiet">探せませんでした。少しおいてもう一度試してください</p>}
      {hits && hits.length === 0 && <p className="box__quiet">見つかりませんでした</p>}
      {hits && hits.length > 0 && (
        <ul className="picker__hits">
          {hits.map((h) => (
            <li key={`${h.latitude},${h.longitude}`}>
              <button
                type="button"
                className="picker__hit"
                onClick={() => onPick({ name: h.name, latitude: h.latitude, longitude: h.longitude })}
              >
                {h.name}
                {h.area && <small>{h.area}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
