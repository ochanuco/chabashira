// できごとの行に、そのまま話に使える 1 文を付ける。数字の丸め方は朝の通知（notify.ts）とそろえる
export type EventRow = {
	date: string;
	kind: string;
	value: number | null;
	usual: number | null;
	streak: number;
	minutes?: number | null;
	load?: number | null;
	indoor?: boolean | null;
};

// 入眠は 18 時からの時間で持っている。分未満は切り捨てる
function clock(hoursFrom18: number): string {
	const minutes = Math.floor(hoursFrom18 * 60) + 18 * 60;
	const m = ((minutes % 1440) + 1440) % 1440;
	return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

const hours = (secs: number) => (secs / 3600).toFixed(1);
const round = (v: number) => String(Math.round(v));

function sentence(e: EventRow): string | null {
	const v = e.value;
	if (v === null) return null;
	const usual = e.usual;
	switch (e.kind) {
		case "late_sleep":
			return `${clock(v)} に寝た。ふだんは ${usual === null ? "?" : clock(usual)} ごろ`;
		case "short_sleep":
			return `睡眠 ${hours(v)} 時間で短め。ふだんは ${usual === null ? "?" : hours(usual)} 時間`;
		case "hrv_low":
			return `HRV ${round(v)} ms で低め。ふだんは ${usual === null ? "?" : round(usual)} ms`;
		case "resting_hr_high":
			return `安静時心拍 ${round(v)} bpm で高め。ふだんは ${usual === null ? "?" : round(usual)} bpm`;
		case "few_steps":
			return `${round(v)} 歩しか歩いていない`;
		case "many_steps":
			return `${round(v)} 歩歩いた`;
		case "ride": {
			const where = e.indoor ? "室内で" : "外で";
			const parts = [e.minutes == null ? null : `${e.minutes} 分`, `${v.toFixed(1)} km`].filter(Boolean).join("・");
			return `${where} ${parts} 乗った${e.load == null ? "" : `（TSS ${e.load}）`}`;
		}
	}
	return null;
}

export function describe(e: EventRow): string | null {
	const base = sentence(e);
	if (base === null) return null;
	return e.streak >= 2 ? `${base}（${e.streak} 日続けて）` : base;
}

export function daysBetween(from: string, to: string): number {
	return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
