import { describe, expect, it } from "vitest";
import { parseResponse } from "../src/chatsumi.ts";
import { diff, type Previous } from "../src/diff.ts";
import { changeMessage, firstMessage } from "../src/notify.ts";
import { isDue } from "../src/schedule.ts";
import { postedAt } from "../src/snowflake.ts";
import { cleanAccount, post, report, tweetId } from "./helpers.ts";

const NOW = new Date("2026-12-03T06:00:00Z");
const A = tweetId("2026-12-03T05:00:00Z");
const B = tweetId("2026-12-02T05:00:00Z");
const PINNED = tweetId("2026-12-03T05:30:00Z");

describe("postedAt", () => {
	it("ID から投稿の時刻を取り出す", () => {
		expect(postedAt(A)?.toISOString()).toBe("2026-12-03T05:00:00.000Z");
	});

	it("2^53 を超える ID でも丸めない", () => {
		expect(postedAt(tweetId("2026-12-03T05:00:00.123Z", 4194303))?.toISOString()).toBe("2026-12-03T05:00:00.123Z");
	});

	it("数字でなければ null", () => {
		expect(postedAt("abc")).toBeNull();
	});
});

describe("isDue", () => {
	const window = 3 * 3600_000;
	const at = (iso: string) => new Date(iso);

	it("一度も見ていなければ見る", () => {
		expect(isDue({ lastAt: null, newestPostedAt: null }, NOW, window)).toBe(true);
	});

	it("最新のポストが新しいうちは 15 分おき", () => {
		const state = { lastAt: at("2026-12-03T05:45:00Z"), newestPostedAt: at("2026-12-03T04:00:00Z") };
		expect(isDue(state, NOW, window)).toBe(true);
		expect(isDue({ ...state, lastAt: at("2026-12-03T05:50:00Z") }, NOW, window)).toBe(false);
	});

	it("ほかは 1 時間おき。cron のずれの分は早めに認める", () => {
		const state = { lastAt: at("2026-12-03T05:00:30Z"), newestPostedAt: at("2026-12-02T00:00:00Z") };
		expect(isDue(state, NOW, window)).toBe(true);
		expect(isDue({ ...state, lastAt: at("2026-12-03T05:15:00Z") }, NOW, window)).toBe(false);
	});
});

describe("diff", () => {
	const previous = (posts: Record<string, string>, flags = cleanAccount): Previous => ({
		flags,
		posts: new Map(
			Object.entries(posts).map(([id, verdict]) => [
				id,
				{ verdict: verdict as never, firstSeenAt: "2026-12-01T00:00:00.000Z", changedAt: "2026-12-01T00:00:00.000Z" },
			]),
		),
	});

	it("初めての観測では変化を出さず、すべてを記録する", () => {
		const d = diff({ flags: null, posts: new Map() }, report([post(A, "search_excluded"), post(B, "search_ok")]), NOW);
		expect(d.first).toBe(true);
		expect(d.postChanges).toEqual([]);
		expect(d.observed.map((p) => p.tweetId)).toEqual([A, B]);
	});

	it("判定が変わったポストを出し、変わった時刻を書き換える", () => {
		const d = diff(previous({ [A]: "search_ok", [B]: "search_ok" }), report([post(A, "search_excluded"), post(B, "search_ok")]), NOW);
		expect(d.postChanges).toEqual([
			{ kind: "changed", tweetId: A, url: expect.any(String), postedAt: new Date("2026-12-03T05:00:00Z"), from: "search_ok", to: "search_excluded" },
		]);
		expect(d.observed.find((p) => p.tweetId === A)?.changedAt).toBe(NOW.toISOString());
		expect(d.observed.find((p) => p.tweetId === B)?.changedAt).toBe("2026-12-01T00:00:00.000Z");
	});

	it("窓に入った時点で検索除外なら born_excluded", () => {
		const d = diff(previous({ [B]: "search_ok" }), report([post(A, "quote_source_excluded"), post(B, "search_ok")]), NOW);
		expect(d.postChanges).toMatchObject([{ kind: "born_excluded", tweetId: A, verdict: "quote_source_excluded" }]);
	});

	it("判定が取れなかったポストは前回のまま残し、窓から出たポストは何もしない", () => {
		const d = diff(previous({ [A]: "search_excluded", [B]: "search_ok" }), report([post(A, "error")]), NOW);
		expect(d.postChanges).toEqual([]);
		expect(d.observed).toEqual([]);
	});

	it("アカウントの判定の変化を出す。値が無い項目と、知らせない項目は外す", () => {
		const d = diff(previous({}), report([], { searchBan: true, ghostBan: null, noReply: true }), NOW);
		expect(d.accountChanges).toEqual([{ key: "searchBan", from: false, to: true }]);
	});

	it("最新のポストの時刻は固定ポストを除いて決める", () => {
		const d = diff(previous({}), report([post(PINNED, "search_ok", { pinned: true }), post(A, "search_ok"), post(B, "search_ok")]), NOW);
		expect(d.newestPostedAt?.toISOString()).toBe("2026-12-03T05:00:00.000Z");
	});
});

describe("parseResponse", () => {
	it("成功の応答を読む", () => {
		const res = parseResponse({ ok: true, screenName: "example_user", account: { searchBan: false }, posts: [post(A, "search_ok")] });
		expect(res).toMatchObject({ ok: true, report: { account: { searchBan: false, ghostBan: null }, posts: [{ id: A }] } });
	});

	it("失敗の応答は type と message を返す", () => {
		expect(parseResponse({ ok: false, error: { type: "rate_limited", message: "busy" } })).toEqual({
			ok: false,
			error: "rate_limited: busy",
		});
	});

	it("知らない判定は error として読む", () => {
		const res = parseResponse({ ok: true, screenName: "x", account: {}, posts: [{ url: "u", verdict: "new_kind" }] });
		expect(res.ok && res.report.posts[0]?.verdict).toBe("error");
	});

	it("形が違えば失敗", () => {
		for (const body of [null, { ok: true }, { ok: true, screenName: "x", account: {}, posts: [{}] }]) {
			expect(parseResponse(body).ok).toBe(false);
		}
	});
});

describe("messages", () => {
	it("変化をまとめる", () => {
		const text = changeMessage(
			"example_user",
			[
				{ kind: "changed", tweetId: A, url: "https://x.com/example_user/status/1", postedAt: new Date("2026-12-03T05:00:00Z"), from: "search_ok", to: "search_excluded" },
				{ kind: "born_excluded", tweetId: B, url: "https://x.com/example_user/status/2", postedAt: null, verdict: "search_excluded" },
			],
			[{ key: "searchBan", from: false, to: true }],
		);
		expect(text).toBe(
			[
				"@example_user の判定が変わった",
				"Search Ban: なし → あり",
				"検索OK → 検索除外（12/3 14:00 の投稿）",
				"https://x.com/example_user/status/1",
				"初めから検索除外",
				"https://x.com/example_user/status/2",
			].join("\n"),
		);
	});

	it("変化が無ければ送らない", () => {
		expect(changeMessage("example_user", [], [])).toBeNull();
	});

	it("初めての観測は要約を送る", () => {
		const text = firstMessage(report([post(A, "search_excluded"), post(B, "search_ok"), post(PINNED, "error")], { ghostBan: true }));
		expect(text.split("\n")).toEqual([
			"@example_user の見張りを始めた。直近 2 件のうち検索除外は 1 件",
			"アカウント: Ghost Ban",
			`検索除外: https://x.com/example_user/status/${A}`,
		]);
	});
});
