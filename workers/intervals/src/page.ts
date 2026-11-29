// /view/morning のページ。データは /api/morning から読む。描画は ECharts
// 指標ごとに 1 段: 数字・目盛りつきの物差し（帯が 28 日の平均 ± 標準偏差、丸が今朝）・流れのグラフ。睡眠には入眠と起床の時刻も出す。
// スマホは数字の横に直近 30 日の小さなグラフ、広い画面は右に 90 日のグラフを置く
export const MORNING_PAGE = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>朝の体調</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@300;400;500&display=swap">
<style>
:root {
  --mist: #eaf0f3;
  --paper: #f7fafb;
  --ink: #1d2830;
  --quiet: #5a6a75;
  --rule: #d5dfe4;
  --tick: #9fb0ba;
  --band: #cfdfe7;
  --today: #3a3f9e;
  --avg: #8c9ca6;
  --good: #1f6f60;
  --care: #9a5a12;
  --font: "Zen Kaku Gothic New", "Hiragino Sans", "Noto Sans JP", sans-serif;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root {
    --mist: #0f151a;
    --paper: #151d23;
    --ink: #dde6eb;
    --quiet: #93a3ad;
    --rule: #26333c;
    --tick: #4f626e;
    --band: #22384a;
    --today: #a3a8ff;
    --avg: #6f818c;
    --good: #5cc4ad;
    --care: #e2a256;
    color-scheme: dark;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0; background: var(--mist); color: var(--ink); font-family: var(--font);
  font-size: 15px; line-height: 1.5; -webkit-font-smoothing: antialiased;
  padding-top: max(20px, env(safe-area-inset-top));
  padding-bottom: max(28px, env(safe-area-inset-bottom));
  padding-left: max(16px, env(safe-area-inset-left));
  padding-right: max(16px, env(safe-area-inset-right));
}
main { max-width: 1180px; margin: 0 auto; display: grid; gap: 16px; }
header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 18px; }
h1 { font-size: 1.3rem; font-weight: 500; margin: 0; }
.aside { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; font-size: 12px; color: var(--quiet); }
.aside.error { color: var(--care); }
.legend { display: none; align-items: center; gap: 6px; }
.legend i { display: inline-block; }
.sheet { background: var(--paper); border-radius: 14px; padding: 0 16px; }
.metric { display: grid; grid-template-columns: minmax(0, 1fr) 150px; gap: 8px 14px; align-items: center; padding: 16px 0; border-top: 1px solid var(--rule); }
.metric:first-child { border-top: 0; }
.head { display: grid; gap: 2px; }
.name { font-size: 13px; color: var(--quiet); }
.value { font-size: 2.1rem; font-weight: 300; line-height: 1.1; font-variant-numeric: tabular-nums; }
.value small { font-size: 0.85rem; font-weight: 400; color: var(--quiet); margin-left: 4px; }
.verdict { font-size: 13px; font-weight: 500; }
.span { font-size: 13px; color: var(--quiet); font-variant-numeric: tabular-nums; }
.verdict.good { color: var(--good); } .verdict.care { color: var(--care); } .verdict.none { color: var(--quiet); }
.spark { height: 56px; }
.scale { grid-column: 1 / -1; display: grid; gap: 2px; }
.ruler { position: relative; height: 26px; }
.ruler .track { position: absolute; left: 0; right: 0; top: 12px; height: 2px; background: var(--rule); }
.ruler .inner { position: absolute; top: 0; bottom: 0; left: 9px; right: 9px; }
.ruler .band { position: absolute; top: 6px; height: 14px; border-radius: 7px; background: var(--band); }
.ruler .dot { position: absolute; top: 4px; width: 18px; height: 18px; margin-left: -9px; border-radius: 50%; background: var(--today); box-shadow: 0 0 0 3px var(--paper); }
.ticks { position: relative; height: 22px; margin: 0 9px; font-size: 11px; color: var(--quiet); font-variant-numeric: tabular-nums; }
.ticks span { position: absolute; top: 0; }
.ticks .line { width: 1px; height: 5px; background: var(--tick); }
.ticks .label { top: 6px; transform: translateX(-50%); white-space: nowrap; }
.week { grid-column: 1 / -1; font-size: 12px; color: var(--quiet); font-variant-numeric: tabular-nums; }

@media (min-width: 760px) {
  body { padding-left: max(32px, env(safe-area-inset-left)); padding-right: max(32px, env(safe-area-inset-right)); }
  .legend { display: inline-flex; }
  .sheet { padding: 0 28px; }
  .metric { grid-template-columns: 340px minmax(0, 1fr); grid-template-rows: auto auto auto; column-gap: 40px; padding: 22px 0; }
  .head { grid-column: 1; grid-row: 1; grid-template-columns: 1fr auto; align-items: baseline; }
  .head .verdict { display: none; }
  .value { font-size: 2.5rem; grid-row: 1 / 3; grid-column: 2; }
  .scale { grid-column: 1; grid-row: 2; }
  .week { grid-column: 1; grid-row: 3; display: flex; gap: 12px; }
  .week .verdict { display: inline; }
  .spark { grid-column: 2; grid-row: 1 / 4; height: 150px; }
}
@media (max-width: 759px) { .week .verdict { display: none; } }
</style>
</head>
<body>
<main>
  <header>
    <h1 id="title">今朝の体調</h1>
    <div class="aside" id="aside">
      <span class="legend"><i style="width:10px;height:10px;border-radius:50%;background:var(--today)"></i>今朝</span>
      <span class="legend"><i style="width:14px;height:8px;border-radius:4px;background:var(--band)"></i>28日 ±1σ</span>
      <span class="legend"><i style="width:14px;height:2px;background:var(--avg)"></i>7日平均</span>
      <span id="meta">読み込み中</span>
    </div>
  </header>
  <section class="sheet" id="sheet" aria-label="今朝の値"></section>
</main>
<script src="https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js" integrity="sha384-Mx5lkUEQPM1pOJCwFtUICyX45KNojXbkWdYhkKUKsbv391mavbfoAmONbzkgYPzR" crossorigin="anonymous"></script>
<script>
// scale: 表示の単位へ直す。steps: 目盛りの刻みの候補（表示の単位で）
const METRICS = [
  { key: "hrv", label: "HRV", unit: "ms", good: "high", scale: (v) => v, digits: 0, steps: [2, 5, 10, 20], words: ["低め", "高め"] },
  { key: "resting_hr", label: "安静時心拍", unit: "bpm", good: "low", scale: (v) => v, digits: 0, steps: [1, 2, 5, 10], words: ["低め", "高め"] },
  { key: "sleep_secs", label: "睡眠時間", unit: "h", good: "high", scale: (v) => v / 3600, digits: 1, steps: [0.5, 1, 2], words: ["短め", "長め"] },
];
const WIDE = window.matchMedia("(min-width: 760px)");
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function stats(m, row) {
  const f = (k) => (typeof row?.[k] === "number" ? m.scale(row[k]) : null);
  return { v: f(m.key), mean: f(m.key + "_avg28"), sd: typeof row?.[m.key + "_sd28"] === "number" ? m.scale(row[m.key + "_sd28"]) : null, week: f(m.key + "_avg7") };
}
const fmt = (m, v) => v.toFixed(m.digits);

function verdict(m, s) {
  if (s.v === null) return { cls: "none", text: "未着" };
  if (s.mean === null || s.sd === null) return { cls: "none", text: "" };
  const low = s.v < s.mean - s.sd, high = s.v > s.mean + s.sd;
  if (!low && !high) return { cls: "good", text: "ふつう" };
  const better = (high && m.good === "high") || (low && m.good === "low");
  return { cls: better ? "good" : "care", text: high ? m.words[1] : m.words[0] };
}

const clock = (iso) => new Date(iso).toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "numeric", minute: "2-digit" });

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// 帯・今朝・7 日平均が収まる範囲を、5〜8 本の目盛りで切りのよい値に広げる
function axis(m, s) {
  const pts = [s.v, s.week, s.mean === null || s.sd === null ? null : s.mean - s.sd, s.mean === null || s.sd === null ? null : s.mean + s.sd].filter((x) => x !== null);
  if (pts.length === 0) return null;
  let lo = Math.min(...pts), hi = Math.max(...pts);
  const pad = Math.max((hi - lo) * 0.15, m.steps[0]);
  lo -= pad; hi += pad;
  const step = m.steps.find((st) => (hi - lo) / st <= 6) ?? m.steps[m.steps.length - 1];
  const min = Math.floor(lo / step) * step, max = Math.ceil(hi / step) * step;
  return { min, max, step };
}

function scale(m, s) {
  const wrap = el("div", "scale");
  const ruler = el("div", "ruler");
  ruler.append(el("div", "track"));
  const inner = el("div", "inner");
  ruler.append(inner);
  const ticks = el("div", "ticks");
  wrap.append(ruler, ticks);
  const ax = axis(m, s);
  if (!ax) return wrap;
  const at = (v) => ((v - ax.min) / (ax.max - ax.min)) * 100 + "%";
  if (s.mean !== null && s.sd !== null) {
    const band = el("div", "band");
    band.style.left = at(s.mean - s.sd);
    band.style.width = ((2 * s.sd) / (ax.max - ax.min)) * 100 + "%";
    inner.append(band);
  }
  if (s.v !== null) { const d = el("div", "dot"); d.style.left = at(s.v); inner.append(d); }
  const n = Math.round((ax.max - ax.min) / ax.step);
  for (let i = 0; i <= n; i++) {
    const v = ax.min + i * ax.step;
    const line = el("span", "line"); line.style.left = at(v);
    const label = el("span", "label", (Number.isInteger(v) ? String(v) : v.toFixed(1)) + (i === 0 ? " " + m.unit : ""));
    label.style.left = at(v);
    ticks.append(line, label);
  }
  return wrap;
}

function metricRow(m, row) {
  const s = stats(m, row), vd = verdict(m, s);
  const wrap = el("article", "metric");
  const head = el("div", "head");
  const value = el("span", "value", s.v === null ? "—" : fmt(m, s.v));
  if (s.v !== null) value.append(el("small", "", m.unit));
  head.append(el("span", "name", m.label), value);
  if (m.key === "sleep_secs" && row?.sleep_start && row?.sleep_end) head.append(el("span", "span", clock(row.sleep_start) + " – " + clock(row.sleep_end)));
  head.append(el("span", "verdict " + vd.cls, vd.text));
  const spark = el("div", "spark");
  const week = el("div", "week");
  week.append(el("span", "verdict " + vd.cls, vd.text), el("span", "", s.week === null ? "" : "7日 " + fmt(m, s.week) + " " + m.unit));
  wrap.append(head, spark, scale(m, s), week);
  return { wrap, spark };
}

function drawChart(chart, m, allRows) {
  const wide = WIDE.matches;
  const rows = allRows.slice(wide ? -90 : -30);
  const series = rows.map((r) => stats(m, r));
  const last = rows.length - 1;
  const quiet = css("--quiet"), rule = css("--rule");
  chart.setOption({
    animation: false,
    textStyle: { fontFamily: css("--font") },
    grid: wide ? { left: 40, right: 8, top: 8, bottom: 22 } : { left: 0, right: 6, top: 6, bottom: 6 },
    tooltip: wide ? {
      trigger: "axis",
      backgroundColor: css("--paper"), borderColor: rule, textStyle: { color: css("--ink"), fontSize: 12 },
      formatter: (items) => {
        const r = rows[items[0].dataIndex], s = series[items[0].dataIndex];
        return r.date + "<br>" + m.label + " " + (s.v === null ? "—" : fmt(m, s.v) + " " + m.unit) + "<br>7日 " + (s.week === null ? "—" : fmt(m, s.week) + " " + m.unit);
      },
    } : { show: false },
    xAxis: {
      type: "category", data: rows.map((r) => r.date), boundaryGap: false, show: wide,
      axisLabel: { color: quiet, fontSize: 11, interval: Math.max(0, Math.ceil(rows.length / 5) - 1), formatter: (d) => Number(d.slice(5, 7)) + "/" + Number(d.slice(8)) },
      axisLine: { lineStyle: { color: rule } }, axisTick: { show: false },
    },
    yAxis: {
      type: "value", scale: true, show: wide, splitNumber: 3,
      axisLabel: { color: quiet, fontSize: 11, formatter: (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1)) },
      splitLine: { lineStyle: { color: rule } },
    },
    series: [
      { type: "line", data: series.map((s) => (s.mean === null || s.sd === null ? null : s.mean - s.sd)), stack: "band", symbol: "none", lineStyle: { opacity: 0 }, silent: true },
      { type: "line", data: series.map((s) => (s.mean === null || s.sd === null ? null : 2 * s.sd)), stack: "band", symbol: "none", lineStyle: { opacity: 0 }, areaStyle: { color: css("--band"), opacity: 1 }, silent: true },
      { type: "line", data: series.map((s) => s.week), symbol: "none", lineStyle: { color: css("--avg"), width: 1.5 }, silent: !wide },
      {
        type: "line", data: series.map((s) => s.v), symbol: "circle", showAllSymbol: true,
        symbolSize: (_v, p) => (p.dataIndex === last ? 7 : 0),
        lineStyle: { color: css("--today"), width: 1.5 }, itemStyle: { color: css("--today") }, silent: !wide,
      },
    ],
  }, true);
  chart.resize();
}

function dayTitle(date) {
  const d = new Date(date + "T00:00:00Z");
  return (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日（" + "日月火水木金土"[d.getUTCDay()] + "）の朝";
}

(async () => {
  const meta = document.getElementById("meta");
  try {
    const res = await fetch("/api/morning?days=90", { cache: "no-store" });
    if (!res.ok) throw new Error("データを読めなかった（" + res.status + "）。再読み込みする");
    const data = await res.json();
    // 今朝の分が届く前（0 時から見回りでそろうまで）は、最後に届いた朝を、その日付で出す
    const todays = data.rows.find((r) => r.date === data.today);
    const shown = todays ?? data.rows[data.rows.length - 1];
    document.getElementById("title").textContent = dayTitle(shown?.date ?? data.today);
    const updated = data.copied_at
      ? "更新 " + new Date(data.copied_at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
      : "";
    meta.textContent = (todays ? "" : "今朝の分はまだ　") + updated;
    const sheet = document.getElementById("sheet");
    const sparks = METRICS.map((m) => {
      const { wrap, spark } = metricRow(m, shown);
      sheet.append(wrap);
      return { m, spark };
    });
    if (typeof echarts === "undefined") throw new Error("グラフの部品を読めなかった。再読み込みする");
    const charts = sparks.map(({ m, spark }) => ({ m, chart: echarts.init(spark) }));
    const draw = () => charts.forEach(({ m, chart }) => drawChart(chart, m, data.rows));
    draw();
    WIDE.addEventListener("change", draw);
    addEventListener("resize", () => charts.forEach(({ chart }) => chart.resize()));
  } catch (e) {
    meta.textContent = e.message;
    document.getElementById("aside").classList.add("error");
  }
})();
</script>
</body>
</html>
`;
