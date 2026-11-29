// 朝の体調を Discord に送る。判定の言葉はページ（page.ts）と同じ: 28 日の平均 ± 標準偏差の中なら「ふつう」
type MorningRow = Record<string, unknown>;

type Metric = { key: string; label: string; unit: string; digits: number; scale: (v: number) => number; words: [string, string] };

const METRICS: Metric[] = [
	{ key: "hrv", label: "HRV", unit: "ms", digits: 0, scale: (v) => v, words: ["低め", "高め"] },
	{ key: "resting_hr", label: "安静時心拍", unit: "bpm", digits: 0, scale: (v) => v, words: ["低め", "高め"] },
	{ key: "sleep_secs", label: "睡眠", unit: "h", digits: 1, scale: (v) => v / 3600, words: ["短め", "長め"] },
];

const num = (row: MorningRow | undefined, key: string): number | null => {
	const v = row?.[key];
	return typeof v === "number" ? v : null;
};

function verdict(v: number, mean: number | null, sd: number | null, words: [string, string]): string {
	if (mean === null || sd === null) return "";
	if (v < mean - sd) return words[0];
	if (v > mean + sd) return words[1];
	return "ふつう";
}

// 分未満は切り捨てる（Garmin の表示と合わせる）
function clock(iso: unknown): string | null {
	if (typeof iso !== "string") return null;
	const t = Date.parse(iso);
	if (!Number.isFinite(t)) return null;
	const jst = new Date(t + 9 * 3_600_000);
	return `${jst.getUTCHours()}:${String(jst.getUTCMinutes()).padStart(2, "0")}`;
}

function dayTitle(date: string): string {
	const d = new Date(`${date}T00:00:00Z`);
	return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${"日月火水木金土"[d.getUTCDay()]}）の朝`;
}

export function morningMessage(date: string, row: MorningRow | undefined, pageUrl: string, incomplete: boolean): string {
	const lines = [dayTitle(date) + (incomplete ? "（11 時までにそろわなかった）" : "")];
	for (const m of METRICS) {
		const raw = num(row, m.key);
		if (raw === null) {
			lines.push(`${m.label} 届いていない`);
			continue;
		}
		const sd = num(row, `${m.key}_sd28`);
		const mean = num(row, `${m.key}_avg28`);
		const word = verdict(m.scale(raw), mean === null ? null : m.scale(mean), sd === null ? null : m.scale(sd), m.words);
		let line = `${m.label} ${m.scale(raw).toFixed(m.digits)} ${m.unit}`;
		if (word) line += ` ${word}`;
		if (m.key === "sleep_secs") {
			const start = clock(row?.sleep_start), end = clock(row?.sleep_end);
			if (start && end) line += `（${start}–${end}）`;
		}
		lines.push(line);
	}
	lines.push(pageUrl);
	return lines.join("\n");
}

// flags 4 は埋め込みを出さない（ページは Access の手前でログイン画面になるため）
export async function postDiscord(webhookUrl: string, content: string): Promise<void> {
	const res = await fetch(webhookUrl, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ content, flags: 4, allowed_mentions: { parse: [] } }),
	});
	if (!res.ok) throw new Error(`discord webhook ${res.status}: ${await res.text()}`);
}
