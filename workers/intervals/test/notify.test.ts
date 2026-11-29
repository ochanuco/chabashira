import { describe, expect, it } from "vitest";
import { morningMessage } from "../src/notify.ts";

const URL = "https://lifelog.example/view/morning";

describe("morningMessage", () => {
	it("値と、28 日の平均 ± 標準偏差から見た言葉と、入眠・起床を並べる", () => {
		const row = {
			date: "2026-01-10",
			hrv: 60, hrv_avg28: 50, hrv_sd28: 5,
			resting_hr: 50, resting_hr_avg28: 50, resting_hr_sd28: 2,
			sleep_secs: 18000, sleep_secs_avg28: 25200, sleep_secs_sd28: 1800,
			sleep_start: "2026-01-09T16:30:59Z", sleep_end: "2026-01-09T21:45:00Z",
		};
		expect(morningMessage("2026-01-10", row, URL, false)).toBe(
			["1月10日（土）の朝", "HRV 60 ms 高め", "安静時心拍 50 bpm ふつう", "睡眠 5.0 h 短め（1:30–6:45）", URL].join("\n"),
		);
	});

	it("幅がまだ無ければ言葉を付けない", () => {
		expect(morningMessage("2026-01-10", { hrv: 60, resting_hr: 50, sleep_secs: 3600 }, URL, false)).toContain("HRV 60 ms\n");
	});
});
