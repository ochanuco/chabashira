// Garmin の文字盤に渡す朝の体調。文字盤のバックグラウンド処理は受け取れる量が小さいので、整数だけの短い JSON にする

export const WATCH_DAYS = 7;

type MorningRow = Record<string, unknown> & { date: string };

export type Trend = { values: (number | null)[]; low: number | null; high: number | null };

export type WatchBody = {
	date: string;
	hrv: Trend;
	rhr: Trend;
	// values・starts・ends は日ごとの睡眠の分と入眠・起床の時刻、minutes と start / end は今日の分
	sleep: {
		values: (number | null)[];
		starts: (number | null)[];
		ends: (number | null)[];
		minutes: number | null;
		start: number | null;
		end: number | null;
	};
};

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function num(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function round(value: unknown): number | null {
	const n = num(value);
	return n === null ? null : Math.round(n);
}

// 時計は日付を持たずに円の上へ描くので、JST の 0 時からの分で渡す
function jstMinuteOfDay(value: unknown): number | null {
	if (typeof value !== "string") return null;
	const time = Date.parse(value);
	if (!Number.isFinite(time)) return null;
	return Math.floor(((time + JST_OFFSET_MS) % 86_400_000) / 60_000);
}

// 基準の帯は 28 日平均 ± 標準偏差。今日の行にまだ無ければ、いちばん新しく揃っている行のものを使う
function trend(rows: MorningRow[], dates: string[], key: string): Trend {
	const byDate = new Map(rows.map((r) => [r.date, r]));
	const values = dates.map((d) => round(byDate.get(d)?.[key]));
	const base = [...rows].reverse().find((r) => num(r[`${key}_avg28`]) !== null && num(r[`${key}_sd28`]) !== null);
	if (!base) return { values, low: null, high: null };
	const avg = num(base[`${key}_avg28`]) as number;
	const sd = num(base[`${key}_sd28`]) as number;
	return { values, low: Math.round(avg - sd), high: Math.round(avg + sd) };
}

function pastDates(today: string): string[] {
	const base = Date.parse(`${today}T00:00:00Z`);
	return Array.from({ length: WATCH_DAYS }, (_, i) =>
		new Date(base - (WATCH_DAYS - 1 - i) * 86_400_000).toISOString().slice(0, 10),
	);
}

export function watchBody(rows: MorningRow[], today: string): WatchBody {
	const dates = pastDates(today);
	const byDate = new Map(rows.map((r) => [r.date, r]));
	const sleepValues = dates.map((d) => {
		const secs = num(byDate.get(d)?.sleep_secs);
		return secs === null ? null : Math.round(secs / 60);
	});
	const starts = dates.map((d) => jstMinuteOfDay(byDate.get(d)?.sleep_start));
	const ends = dates.map((d) => jstMinuteOfDay(byDate.get(d)?.sleep_end));
	return {
		date: today,
		hrv: trend(rows, dates, "hrv"),
		rhr: trend(rows, dates, "resting_hr"),
		sleep: {
			values: sleepValues,
			starts,
			ends,
			minutes: sleepValues[sleepValues.length - 1] ?? null,
			start: starts[starts.length - 1] ?? null,
			end: ends[ends.length - 1] ?? null,
		},
	};
}
