import { describe as group, expect, it } from "vitest";
import { daysBetween, describe } from "../src/events.ts";

group("describe", () => {
	it("入眠は 18 時からの時間を時刻にし、分未満を切り捨てる", () => {
		expect(describe({ date: "2026-01-10", kind: "late_sleep", value: 7.66, usual: 5.5, streak: 1 })).toBe("1:39 に寝た。ふだんは 23:30 ごろ");
	});

	it("続いた日数が 2 日以上なら添える", () => {
		expect(describe({ date: "2026-01-10", kind: "short_sleep", value: 18_000, usual: 25_200, streak: 2 })).toBe(
			"睡眠 5.0 時間で短め。ふだんは 7.0 時間（2 日続けて）",
		);
	});

	it("乗った日は室内か外か、時間・距離・TSS を書く", () => {
		expect(
			describe({ date: "2026-01-10", kind: "ride", value: 25.04, usual: null, streak: 1, minutes: 50, load: 40, indoor: true }),
		).toBe("室内で 50 分・25.0 km 乗った（TSS 40）");
		expect(describe({ date: "2026-01-10", kind: "ride", value: 60, usual: null, streak: 1, minutes: null, load: null, indoor: false })).toBe(
			"外で 60.0 km 乗った",
		);
	});

	it("歩数と知らない種類", () => {
		expect(describe({ date: "2026-01-10", kind: "few_steps", value: 1200, usual: null, streak: 1 })).toBe("1200 歩しか歩いていない");
		expect(describe({ date: "2026-01-10", kind: "unknown", value: 1, usual: null, streak: 1 })).toBeNull();
	});
});

group("daysBetween", () => {
	it("日付の差を日数で返す", () => {
		expect(daysBetween("2026-01-06", "2026-01-10")).toBe(4);
	});
});
