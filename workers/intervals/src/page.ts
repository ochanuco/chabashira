// /view/morning のページ。データは /api/morning から読む。描画は ECharts
// 指標ごとに 1 段: 数字・目盛りつきの物差し（帯が 28 日の平均 ± 標準偏差、丸が今朝）・流れのグラフ。
// 睡眠の段は数字の代わりに 24 時間の文字盤を置き、グラフを上下 2 段（寝ていた時間帯の棒、睡眠時間の線）にする。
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
  --past: #8f93cf;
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
    --past: #5a5f9e;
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
.aside a { color: var(--quiet); }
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
.verdict.good { color: var(--good); } .verdict.care { color: var(--care); } .verdict.none { color: var(--quiet); }
.spark { height: 56px; }
.spark.sleep { height: 104px; }
.dial { width: 128px; height: 128px; overflow: visible; justify-self: center; }
.dial-big { font-size: 26px; font-weight: 300; fill: var(--ink); font-variant-numeric: tabular-nums; }
.dial-unit { font-size: 11px; fill: var(--quiet); }
.dial-sub { font-size: 11px; fill: var(--quiet); font-variant-numeric: tabular-nums; }
.dial-tick { font-size: 9px; fill: var(--quiet); }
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
  .spark.sleep { height: 250px; }
  .head.top { grid-template-columns: 1fr; }
  .dial { grid-row: 2; grid-column: 1; width: 150px; height: 150px; }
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
      <a href="/view/environment">家の環境</a>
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
  { key: "sleep_secs", label: "睡眠", unit: "h", good: "high", scale: (v) => v / 3600, digits: 1, steps: [0.5, 1, 2], words: ["短め", "長め"] },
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
  head.append(el("span", "verdict " + vd.cls, vd.text));
  const spark = el("div", "spark");
  const week = el("div", "week");
  week.append(el("span", "verdict " + vd.cls, vd.text), el("span", "", s.week === null ? "" : "7日 " + fmt(m, s.week) + " " + m.unit));
  wrap.append(head, spark, scale(m, s), week);
  return { wrap, spark, draw: (chart, rows) => drawChart(chart, m, rows) };
}

// 入眠・起床の時刻は、起きた日の前日 18 時からの時間で持つ（日付をまたいでも連続する）
const BASE = 18;
const hm = (h) => { const t = Math.floor(((h + BASE) % 24) * 60 + 1e-6) % 1440; return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0"); };
function addNight(rows) {
  const hours = (r, k) => {
    if (!r[k]) return null;
    const [y, mo, d] = r.date.split("-").map(Number);
    return (Date.parse(r[k]) - Date.UTC(y, mo - 1, d - 1, BASE - 9)) / 3600000;
  };
  const out = rows.map((r) => ({ ...r, on: hours(r, "sleep_start"), off: hours(r, "sleep_end") }));
  const meanSd = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return [m, Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length)]; };
  const vals = (k, from, to) => out.slice(Math.max(0, from), to).map((r) => r[k]).filter((x) => typeof x === "number");
  out.forEach((r, i) => {
    for (const k of ["on", "off"]) {
      // 帯は前日までの 28 日で、14 晩たまるまで出さない。7 日平均は当日を含めて 5 晩から
      const p = vals(k, i - 28, i), w = vals(k, i - 6, i + 1);
      [r[k + "_avg28"], r[k + "_sd28"]] = p.length >= 14 ? meanSd(p) : [null, null];
      r[k + "_avg7"] = w.length >= 5 ? meanSd(w)[0] : null;
    }
  });
  return out;
}

// 24 時間の文字盤。真上が 0 時で時計回り。太い弧が昨晩、外の薄い弧がいつもの入眠・起床
function dial(row, sleepH) {
  const NS = "http://www.w3.org/2000/svg", C = 70, R = 52;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 140 140"); svg.setAttribute("class", "dial"); svg.setAttribute("role", "img");
  const add = (parent, tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text !== undefined) n.textContent = text; parent.append(n); return n; };
  const pt = (h, r) => { const a = (h / 24) * 2 * Math.PI; return [C + r * Math.sin(a), C - r * Math.cos(a)]; };
  const arc = (h1, h2, r) => {
    const span = (h2 - h1 + 24) % 24, [x1, y1] = pt(h1, r), [x2, y2] = pt(h1 + span, r);
    return "M" + x1 + " " + y1 + " A" + r + " " + r + " 0 " + (span > 12 ? 1 : 0) + " 1 " + x2 + " " + y2;
  };
  const clockH = (v) => (v + BASE) % 24;
  add(svg, "circle", { cx: C, cy: C, r: R, fill: "none", stroke: "var(--rule)", "stroke-width": 10 });
  const has = typeof row?.on === "number" && typeof row?.off === "number";
  if (has && row.on_sd28 !== null) {
    for (const k of ["on", "off"]) add(svg, "path", { d: arc(clockH(row[k + "_avg28"] - row[k + "_sd28"]), clockH(row[k + "_avg28"] + row[k + "_sd28"]), R + 9), fill: "none", stroke: "var(--band)", "stroke-width": 6, "stroke-linecap": "round" });
  }
  if (has) add(svg, "path", { d: arc(clockH(row.on), clockH(row.off), R), fill: "none", stroke: "var(--today)", "stroke-width": 10, "stroke-linecap": "round" });
  const big = add(svg, "text", { x: C, y: C + 4, "text-anchor": "middle", class: "dial-big" }, sleepH);
  if (sleepH !== "—") add(big, "tspan", { class: "dial-unit", dx: 2 }, "h");
  add(svg, "text", { x: C, y: C + 22, "text-anchor": "middle", class: "dial-sub" }, has ? hm(row.on) + "–" + hm(row.off) : "時刻なし");
  for (const h of [0, 6, 12, 18]) { const [tx, ty] = pt(h, R + 13); add(svg, "text", { x: tx, y: ty + 3, "text-anchor": "middle", class: "dial-tick" }, String(h)); }
  svg.setAttribute("aria-label", "睡眠 " + sleepH + " 時間" + (has ? "、" + hm(row.on) + " から " + hm(row.off) : ""));
  return svg;
}

function sleepRow(m, row) {
  const s = stats(m, row), dur = verdict(m, s);
  const wrap = el("article", "metric"), head = el("div", "head top");
  // 入眠が帯の外のときだけ言う
  let late = null;
  if (typeof row?.on === "number" && row.on_sd28 !== null) {
    const d = row.on - row.on_avg28;
    if (Math.abs(d) > row.on_sd28) late = d > 0 ? { cls: "care", text: "寝るのが遅め" } : { cls: "good", text: "寝るのが早め" };
  }
  const verdicts = () => [el("span", "verdict " + dur.cls, dur.text), ...(late ? [el("span", "verdict " + late.cls, late.text)] : [])];
  head.append(el("span", "name", m.label), dial(row, s.v === null ? "—" : fmt(m, s.v)), ...verdicts());
  const spark = el("div", "spark sleep"), week = el("div", "week");
  week.append(...verdicts(), el("span", "", s.week === null ? "" : "7日 " + fmt(m, s.week) + " " + m.unit));
  if (typeof row?.on_avg7 === "number" && typeof row?.off_avg7 === "number") week.append(el("span", "", "入眠 " + hm(row.on_avg7) + "　起床 " + hm(row.off_avg7)));
  wrap.append(head, spark, scale(m, s), week);
  return { wrap, spark, draw: (chart, rows) => drawSleep(chart, m, rows) };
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

// 上は寝ていた時間帯（直近 30 晩の棒と、入眠・起床の 7 日平均の線）、下は睡眠時間の線。日付の軸は共有する
function drawSleep(chart, m, allRows) {
  const wide = WIDE.matches;
  const rows = allRows.slice(wide ? -90 : -30);
  const series = rows.map((r) => stats(m, r));
  const last = rows.length - 1;
  const quiet = css("--quiet"), rule = css("--rule");
  const ons = rows.map((r) => r.on).filter((x) => typeof x === "number"), offs = rows.map((r) => r.off).filter((x) => typeof x === "number");
  const lo = Math.floor(Math.min(...ons, 6) / 2) * 2, hi = Math.ceil(Math.max(...offs, 15) / 2) * 2;
  // 下段の軸は目盛りを 3 本（下端・真ん中・上端）にし、時間の切りのよい値で切る
  const durVals = series.flatMap((s) => [s.v, s.week, s.mean === null || s.sd === null ? null : s.mean - s.sd, s.mean === null || s.sd === null ? null : s.mean + s.sd]).filter((v) => v !== null);
  const dMin = Math.floor(Math.min(...durVals, 6)), dStep = Math.max(1, Math.ceil((Math.max(...durVals, 8) - dMin) / 2));
  const durAxis = { min: dMin, max: dMin + 2 * dStep, interval: dStep };
  const recent = (r, i) => i > last - 30 && typeof r.on === "number" && typeof r.off === "number";
  const x = {
    type: "category", data: rows.map((r) => r.date), boundaryGap: false, show: wide,
    axisLabel: { color: quiet, fontSize: 11, interval: Math.max(0, Math.ceil(rows.length / 5) - 1), formatter: (d) => Number(d.slice(5, 7)) + "/" + Number(d.slice(8)) },
    axisLine: { lineStyle: { color: rule } }, axisTick: { show: false },
  };
  const hidden = { type: "line", symbol: "none", lineStyle: { opacity: 0 }, silent: true };
  const bandArea = { areaStyle: { color: css("--band"), opacity: 1 } };
  const lower = { xAxisIndex: 1, yAxisIndex: 1 };
  chart.setOption({
    animation: false,
    textStyle: { fontFamily: css("--font") },
    grid: wide
      ? [{ left: 40, right: 8, top: 8, height: "56%" }, { left: 40, right: 8, top: "68%", bottom: 22 }]
      : [{ left: 0, right: 6, top: 4, height: "58%" }, { left: 0, right: 6, top: "70%", bottom: 4 }],
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    tooltip: wide ? {
      trigger: "axis",
      backgroundColor: css("--paper"), borderColor: rule, textStyle: { color: css("--ink"), fontSize: 12 },
      formatter: (items) => {
        const r = rows[items[0].dataIndex], s = series[items[0].dataIndex];
        return r.date + "<br>" + (typeof r.on === "number" && typeof r.off === "number" ? hm(r.on) + " – " + hm(r.off) + "<br>" : "") + "睡眠 " + (s.v === null ? "—" : fmt(m, s.v) + " " + m.unit);
      },
    } : { show: false },
    xAxis: [{ ...x, axisLabel: { ...x.axisLabel, show: false } }, { ...x, gridIndex: 1 }],
    yAxis: [
      { type: "value", inverse: true, min: lo, max: hi, interval: wide ? 2 : 4, show: wide, axisLabel: { color: quiet, fontSize: 11, formatter: (v) => ((v + BASE) % 24) + "時" }, splitLine: { lineStyle: { color: rule } } },
      { type: "value", gridIndex: 1, show: wide, ...durAxis, axisLabel: { color: quiet, fontSize: 11, formatter: (v) => v + "h" }, splitLine: { lineStyle: { color: rule } } },
    ],
    series: [
      ...["on", "off"].flatMap((k) => [
        { ...hidden, stack: k, data: rows.map((r) => (r[k + "_sd28"] === null || r[k + "_sd28"] === undefined ? null : r[k + "_avg28"] - r[k + "_sd28"])) },
        { ...hidden, ...bandArea, stack: k, data: rows.map((r) => (r[k + "_sd28"] === null || r[k + "_sd28"] === undefined ? null : 2 * r[k + "_sd28"])) },
      ]),
      { type: "bar", stack: "night", barWidth: "62%", silent: true, z: 2, itemStyle: { color: "transparent" }, data: rows.map((r, i) => (recent(r, i) ? r.on : null)) },
      { type: "bar", stack: "night", barWidth: "62%", silent: true, z: 3, data: rows.map((r, i) => ({ value: recent(r, i) ? r.off - r.on : null, itemStyle: { color: css(i === last ? "--today" : "--past"), borderRadius: 2 } })) },
      ...["on", "off"].map((k) => ({ type: "line", symbol: "none", silent: true, z: 4, lineStyle: { color: css("--avg"), width: 1.5 }, data: rows.map((r) => r[k + "_avg7"] ?? null) })),
      { ...hidden, ...lower, stack: "dur", data: series.map((s) => (s.mean === null || s.sd === null ? null : s.mean - s.sd)) },
      { ...hidden, ...lower, ...bandArea, stack: "dur", data: series.map((s) => (s.mean === null || s.sd === null ? null : 2 * s.sd)) },
      { ...lower, type: "line", data: series.map((s) => s.week), symbol: "none", lineStyle: { color: css("--avg"), width: 1.5 }, silent: true },
      {
        ...lower, type: "line", data: series.map((s) => s.v), symbol: "circle", showAllSymbol: true,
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
    data.rows = addNight(data.rows);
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
      const row = m.key === "sleep_secs" ? sleepRow(m, shown) : metricRow(m, shown);
      sheet.append(row.wrap);
      return row;
    });
    if (typeof echarts === "undefined") throw new Error("グラフの部品を読めなかった。再読み込みする");
    const charts = sparks.map((r) => ({ draw: r.draw, chart: echarts.init(r.spark) }));
    const draw = () => charts.forEach(({ draw, chart }) => draw(chart, data.rows));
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
