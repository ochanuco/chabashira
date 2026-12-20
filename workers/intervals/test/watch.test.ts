import { describe, expect, it } from "vitest";
import { watchBody } from "../src/watch.ts";


describe("watchBody", () => {
	it("7 日分を古い順に並べ、無い日は null にし、帯は 28 日平均 ± 標準偏差にする", () => {
		const body = watchBody(
			[
				{ date: "2026-01-05", hrv: 52.4, resting_hr: 47 },
				{
					date: "2026-01-09",
					hrv: 46,
					resting_hr: 52,
					sleep_secs: 21_630,
					sleep_start: "2026-01-08T16:05:00Z",
					sleep_end: "2026-01-08T22:10:00Z",
				},
				{
					date: "2026-01-10",
					hrv: 40.6,
					resting_hr: 54,
					hrv_avg28: 54,
					hrv_sd28: 4.2,
					resting_hr_avg28: 47.5,
					resting_hr_sd28: 2.4,
					sleep_secs: 24_720,
					sleep_start: "2026-01-09T14:40:00Z",
					sleep_end: "2026-01-09T21:32:00Z",
				},
			],
			"2026-01-10",
		);
		expect(body).toEqual({
			date: "2026-01-10",
			hrv: { values: [null, 52, null, null, null, 46, 41], low: 50, high: 58 },
			rhr: { values: [null, 47, null, null, null, 52, 54], low: 45, high: 50 },
			sleep: {
				values: [null, null, null, null, null, 361, 412],
				starts: [null, null, null, null, null, 1 * 60 + 5, 23 * 60 + 40],
				ends: [null, null, null, null, null, 7 * 60 + 10, 6 * 60 + 32],
				minutes: 412,
				start: 23 * 60 + 40,
				end: 6 * 60 + 32,
			},
		});
	});

	it("今日の行がまだ無ければ、今日の睡眠は null で、帯は前の日のものを使う", () => {
		const body = watchBody([{ date: "2026-01-09", hrv: 46, hrv_avg28: 50, hrv_sd28: 5 }], "2026-01-10");
		expect(body.hrv).toEqual({ values: [null, null, null, null, null, 46, null], low: 45, high: 55 });
		expect(body.rhr).toEqual({ values: [null, null, null, null, null, null, null], low: null, high: null });
		expect(body.sleep).toEqual({
			values: [null, null, null, null, null, null, null],
			starts: [null, null, null, null, null, null, null],
			ends: [null, null, null, null, null, null, null],
			minutes: null,
			start: null,
			end: null,
		});
	});
});
