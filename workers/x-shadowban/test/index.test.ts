import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Bindings, run } from "../src/index.ts";
import type { Report } from "../src/types.ts";
import { post, report, tweetId } from "./helpers.ts";
import { createTestD1 } from "./sqlite-d1.ts";

async function testServiceAccountKey(): Promise<string> {
	const pair = (await crypto.subtle.generateKey(
		{ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
		true,
		["sign", "verify"],
	)) as CryptoKeyPair;
	const pkcs8 = Buffer.from((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer).toString("base64");
	return JSON.stringify({
		client_email: "ingest@example.iam.gserviceaccount.com",
		private_key: `-----BEGIN PRIVATE KEY-----\n${pkcs8}\n-----END PRIVATE KEY-----\n`,
	});
}

const A = tweetId("2026-12-03T05:00:00Z");
const B = tweetId("2026-12-02T05:00:00Z");

type Call = { url: string; body: unknown };

// chatsumi・Google・BigQuery・Discord への fetch を URL で振り分ける。chatsumi と Discord の応答は差し替えられる
function mockFetch() {
	const calls: Call[] = [];
	const state = {
		chatsumi: (): Response => new Response(JSON.stringify({ ok: true, ...report([]) })),
		discord: (): Response => new Response(null, { status: 204 }),
	};
	vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		const body = typeof init?.body === "string" && url !== "https://oauth2.googleapis.com/token" ? JSON.parse(init.body) : undefined;
		calls.push({ url, body });
		if (url === "https://chatsumi.example/checkShadowban") return state.chatsumi();
		if (url === "https://oauth2.googleapis.com/token") return new Response(JSON.stringify({ access_token: "t" }));
		if (url.endsWith("/insertAll")) return new Response(JSON.stringify({}));
		if (url.endsWith("/queries")) return new Response(JSON.stringify({ jobComplete: true, rows: [] }));
		if (url === "https://discord.example/webhook") return state.discord();
		if (url.startsWith("https://gatus.example/")) return new Response(null, { status: 200 });
		throw new Error(`unexpected fetch ${url}`);
	});
	const respond = (r: Report) => {
		state.chatsumi = () => new Response(JSON.stringify({ ok: true, ...r }));
	};
	return {
		calls,
		state,
		respond,
		discord: () => calls.filter((c) => c.url === "https://discord.example/webhook").map((c) => JSON.stringify(c.body)),
		inserted: (table: string) =>
			calls
				.filter((c) => c.url.endsWith(`/${table}/insertAll`))
				.flatMap((c) => (c.body as { rows: { json: Record<string, unknown> }[] }).rows.map((r) => r.json)),
		queries: () => calls.filter((c) => c.url.endsWith("/queries")).length,
		gatus: () =>
			calls
				.filter((c) => c.url.startsWith("https://gatus.example/"))
				.map((c) => ({ key: decodeURIComponent(new URL(c.url).pathname.split("/")[4] ?? ""), ...Object.fromEntries(new URL(c.url).searchParams) })),
		reset: () => calls.splice(0),
	};
}

describe("run", () => {
	let env: Bindings;
	let f: ReturnType<typeof mockFetch>;

	beforeEach(async () => {
		env = {
			DB: createTestD1(),
			GCP_PROJECT_ID: "example-project",
			BQ_LOCATION: "example-location",
			ACTIVE_WINDOW_MINUTES: "180",
			GCP_SERVICE_ACCOUNT_KEY: await testServiceAccountKey(),
			CHATSUMI_URL: "https://chatsumi.example",
			CF_ACCESS_CLIENT_ID: "id",
			CF_ACCESS_CLIENT_SECRET: "secret",
			DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
			GATUS_URL: "https://gatus.example",
			GATUS_ENDPOINT_KEY: "example_x-shadowban",
			GATUS_CHECKER_ENDPOINT_KEY: "example_x-shadowban-checker",
			GATUS_TOKEN: "gatus-token",
			GATUS_ACCESS_CLIENT_ID: "gatus-id",
			GATUS_ACCESS_CLIENT_SECRET: "gatus-secret",
		};
		await env.DB.prepare("INSERT INTO targets (screen_name, added_at) VALUES (?, ?)").bind("example_user", "2026-12-01T00:00:00Z").run();
		f = mockFetch();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("初回は要約を送り、raw と実行の記録を書き、mart を作り直す", async () => {
		f.respond(report([post(A, "search_excluded"), post(B, "search_ok")]));
		const [result] = await run(env, new Date("2026-12-03T06:00:00Z"));
		expect(result?.record).toMatchObject({ status: "ok", posts: 2, changes: 0 });
		expect(f.discord()[0]).toContain("直近 2 件のうち検索除外は 1 件");
		const [raw] = f.inserted("observations");
		expect(raw).toMatchObject({ screen_name: "example_user", observed_at: "2026-12-03T06:00:00.000Z" });
		expect(JSON.parse(String(raw?.item)).posts[0].id).toBe(A);
		expect(f.inserted("runs")).toMatchObject([{ status: "ok" }]);
		expect(f.queries()).toBe(2);
		expect(f.gatus()).toMatchObject([
			{ key: "example_x-shadowban", success: "true" },
			{ key: "example_x-shadowban-checker", success: "true" },
		]);
		const stored = await env.DB.prepare("SELECT tweet_id, verdict FROM posts ORDER BY tweet_id").all();
		expect(stored.results).toEqual([
			{ tweet_id: B, verdict: "search_ok" },
			{ tweet_id: A, verdict: "search_excluded" },
		]);
	});

	it("間隔が来るまでは観測しない。来たら比べて変化だけを知らせる", async () => {
		f.respond(report([post(A, "search_ok")]));
		await run(env, new Date("2026-12-03T06:00:00Z"));
		f.reset();

		// 最新のポストが 1 時間前なので 15 分おき。10 分後は見ず、Gatus にも送らない
		expect(await run(env, new Date("2026-12-03T06:10:00Z"))).toEqual([]);
		expect(f.calls).toEqual([]);

		f.respond(report([post(A, "search_excluded")]));
		const [result] = await run(env, new Date("2026-12-03T06:15:00Z"));
		expect(result?.record).toMatchObject({ status: "ok", changes: 1 });
		expect(f.discord()).toEqual([expect.stringMatching(new RegExp(`検索OK → 検索除外 \\[[^\\]]+\\]\\(https://x.com/example_user/status/${A}\\)`))]);
	});

	it("判定サイトの側の不調で失敗したら知らせず、前回の判定を残し、試した時刻で次を遅らせる", async () => {
		f.respond(report([post(A, "search_ok")]));
		await run(env, new Date("2026-12-03T06:00:00Z"));
		f.reset();

		f.state.chatsumi = () => new Response(JSON.stringify({ ok: false, error: { type: "rate_limited", message: "busy" } }));
		const [result] = await run(env, new Date("2026-12-03T06:15:00Z"));
		expect(result?.record).toMatchObject({ status: "error", error: "rate_limited: busy" });
		expect(f.discord()).toEqual([]);
		expect(f.inserted("runs")).toMatchObject([{ status: "error" }]);
		expect(f.gatus()).toEqual([
			expect.objectContaining({ key: "example_x-shadowban", success: "true" }),
			expect.objectContaining({ key: "example_x-shadowban-checker", success: "false", error: "example_user: rate_limited: busy" }),
		]);
		expect(await run(env, new Date("2026-12-03T06:20:00Z"))).toEqual([]);
		const stored = await env.DB.prepare("SELECT verdict FROM posts").first();
		expect(stored).toEqual({ verdict: "search_ok" });
	});


	it("判定サイトの画面が変わって失敗したら、判定サイトの不調ではなく故障として送る", async () => {
		f.state.chatsumi = () => new Response(JSON.stringify({ ok: false, error: { type: "site_changed", message: "checker form not found" } }));
		const [result] = await run(env, new Date("2026-12-03T06:00:00Z"));
		expect(result).toMatchObject({ record: { status: "error" }, checker: false });
		expect(f.inserted("runs")).toMatchObject([{ status: "error", posts: null, changes: null }]);
		expect(f.gatus()).toEqual([
			expect.objectContaining({ key: "example_x-shadowban", success: "false", error: "example_user: site_changed: checker form not found" }),
			expect.objectContaining({ key: "example_x-shadowban-checker", success: "true" }),
		]);
	});
	it("Discord に送れなかったら前回の判定を残し、次の回でもう一度知らせる", async () => {
		f.respond(report([post(A, "search_ok")]));
		await run(env, new Date("2026-12-03T06:00:00Z"));

		f.respond(report([post(A, "search_excluded")]));
		f.state.discord = () => new Response("down", { status: 500 });
		const [failed] = await run(env, new Date("2026-12-03T06:15:00Z"));
		expect(failed?.record.status).toBe("error");

		f.reset();
		f.state.discord = () => new Response(null, { status: 204 });
		await run(env, new Date("2026-12-03T06:30:00Z"));
		expect(f.discord()).toEqual([expect.stringMatching(new RegExp(`検索OK → 検索除外 \\[[^\\]]+\\]\\(https://x.com/example_user/status/${A}\\)`))]);
	});

	it("D1 に Discord のユーザーがあればメンションする", async () => {
		await env.DB.prepare("UPDATE targets SET discord_user_id = ?").bind("100").run();
		f.respond(report([post(A, "search_ok")]));
		await run(env, new Date("2026-12-03T06:00:00Z"));
		expect(f.calls.find((c) => c.url === "https://discord.example/webhook")?.body).toMatchObject({
			content: "<@100> ID: example_user 🟢",
			allowed_mentions: { parse: [], users: ["100"] },
		});
	});

	it("止めたアカウントは観測しない", async () => {
		await env.DB.prepare("UPDATE targets SET enabled = 0").run();
		expect(await run(env, new Date("2026-12-03T06:00:00Z"))).toEqual([]);
		expect(f.calls).toEqual([]);
	});
});
