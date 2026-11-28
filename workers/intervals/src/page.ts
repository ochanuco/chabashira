// /view/morning のページ。データは /api/morning から読む。描画は ECharts
// 主役は「今朝の値が、いつもの幅（28 日の平均 ± 標準偏差）のどこにいるか」の物差し。90 日の流れはその下に控えめに置く
export const MORNING_PAGE = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>朝の体調</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@300;400;500;700&display=swap">
<style>
/* 1 枚の面を罫線で区切る。各行は 名前と数字 → 物差し → 一言。下に 90 日の流れ */
:root {
  --mist: #eaf0f3;
  --paper: #f7fafb;
  --ink: #1d2830;
  --quiet: #5f707b;
  --rule: #d5dfe4;
  --band: #cfdfe7;
  --today: #3a3f9e;
  --avg: #8c9ca6;
  --good: #23796a;
  --care: #a8661a;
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
  font-size: 15px; line-height: 1.6; -webkit-font-smoothing: antialiased;
  padding-top: max(20px, env(safe-area-inset-top));
  padding-bottom: max(32px, env(safe-area-inset-bottom));
  padding-left: max(16px, env(safe-area-inset-left));
  padding-right: max(16px, env(safe-area-inset-right));
}
main { max-width: 720px; margin: 0 auto; display: grid; gap: 28px; }
header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 2px 16px; }
h1 { font-size: 1.35rem; font-weight: 500; margin: 0; letter-spacing: 0.02em; }
.meta { color: var(--quiet); font-size: 13px; }
.meta.error { color: var(--care); }

.today { background: var(--paper); border-radius: 14px; padding: 4px 20px; }
.metric { display: grid; gap: 10px; padding: 18px 0 20px; border-top: 1px solid var(--rule); }
.metric:first-child { border-top: 0; }
.head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.name { font-size: 14px; color: var(--quiet); }
.value { font-size: 2.6rem; font-weight: 300; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
.value small { font-size: 0.95rem; font-weight: 400; color: var(--quiet); margin-left: 4px; letter-spacing: 0; }
.note { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 13px; color: var(--quiet); font-variant-numeric: tabular-nums; }
.verdict { font-weight: 500; }
.verdict.good { color: var(--good); } .verdict.care { color: var(--care); } .verdict.none { color: var(--quiet); }

/* 物差し: 帯がいつもの幅、縦線が 28 日の平均、小さな三角が 7 日平均、丸が今朝 */
.ruler { position: relative; height: 30px; }
.ruler .track { position: absolute; left: 0; right: 0; top: 14px; height: 2px; background: var(--rule); border-radius: 1px; }
.ruler .band { position: absolute; top: 8px; height: 14px; background: var(--band); border-radius: 7px; }
.ruler .mean { position: absolute; top: 5px; width: 2px; height: 20px; margin-left: -1px; background: var(--avg); }
.ruler .week { position: absolute; top: 25px; width: 0; height: 0; margin-left: -5px;
  border-left: 5px solid transparent; border-right: 5px solid transparent; border-bottom: 6px solid var(--avg); }
.ruler .dot { position: absolute; top: 6px; width: 18px; height: 18px; margin-left: -9px; border-radius: 50%;
  background: var(--today); box-shadow: 0 0 0 3px var(--paper); }

.trend h2 { font-size: 0.95rem; font-weight: 500; margin: 0 0 4px; }
.trend p { margin: 0 0 12px; font-size: 13px; color: var(--quiet); }
.legend { display: inline-flex; align-items: center; gap: 6px; margin-right: 14px; }
.legend i { display: inline-block; width: 14px; height: 3px; border-radius: 2px; }
.charts { display: grid; gap: 4px; }
.chart-title { font-size: 13px; color: var(--quiet); margin: 10px 0 0; }
.chart-box { height: 150px; }
</style>
</head>
<body>
<main>
  <header>
    <h1 id="title">今朝の体調</h1>
    <span class="meta" id="meta">読み込み中</span>
  </header>
  <section class="today" id="today" aria-label="今朝の値"></section>
  <section class="trend">
    <h2>90 日の流れ</h2>
    <p>
      <span class="legend"><i style="background:var(--today)"></i>その日の値</span>
      <span class="legend"><i style="background:var(--avg)"></i>7 日平均</span>
      <span class="legend"><i style="background:var(--band);height:8px"></i>いつもの幅</span>
    </p>
    <div class="charts" id="charts"></div>
  </section>
</main>
<script src="https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js" integrity="sha384-Mx5lkUEQPM1pOJCwFtUICyX45KNojXbkWdYhkKUKsbv391mavbfoAmONbzkgYPzR" crossorigin="anonymous"></script>
<script>
const hm = (v) => Math.floor(v / 3600) + ":" + String(Math.round((v % 3600) / 60)).padStart(2, "0");
const METRICS = [
  { key: "hrv", label: "HRV", unit: "ms", good: "high", fmt: (v) => v.toFixed(0) },
  { key: "resting_hr", label: "安静時心拍", unit: "bpm", good: "low", fmt: (v) => v.toFixed(0) },
  { key: "sleep_secs", label: "睡眠時間", unit: "", good: "high", fmt: hm, axisStep: 7200 },
];
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const num = (v) => (typeof v === "number" ? v : null);

function stats(m, row) {
  return {
    v: num(row?.[m.key]),
    mean: num(row?.[m.key + "_avg28"]),
    sd: num(row?.[m.key + "_sd28"]),
    week: num(row?.[m.key + "_avg7"]),
  };
}

function verdict(m, s) {
  if (s.v === null) return { cls: "none", text: "まだ届いていない" };
  if (s.mean === null || s.sd === null) return { cls: "none", text: "比べる記録が足りない" };
  const low = s.v < s.mean - s.sd, high = s.v > s.mean + s.sd;
  if (!low && !high) return { cls: "good", text: "いつもの幅" };
  const better = (high && m.good === "high") || (low && m.good === "low");
  return { cls: better ? "good" : "care", text: high ? "いつもより高い" : "いつもより低い" };
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function ruler(s) {
  const r = el("div", "ruler");
  r.append(el("div", "track"));
  if (s.mean === null || s.sd === null) return r;
  const lo = s.mean - s.sd, hi = s.mean + s.sd;
  const pts = [lo, hi, s.v, s.week].filter((x) => x !== null);
  const pad = (hi - lo) * 0.6;
  const min = Math.min(...pts) - pad, max = Math.max(...pts) + pad;
  const at = (x) => ((x - min) / (max - min)) * 100 + "%";
  const band = el("div", "band");
  band.style.left = at(lo);
  band.style.width = ((hi - lo) / (max - min)) * 100 + "%";
  const mean = el("div", "mean"); mean.style.left = at(s.mean);
  r.append(band, mean);
  if (s.week !== null) { const w = el("div", "week"); w.style.left = at(s.week); r.append(w); }
  if (s.v !== null) { const d = el("div", "dot"); d.style.left = at(s.v); r.append(d); }
  return r;
}

function metricRow(m, row) {
  const s = stats(m, row), vd = verdict(m, s);
  const wrap = el("div", "metric");
  const head = el("div", "head");
  const value = el("span", "value", s.v === null ? "—" : m.fmt(s.v));
  if (m.unit && s.v !== null) value.append(el("small", "", m.unit));
  head.append(el("span", "name", m.label), value);
  const note = el("div", "note");
  note.append(el("span", "verdict " + vd.cls, vd.text));
  if (s.mean !== null && s.sd !== null) note.append(el("span", "", "いつもの幅 " + m.fmt(s.mean - s.sd) + "〜" + m.fmt(s.mean + s.sd)));
  if (s.week !== null) note.append(el("span", "", "7 日平均 " + m.fmt(s.week)));
  wrap.append(head, ruler(s), note);
  return wrap;
}

function chart(m, rows) {
  const box = el("div", "chart-box");
  document.getElementById("charts").append(el("h3", "chart-title", m.label), box);
  const lower = rows.map((r) => { const s = stats(m, r); return s.mean !== null && s.sd !== null ? s.mean - s.sd : null; });
  const width = rows.map((r) => { const s = stats(m, r); return s.sd !== null && s.mean !== null ? 2 * s.sd : null; });
  const quiet = css("--quiet"), rule = css("--rule");
  const c = echarts.init(box);
  const last = rows.length - 1;
  c.setOption({
    animation: false,
    textStyle: { fontFamily: css("--font") },
    grid: { left: 40, right: 8, top: 8, bottom: 22 },
    tooltip: {
      trigger: "axis",
      backgroundColor: css("--paper"), borderColor: rule, textStyle: { color: css("--ink"), fontSize: 12 },
      formatter: (items) => {
        const r = rows[items[0].dataIndex], s = stats(m, r);
        return r.date + "<br>" + m.label + " " + (s.v === null ? "—" : m.fmt(s.v)) + "<br>7 日平均 " + (s.week === null ? "—" : m.fmt(s.week));
      },
    },
    xAxis: {
      type: "category", data: rows.map((r) => r.date), boundaryGap: false,
      axisLabel: { color: quiet, fontSize: 11, interval: Math.max(0, Math.ceil(rows.length / 5) - 1), formatter: (d) => Number(d.slice(5, 7)) + "/" + Number(d.slice(8)) },
      axisLine: { lineStyle: { color: rule } }, axisTick: { show: false },
    },
    yAxis: {
      type: "value", scale: true, splitNumber: 3,
      interval: m.axisStep, min: m.axisStep ? (v) => Math.floor(v.min / m.axisStep) * m.axisStep : undefined,
      max: m.axisStep ? (v) => Math.ceil(v.max / m.axisStep) * m.axisStep : undefined,
      axisLabel: { color: quiet, fontSize: 11, formatter: (v) => m.fmt(v) },
      splitLine: { lineStyle: { color: rule } },
    },
    series: [
      { type: "line", data: lower, stack: "band", symbol: "none", lineStyle: { opacity: 0 }, silent: true },
      { type: "line", data: width, stack: "band", symbol: "none", lineStyle: { opacity: 0 }, areaStyle: { color: css("--band"), opacity: 1 }, silent: true },
      { type: "line", data: rows.map((r) => stats(m, r).week), symbol: "none", lineStyle: { color: css("--avg"), width: 1.5 } },
      {
        type: "line", data: rows.map((r) => stats(m, r).v), symbol: "circle",
        symbolSize: (_v, p) => (p.dataIndex === last ? 8 : 0), showAllSymbol: true,
        lineStyle: { color: css("--today"), width: 1.5 }, itemStyle: { color: css("--today") },
      },
    ],
  });
  addEventListener("resize", () => c.resize());
}

function dayTitle(date) {
  const d = new Date(date + "T00:00:00Z");
  const w = "日月火水木金土"[d.getUTCDay()];
  return (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日（" + w + "）の朝";
}

(async () => {
  const meta = document.getElementById("meta");
  try {
    const res = await fetch("/api/morning?days=90", { cache: "no-store" });
    if (!res.ok) throw new Error("データを読めなかった（" + res.status + "）。再読み込みする");
    const data = await res.json();
    document.getElementById("title").textContent = dayTitle(data.today);
    meta.textContent = data.copied_at
      ? "更新 " + new Date(data.copied_at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
      : "";
    const todays = data.rows.find((r) => r.date === data.today);
    const today = document.getElementById("today");
    for (const m of METRICS) today.append(metricRow(m, todays));
    if (typeof echarts === "undefined") throw new Error("グラフの部品を読めなかった。再読み込みする");
    for (const m of METRICS) chart(m, data.rows);
  } catch (e) {
    meta.textContent = e.message;
    meta.className = "meta error";
  }
})();
</script>
</body>
</html>
`;
