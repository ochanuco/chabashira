// /view/environment のページ。データは /api/environment から読む。描画は ECharts。色と文字は /view/morning にそろえる。
// 上に置き場所ごとの今の値、下に温度・湿度・CO2 の 48 時間のグラフを 1 枚ずつ置く。
// 置き場所の名前はデータの area をそのまま出す（公開の repo に置き場所を書かない）。
// 置き場所の色は名前の順で決めた枠の順に付け、線の端に名前を出して色だけに頼らない
export const ENVIRONMENT_PAGE = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>家の環境</title>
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
  --care: #9a5a12;
  --s1: #257de0; --s2: #f47230; --s3: #00b894; --s4: #f2a600; --s5: #ee7fac;
  --s6: #008a17; --s7: #6a4ce2; --s8: #ec4647;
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
    --care: #e2a256;
    --s1: #338ced; --s2: #e76624; --s3: #00a888; --s4: #d28e05; --s5: #e24d8b;
    --s6: #0aac23; --s7: #9887ef; --s8: #eb6263;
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
.now { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; }
.card { background: var(--paper); border-radius: 14px; padding: 14px 16px; display: grid; gap: 2px; }
.area { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--quiet); }
.area i { width: 10px; height: 10px; border-radius: 50%; flex: none; }
.temp { font-size: 2.1rem; font-weight: 300; line-height: 1.1; font-variant-numeric: tabular-nums; }
.temp small, .sub small { font-size: 0.8rem; color: var(--quiet); margin-left: 2px; }
.sub { font-size: 15px; font-variant-numeric: tabular-nums; display: flex; gap: 12px; }
.when { font-size: 11px; color: var(--quiet); font-variant-numeric: tabular-nums; }
.when.stale { color: var(--care); }
.sheet { background: var(--paper); border-radius: 14px; padding: 8px 16px; }
.chart { padding: 12px 0; border-top: 1px solid var(--rule); }
.chart:first-child { border-top: 0; }
.chart h2 { font-size: 13px; font-weight: 400; color: var(--quiet); margin: 0; }
.plot { height: 220px; }
@media (min-width: 760px) {
  body { padding-left: max(32px, env(safe-area-inset-left)); padding-right: max(32px, env(safe-area-inset-right)); }
  .sheet { padding: 8px 28px; }
  .plot { height: 260px; }
}
</style>
</head>
<body>
<main>
  <header>
    <h1>家の環境</h1>
    <div class="aside" id="aside">
      <a href="/view/morning">朝の体調</a>
      <span id="meta">読み込み中</span>
    </div>
  </header>
  <section class="now" id="now" aria-label="今の値"></section>
  <section class="sheet" id="sheet" aria-label="48 時間の流れ"></section>
</main>
<script src="https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js" integrity="sha384-Mx5lkUEQPM1pOJCwFtUICyX45KNojXbkWdYhkKUKsbv391mavbfoAmONbzkgYPzR" crossorigin="anonymous"></script>
<script>
const MEASURES = [
  { key: "temperature_c", label: "温度", unit: "℃", digits: 1 },
  { key: "humidity_pct", label: "湿度", unit: "%", digits: 0 },
  { key: "co2_ppm", label: "CO2", unit: "ppm", digits: 0 },
];
// 最後の点がこれより古ければ、届いていないと分かるように色を変える
const STALE_MS = 40 * 60 * 1000;
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const color = (i) => css("--s" + ((i % 8) + 1));
const hm = (t) => new Date(t).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
const fmt = (m, v) => (typeof v === "number" ? v.toFixed(m.digits) : "—");
const latest = (points, key) => [...points].reverse().find((p) => typeof p[key] === "number");

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function card(a, i) {
  const c = el("div", "card");
  const name = el("div", "area");
  const dot = el("i");
  dot.style.background = color(i);
  name.append(dot, a.area);
  c.append(name);
  const [t, h, co2] = MEASURES.map((m) => latest(a.points, m.key));
  const temp = el("div", "temp", fmt(MEASURES[0], t?.temperature_c));
  temp.append(el("small", "", "℃"));
  c.append(temp);
  const sub = el("div", "sub");
  for (const [m, p] of [[MEASURES[1], h], [MEASURES[2], co2]]) {
    if (!p) continue;
    const s = el("span", "", fmt(m, p[m.key]));
    s.append(el("small", "", m.unit));
    sub.append(s);
  }
  c.append(sub);
  const last = a.points.at(-1)?.measured_at;
  const stale = !last || Date.now() - Date.parse(last) > STALE_MS;
  c.append(el("div", "when" + (stale ? " stale" : ""), last ? hm(last) + " 時点" + (stale ? "（届いていない）" : "") : "値なし"));
  return c;
}

// 3 枚の横軸をそろえる。右端は届いた最後の点、左端はその 48 時間前
function span(areas) {
  const end = Math.max(...areas.map(({ a }) => Date.parse(a.points.at(-1)?.measured_at ?? "") || 0));
  return end > 0 ? { min: end - 48 * 3600 * 1000, max: end } : {};
}

function draw(chart, m, areas, range) {
  const quiet = css("--quiet"), rule = css("--rule"), ink = css("--ink");
  const shown = areas.filter(({ a }) => a.points.some((p) => typeof p[m.key] === "number"));
  chart.setOption({
    animation: false,
    textStyle: { fontFamily: css("--font") },
    grid: { left: 44, right: 84, top: 14, bottom: 26 },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: quiet } },
      backgroundColor: css("--paper"), borderColor: rule, textStyle: { color: ink, fontSize: 12 },
      valueFormatter: (v) => fmt(m, v) + " " + m.unit,
    },
    xAxis: {
      type: "time", ...range,
      axisLine: { lineStyle: { color: rule } }, axisTick: { show: false },
      axisLabel: { color: quiet, fontSize: 11, hideOverlap: true, formatter: { day: "{M}/{d}", hour: "{HH}時" } },
      splitLine: { show: false },
    },
    yAxis: { type: "value", scale: true, axisLabel: { color: quiet, fontSize: 11 }, splitLine: { lineStyle: { color: rule } } },
    series: shown.map(({ a, i }) => ({
      type: "line", name: a.area, showSymbol: false, connectNulls: false,
      lineStyle: { width: 2, color: color(i) }, itemStyle: { color: color(i) },
      endLabel: { show: true, color: quiet, fontSize: 11, formatter: (p) => p.seriesName },
      labelLayout: { moveOverlap: "shiftY" },
      data: a.points.map((p) => [p.measured_at, p[m.key] ?? null]),
    })),
  }, true);
  return shown.length > 0;
}

(async () => {
  const meta = document.getElementById("meta");
  try {
    const res = await fetch("/api/environment", { cache: "no-store" });
    if (!res.ok) throw new Error("データを読めなかった（" + res.status + "）。再読み込みする");
    const data = await res.json();
    meta.textContent = data.copied_at
      ? "更新 " + new Date(data.copied_at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
      : "まだ作られていない";
    const areas = data.areas.map((a, i) => ({ a, i }));
    document.getElementById("now").append(...areas.map(({ a, i }) => card(a, i)));
    if (typeof echarts === "undefined") throw new Error("グラフの部品を読めなかった。再読み込みする");
    const sheet = document.getElementById("sheet");
    const charts = MEASURES.map((m) => {
      const box = el("div", "chart");
      box.append(el("h2", "", m.label + "（" + m.unit + "）"));
      const plot = el("div", "plot");
      box.append(plot);
      sheet.append(box);
      return { m, box, chart: echarts.init(plot) };
    });
    const range = span(areas);
    const render = () => charts.forEach(({ m, box, chart }) => { box.hidden = !draw(chart, m, areas, range); chart.resize(); });
    render();
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", render);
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
