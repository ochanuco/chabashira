// /view/morning のページ。データは /api/morning から読む。描画は ECharts
export const MORNING_PAGE = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>朝の体調</title>
<style>
:root {
  --bg: #f5f7f6; --panel: #ffffff; --fg: #1b2420; --muted: #5d6b65; --rule: #dbe2de;
  --line: #2f6f8f; --avg: #c0702a; --band: rgba(47, 111, 143, 0.14);
  --ok: #2f7d5b; --warn: #b4552d;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #121816; --panel: #1a211e; --fg: #e3eae6; --muted: #98a6a0; --rule: #2e3a35;
    --line: #6fb3d3; --avg: #e39a58; --band: rgba(111, 179, 211, 0.18);
    --ok: #63c295; --warn: #e48a60;
    color-scheme: dark;
  }
}
body {
  margin: 0; background: var(--bg); color: var(--fg);
  font-family: "Hiragino Sans", "Noto Sans JP", system-ui, sans-serif; font-size: 15px; line-height: 1.6;
  padding: max(20px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) 40px max(16px, env(safe-area-inset-left));
}
main { max-width: 860px; margin: 0 auto; display: grid; gap: 20px; }
header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 16px; }
h1 { font-size: 1.3rem; margin: 0; }
.meta { color: var(--muted); font-size: 13px; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.card { background: var(--panel); border: 1px solid var(--rule); border-radius: 10px; padding: 14px 16px; display: grid; gap: 4px; }
.label { color: var(--muted); font-size: 13px; }
.value { font-size: 1.9rem; font-weight: 600; font-variant-numeric: tabular-nums; }
.value small { font-size: 0.9rem; font-weight: 400; color: var(--muted); margin-left: 4px; }
.chip { justify-self: start; font-size: 12px; padding: 1px 10px; border-radius: 99px; border: 1px solid currentColor; }
.chip.ok { color: var(--ok); } .chip.warn { color: var(--warn); } .chip.none { color: var(--muted); }
.sub { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
.chart { background: var(--panel); border: 1px solid var(--rule); border-radius: 10px; padding: 8px; }
.chart h2 { font-size: 0.95rem; margin: 6px 8px 0; }
.chart div { height: 220px; }
.error { color: var(--warn); }
</style>
</head>
<body>
<main>
  <header>
    <h1>朝の体調</h1>
    <span class="meta" id="meta">読み込み中</span>
  </header>
  <section class="cards" id="cards"></section>
  <section id="charts" style="display:grid;gap:12px"></section>
</main>
<script src="https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js" integrity="sha384-Mx5lkUEQPM1pOJCwFtUICyX45KNojXbkWdYhkKUKsbv391mavbfoAmONbzkgYPzR" crossorigin="anonymous"></script>
<script>
const METRICS = [
  { key: "hrv", label: "HRV", unit: "ms", good: "high", fmt: (v) => v.toFixed(0) },
  { key: "resting_hr", label: "安静時心拍", unit: "bpm", good: "low", fmt: (v) => v.toFixed(0) },
  { key: "sleep_secs", label: "睡眠時間", unit: "", good: "high",
    fmt: (v) => Math.floor(v / 3600) + ":" + String(Math.round((v % 3600) / 60)).padStart(2, "0") },
];
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function status(m, row) {
  const v = row?.[m.key], avg = row?.[m.key + "_avg28"], sd = row?.[m.key + "_sd28"];
  if (typeof v !== "number") return { cls: "none", text: "まだ届いていない" };
  if (typeof avg !== "number" || typeof sd !== "number") return { cls: "none", text: "比べる記録が足りない" };
  if (v < avg - sd) return { cls: m.good === "high" ? "warn" : "ok", text: "いつもより低い" };
  if (v > avg + sd) return { cls: m.good === "high" ? "ok" : "warn", text: "いつもより高い" };
  return { cls: "ok", text: "いつもの幅" };
}

function card(m, row) {
  const v = row?.[m.key], avg = row?.[m.key + "_avg28"], sd = row?.[m.key + "_sd28"], avg7 = row?.[m.key + "_avg7"];
  const s = status(m, row);
  const el = document.createElement("div");
  el.className = "card";
  const range = typeof avg === "number" && typeof sd === "number" ? m.fmt(avg - sd) + "〜" + m.fmt(avg + sd) : "—";
  el.innerHTML =
    '<span class="label"></span><span class="value"></span><span class="chip ' + s.cls + '"></span><span class="sub"></span>';
  el.children[0].textContent = m.label;
  el.children[1].textContent = typeof v === "number" ? m.fmt(v) : "—";
  if (m.unit && typeof v === "number") {
    const u = document.createElement("small"); u.textContent = m.unit; el.children[1].append(u);
  }
  el.children[2].textContent = s.text;
  el.children[3].textContent = "いつもの幅 " + range + " ／ 7 日平均 " + (typeof avg7 === "number" ? m.fmt(avg7) : "—");
  return el;
}

function chart(m, rows) {
  const wrap = document.createElement("div");
  wrap.className = "chart";
  const h = document.createElement("h2"); h.textContent = m.label + "（90 日）";
  const box = document.createElement("div");
  wrap.append(h, box);
  document.getElementById("charts").append(wrap);
  const dates = rows.map((r) => r.date);
  const lower = rows.map((r) => (typeof r[m.key + "_avg28"] === "number" && typeof r[m.key + "_sd28"] === "number") ? r[m.key + "_avg28"] - r[m.key + "_sd28"] : null);
  const width = rows.map((r, i) => (lower[i] === null ? null : 2 * r[m.key + "_sd28"]));
  const c = echarts.init(box);
  const fg = css("--muted"), rule = css("--rule");
  c.setOption({
    animation: false,
    grid: { left: 44, right: 12, top: 16, bottom: 28 },
    tooltip: { trigger: "axis", valueFormatter: (v) => (typeof v === "number" ? m.fmt(v) : "—") },
    xAxis: { type: "category", data: dates, axisLabel: { color: fg, formatter: (d) => d.slice(5) }, axisLine: { lineStyle: { color: rule } } },
    yAxis: { type: "value", scale: true, axisLabel: { color: fg, formatter: (v) => m.fmt(v) }, splitLine: { lineStyle: { color: rule } } },
    series: [
      { name: "幅の下", type: "line", data: lower, stack: "band", symbol: "none", lineStyle: { opacity: 0 }, tooltip: { show: false } },
      { name: "いつもの幅", type: "line", data: width, stack: "band", symbol: "none", lineStyle: { opacity: 0 }, areaStyle: { color: css("--band") }, tooltip: { show: false } },
      { name: "7 日平均", type: "line", data: rows.map((r) => r[m.key + "_avg7"] ?? null), symbol: "none", lineStyle: { color: css("--avg"), width: 1.5 } },
      { name: m.label, type: "line", data: rows.map((r) => r[m.key] ?? null), symbolSize: 4, lineStyle: { color: css("--line"), width: 2 }, itemStyle: { color: css("--line") } },
    ],
  });
  addEventListener("resize", () => c.resize());
}

(async () => {
  const meta = document.getElementById("meta");
  try {
    const res = await fetch("/api/morning?days=90", { cache: "no-store" });
    if (!res.ok) throw new Error("データを読めなかった（" + res.status + "）");
    const data = await res.json();
    const todays = data.rows.find((r) => r.date === data.today);
    meta.textContent = data.today + (data.copied_at ? " ／ 更新 " + new Date(data.copied_at).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }) : "");
    const cards = document.getElementById("cards");
    for (const m of METRICS) cards.append(card(m, todays));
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
