import { afterEach, describe, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from "jose";
import {
	type Bindings,
	AIR_CRON,
	finishMorning,
	lateMorning,
	handleFetch,
	jstHour,
	MORNING_READY,
	pollMorning,
	run,
	scheduled,
	windowRange,
} from "../src/index.ts";
import { FakeD1 } from "./fake-d1.ts";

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

async function makeEnv(): Promise<Bindings & { DB: D1Database }> {
	return {
		GCP_PROJECT_ID: "example-project",
		BQ_LOCATION: "example-location",
		ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com",
		ACCESS_AUD: "example-aud",
		DB: new FakeD1() as unknown as D1Database,
		GATUS_URL: "https://status.example",
		GATUS_ENDPOINT_KEY: "chabashira_intervals",
		INTERVALS_API_KEY: "intervals-key",
		GCP_SERVICE_ACCOUNT_KEY: await testServiceAccountKey(),
		GATUS_TOKEN: "gatus-token",
		CF_ACCESS_CLIENT_ID: "access-id",
		CF_ACCESS_CLIENT_SECRET: "access-secret",
		MORNING_URL: "https://lifelog.example/view/morning",
		WATCH_ACCESS_CLIENT_ID: "",
		DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
	};
}

type Call = { url: string; init?: RequestInit };
type InsertBody = { rows: { insertId: string; json: Record<string, unknown> }[] };

type Handlers = {
	activities?: Response;
	wellness?: Response;
	martRows?: object[];
	activityRows?: object[];
	eventRows?: object[];
	airRows?: object[];
	queryFails?: boolean;
	activityQueryFails?: boolean;
	discord?: Response;
};

function mockFetch(handlers: Handlers) {
	const calls: Call[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			calls.push({ url, init });
			if (url.startsWith("https://intervals.icu/api/v1/athlete/0/activities")) {
				return (handlers.activities ?? Response.json([])).clone();
			}
			if (url.startsWith("https://intervals.icu/api/v1/athlete/0/wellness")) {
				return (handlers.wellness ?? Response.json([])).clone();
			}
			if (url === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "google-token" });
			if (url.includes("/insertAll")) return Response.json({ kind: "bigquery#tableDataInsertAllResponse" });
			if (url.endsWith("/queries")) {
				if (handlers.queryFails) return new Response("denied", { status: 403 });
				const { query } = JSON.parse(String(init?.body)) as { query: string };
				const isActivities = query.includes("lifelog_mart.activities");
				if (isActivities && handlers.activityQueryFails) return new Response("denied", { status: 403 });
				if (query.includes("CREATE OR REPLACE TABLE")) return Response.json({ jobComplete: true, jobReference: { jobId: "j1" } });
				const isEvents = query.includes("lifelog_mart.events");
				const isAir = query.includes("home_mart.air");
				const rows =
					(isAir ? handlers.airRows : isEvents ? handlers.eventRows : isActivities ? handlers.activityRows : handlers.martRows) ?? [];
				return Response.json({
					jobComplete: true,
					jobReference: { jobId: "j2" },
					rows: rows.map((r) => ({ f: [{ v: JSON.stringify(r) }] })),
				});
			}
			if (url.startsWith("https://status.example/")) return new Response("", { status: 200 });
			if (url === "https://discord.example/webhook") return (handlers.discord ?? new Response(null, { status: 204 })).clone();
			throw new Error(`unexpected fetch ${url}`);
		}),
	);
	return calls;
}

function posted(calls: Call[]): string[] {
	return calls.filter((c) => c.url === "https://discord.example/webhook").map((c) => (JSON.parse(String(c.init?.body)) as { content: string }).content);
}

function queries(calls: Call[]): string[] {
	return calls.filter((c) => c.url.endsWith("/queries")).map((c) => (JSON.parse(String(c.init?.body)) as { query: string }).query);
}

function inserted(calls: Call[], table: string): InsertBody["rows"] {
	return calls
		.filter((c) => c.url.endsWith(`/${table}/insertAll`))
		.flatMap((c) => (JSON.parse(String(c.init?.body)) as InsertBody).rows);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

// 2026-01-10 00:30 JST
const NOW = new Date("2026-01-09T15:30:00Z");

describe("windowRange", () => {
	it("JST の今日までの 14 日を返す", () => {
		expect(windowRange(NOW)).toEqual({ oldest: "2025-12-28", newest: "2026-01-10" });
	});
});

describe("run", () => {
	it("activities と wellness を raw に、実行の記録を runs に書き、Gatus に成功を送る", async () => {
		const calls = mockFetch({
			activities: Response.json([{ id: "a1", start_date: "2026-01-05T01:00:00Z", type: "Ride" }]),
			wellness: Response.json([
				{ id: "2026-01-09", restingHR: 50 },
				{ id: "2026-01-10", restingHR: 51 },
			]),
		});
		await run(await makeEnv(), NOW);

		const intervalsCall = calls.find((c) => c.url.includes("/activities"));
		expect(intervalsCall?.url).toContain("oldest=2025-12-28");
		expect(intervalsCall?.url).toContain("newest=2026-01-10T23%3A59%3A59");
		expect(new Headers(intervalsCall?.init?.headers).get("Authorization")).toBe(`Basic ${btoa("API_KEY:intervals-key")}`);

		const [activity] = inserted(calls, "intervals_raw/tables/activities");
		expect(activity?.json).toMatchObject({ activity_id: "a1", start_date: "2026-01-05T01:00:00Z" });
		expect(JSON.parse(String(activity?.json.item))).toMatchObject({ type: "Ride" });
		expect(inserted(calls, "intervals_raw/tables/wellness").map((r) => r.json.date)).toEqual(["2026-01-09", "2026-01-10"]);

		const [runRow] = inserted(calls, "intervals_ops/tables/runs");
		expect(runRow?.json).toMatchObject({ status: "ok", activities: 1, wellness: 2, error: null });

		const gatus = calls.find((c) => c.url.startsWith("https://status.example/"));
		expect(gatus?.url).toContain("/api/v1/endpoints/chabashira_intervals/external?success=true");
	});

	it("取り直しの後に mart を作り直し、D1 にまるごと写す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.morning.set("2020-01-01", "{}");
		mockFetch({ martRows: [{ date: "2026-01-09", hrv: 1 }, { date: "2026-01-10", hrv: 2 }] });
		await run(env, NOW);

		expect([...db.morning.keys()]).toEqual(["2026-01-09", "2026-01-10"]);
		expect(db.state.get("copied_at")).toBe(NOW.toISOString());
		expect(db.batches).toBe(3);
	});

	it("運動の mart も作り直し、D1 にまるごと写す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.activities.set("old", { date: "2020-01-01", row: "{}" });
		const activityRows = Array.from({ length: 40 }, (_, i) => ({ activity_id: `a${i}`, date: "2026-01-05", type: "Ride" }));
		const calls = mockFetch({ activityRows });
		await run(env, NOW);

		expect(queries(calls).some((q) => q.includes("CREATE OR REPLACE TABLE lifelog_mart.activities"))).toBe(true);
		expect(db.activities.size).toBe(40);
		expect(db.activities.has("old")).toBe(false);
		expect(JSON.parse(String(db.activities.get("a0")?.row))).toMatchObject({ type: "Ride" });
	});

	it("できごとの mart を運動の mart の後に作り直し、D1 にまるごと写す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.events.set("2020-01-01|ride", { date: "2020-01-01", row: "{}" });
		const eventRows = [
			{ date: "2026-01-08", kind: "hrv_low", value: 10, usual: 20, streak: 1 },
			{ date: "2026-01-08", kind: "ride", value: 30, usual: null, streak: 1, minutes: 60, load: 50, indoor: true },
		];
		const calls = mockFetch({ eventRows });
		await run(env, NOW);

		const builds = queries(calls).filter((q) => q.includes("CREATE OR REPLACE TABLE"));
		expect(builds.findIndex((q) => q.includes("lifelog_mart.events"))).toBeGreaterThan(builds.findIndex((q) => q.includes("lifelog_mart.activities")));
		expect([...db.events.keys()]).toEqual(["2026-01-08|hrv_low", "2026-01-08|ride"]);
	});

	it("運動の mart が落ちても朝の体調は写し、Gatus に失敗を送る", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		const calls = mockFetch({ martRows: [{ date: "2026-01-10" }], activityQueryFails: true });
		await run(env, NOW);

		expect([...db.morning.keys()]).toEqual(["2026-01-10"]);
		const gatus = calls.find((c) => c.url.startsWith("https://status.example/"));
		expect(gatus?.url).toContain("success=false");
		expect(decodeURIComponent(String(gatus?.url))).toContain("activities:");
	});

	it("mart を作れなかったら、Gatus に失敗を送る", async () => {
		const calls = mockFetch({ queryFails: true });
		await run(await makeEnv(), NOW);
		const gatus = calls.find((c) => c.url.startsWith("https://status.example/"));
		expect(gatus?.url).toContain("success=false");
		expect(decodeURIComponent(String(gatus?.url))).toContain("mart:");
	});

	it("中身の無い start_date は null にする", async () => {
		const calls = mockFetch({ activities: Response.json([{ id: 123 }]) });
		await run(await makeEnv(), NOW);
		expect(inserted(calls, "intervals_raw/tables/activities")[0]?.json).toMatchObject({
			activity_id: "123",
			start_date: null,
		});
	});

	it("intervals.icu が失敗したら、runs に error を書き、Gatus に失敗を送る", async () => {
		const calls = mockFetch({ wellness: new Response("too many", { status: 429 }) });
		await run(await makeEnv(), NOW);

		expect(inserted(calls, "intervals_raw/tables/activities")).toEqual([]);
		const [runRow] = inserted(calls, "intervals_ops/tables/runs");
		expect(runRow?.json).toMatchObject({ status: "error" });
		expect(String(runRow?.json.error)).toContain("429");
		const gatus = calls.find((c) => c.url.startsWith("https://status.example/"));
		expect(gatus?.url).toContain("success=false");
	});
});

// 2026-01-10 07:00 JST
const MORNING = new Date("2026-01-09T22:00:00Z");
const complete = { id: "2026-01-10", hrv: 1, restingHR: 2, sleepSecs: 3 };

describe("pollMorning", () => {
	it("3 つの値がそろうまでは何も書かない", async () => {
		const env = await makeEnv();
		const calls = mockFetch({ wellness: Response.json([{ id: "2026-01-10", hrv: 1, restingHR: 2, sleepSecs: null }]) });
		expect(await pollMorning(env, MORNING)).toBe("waiting");
		expect(calls.find((c) => c.url.includes("/wellness"))?.url).toContain("oldest=2026-01-10&newest=2026-01-10");
		expect(calls.filter((c) => c.url.includes("bigquery"))).toEqual([]);
		expect((env.DB as unknown as FakeD1).state.has(MORNING_READY)).toBe(false);
	});

	it("そろったら今日の分を raw に書き、mart を写し、済んだ印を付ける", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		const calls = mockFetch({ wellness: Response.json([complete]), martRows: [{ date: "2026-01-10" }] });
		expect(await pollMorning(env, MORNING)).toBe("ready");

		expect(calls.filter((c) => c.url.startsWith("https://intervals.icu/"))).toHaveLength(1);
		expect(inserted(calls, "intervals_raw/tables/wellness").map((r) => r.json.date)).toEqual(["2026-01-10"]);
		expect(inserted(calls, "intervals_raw/tables/activities")).toEqual([]);
		expect(inserted(calls, "intervals_ops/tables/runs")[0]?.json).toMatchObject({ status: "ok", wellness: 1, oldest: "2026-01-10" });
		expect(queries(calls)[0]).toContain("CREATE OR REPLACE TABLE lifelog_mart.morning");
		expect(queries(calls).some((q) => q.includes("lifelog_mart.activities"))).toBe(false);
		expect([...db.morning.keys()]).toEqual(["2026-01-10"]);
		expect(db.state.get(MORNING_READY)).toBe("2026-01-10");
		expect(calls.some((c) => c.url.startsWith("https://status.example/"))).toBe(false);
		expect(posted(calls)).toHaveLength(1);
	});

	it("送れなかったら済んだ印を付けず、次の回がやり直す", async () => {
		const env = await makeEnv();
		mockFetch({ wellness: Response.json([complete]), martRows: [{ date: "2026-01-10" }], discord: new Response("bad", { status: 500 }) });
		await expect(pollMorning(env, MORNING)).rejects.toThrow("discord webhook 500");
		expect((env.DB as unknown as FakeD1).state.has(MORNING_READY)).toBe(false);
	});

	it("済んだ日は intervals.icu を読まない", async () => {
		const env = await makeEnv();
		(env.DB as unknown as FakeD1).state.set(MORNING_READY, "2026-01-10");
		const calls = mockFetch({});
		expect(await pollMorning(env, MORNING)).toBe("already");
		expect(calls).toEqual([]);
	});

	it("済んだ日でも、入眠と起床の時刻が届いていなければ mart を作り直す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.state.set(MORNING_READY, "2026-01-10");
		db.morning.set("2026-01-10", JSON.stringify({ date: "2026-01-10", sleep_secs: 3, sleep_start: null }));
		const filled = { date: "2026-01-10", sleep_secs: 3, sleep_start: "2026-01-09T14:00:00Z" };
		const calls = mockFetch({ martRows: [filled] });
		expect(await pollMorning(env, MORNING)).toBe("already");
		expect(calls.some((c) => c.url.startsWith("https://intervals.icu/"))).toBe(false);
		expect(queries(calls)[0]).toContain("CREATE OR REPLACE TABLE lifelog_mart.morning");
		expect(JSON.parse(db.morning.get("2026-01-10") ?? "{}")).toEqual(filled);
		expect(posted(calls)).toEqual([]);
	});

	it("済んだ日に時刻がそろっていれば何も呼ばない", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.state.set(MORNING_READY, "2026-01-10");
		db.morning.set("2026-01-10", JSON.stringify({ date: "2026-01-10", sleep_secs: 3, sleep_start: "2026-01-09T14:00:00Z" }));
		const calls = mockFetch({});
		expect(await pollMorning(env, MORNING)).toBe("already");
		expect(calls).toEqual([]);
	});

	it("mart を写せなかったら済んだ印を付けず、次の回がやり直す", async () => {
		const env = await makeEnv();
		mockFetch({ wellness: Response.json([complete]), queryFails: true });
		await expect(pollMorning(env, MORNING)).rejects.toThrow();
		expect((env.DB as unknown as FakeD1).state.has(MORNING_READY)).toBe(false);
	});
});

// 2026-01-10 11:00 JST
const ELEVEN = new Date("2026-01-10T02:00:00Z");

describe("finishMorning", () => {
	it("届いた分だけで mart を作り直し、そろわなかったと送る", async () => {
		const env = await makeEnv();
		const calls = mockFetch({
			wellness: Response.json([{ id: "2026-01-10", hrv: 1, restingHR: 2, sleepSecs: null }]),
			martRows: [{ date: "2026-01-10", hrv: 1, resting_hr: 2 }],
		});
		expect(await finishMorning(env, ELEVEN)).toBe("incomplete");
		expect(inserted(calls, "intervals_raw/tables/wellness")).toHaveLength(1);
		const [content] = posted(calls);
		expect(content).toContain("そろわなかった");
		expect(content).toContain("睡眠 届いていない");
		expect((env.DB as unknown as FakeD1).state.get(MORNING_READY)).toBe("2026-01-10");
	});

	it("何も届いていなければ raw に書かずに送る", async () => {
		const env = await makeEnv();
		const calls = mockFetch({ wellness: Response.json([]) });
		expect(await finishMorning(env, ELEVEN)).toBe("incomplete");
		expect(calls.filter((c) => c.url.includes("bigquery"))).toEqual([]);
		expect(posted(calls)[0]).toContain("HRV 届いていない");
	});

	it("そろって送った日は何もしない", async () => {
		const env = await makeEnv();
		(env.DB as unknown as FakeD1).state.set(MORNING_READY, "2026-01-10");
		const calls = mockFetch({});
		expect(await finishMorning(env, ELEVEN)).toBe("already");
		expect(calls).toEqual([]);
	});
});

// 2026-01-10 19:00 JST
const EVENING = new Date("2026-01-10T10:00:00Z");

describe("lateMorning", () => {
	it("今日の行に欠けた値が届いていれば、今日の分を書き直して mart を写す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.morning.set("2026-01-10", JSON.stringify({ date: "2026-01-10", hrv: null, resting_hr: 2, sleep_secs: null }));
		const filled = { date: "2026-01-10", hrv: 1, resting_hr: 2, sleep_secs: 3 };
		const calls = mockFetch({ wellness: Response.json([complete]), martRows: [filled] });
		expect(await lateMorning(env, EVENING)).toBe("filled");
		expect(calls.find((c) => c.url.includes("/wellness"))?.url).toContain("oldest=2026-01-10&newest=2026-01-10");
		expect(inserted(calls, "intervals_raw/tables/wellness").map((r) => r.json.date)).toEqual(["2026-01-10"]);
		expect(JSON.parse(db.morning.get("2026-01-10") ?? "{}")).toEqual(filled);
		expect(posted(calls)).toEqual([]);
	});

	it("欠けた値がまだ届いていなければ何も書かない", async () => {
		const env = await makeEnv();
		(env.DB as unknown as FakeD1).morning.set("2026-01-10", JSON.stringify({ date: "2026-01-10", hrv: null, resting_hr: 2, sleep_secs: null }));
		const calls = mockFetch({ wellness: Response.json([{ id: "2026-01-10", hrv: null, restingHR: 2, sleepSecs: null }]) });
		expect(await lateMorning(env, EVENING)).toBe("waiting");
		expect(calls.filter((c) => c.url.includes("bigquery"))).toEqual([]);
	});

	it("今日の行がそろっていれば intervals.icu を読まない", async () => {
		const env = await makeEnv();
		(env.DB as unknown as FakeD1).morning.set(
			"2026-01-10",
			JSON.stringify({ date: "2026-01-10", hrv: 1, resting_hr: 2, sleep_secs: 3, sleep_start: "2026-01-09T14:00:00Z" }),
		);
		const calls = mockFetch({});
		expect(await lateMorning(env, EVENING)).toBe("complete");
		expect(calls).toEqual([]);
	});
});

describe("scheduled", () => {
	it("JST の時は UTC の 0 時をまたいで数える", () => {
		expect(jstHour(Date.parse("2026-01-09T20:00:00Z"))).toBe(5);
		expect(jstHour(Date.parse("2026-01-10T01:50:00Z"))).toBe(10);
		expect(jstHour(Date.parse("2026-01-10T03:00:00Z"))).toBe(12);
	});

	it("朝と 13 時以降は今日の wellness だけを見て、12 時は 14 日を取り直す", async () => {
		const morningCalls = mockFetch({});
		await scheduled(Date.parse("2026-01-10T01:50:00Z"), await makeEnv());
		expect(morningCalls.find((c) => c.url.includes("/wellness"))?.url).toContain("oldest=2026-01-10&newest=2026-01-10");
		vi.unstubAllGlobals();

		const noonCalls = mockFetch({});
		await scheduled(Date.parse("2026-01-10T03:00:00Z"), await makeEnv());
		expect(noonCalls.find((c) => c.url.includes("/wellness"))?.url).toContain("oldest=2025-12-28&newest=2026-01-10");
		vi.unstubAllGlobals();

		const eveningCalls = mockFetch({});
		await scheduled(EVENING.getTime(), await makeEnv());
		expect(eveningCalls.find((c) => c.url.includes("/wellness"))?.url).toContain("oldest=2026-01-10&newest=2026-01-10");
	});
});

describe("家の空気", () => {
	const area = (name: string) => ({ area: name, points: [{ measured_at: "2026-01-10T01:40:00Z", temperature_c: 20.1, humidity_pct: 50, co2_ppm: null }] });

	it("環境の cron は mart を作り直して置き場所ごとに D1 へ写し、intervals.icu は読まない", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.air.set("old-area", "{}");
		const calls = mockFetch({ airRows: [area("area-b"), area("area-a")] });
		await scheduled(Date.parse("2026-01-10T01:45:00Z"), env, AIR_CRON);

		expect(calls.some((c) => c.url.includes("intervals.icu"))).toBe(false);
		expect(calls.some((c) => String(c.init?.body).includes("CREATE OR REPLACE TABLE home_mart.air"))).toBe(true);
		expect([...db.air.keys()].sort()).toEqual(["area-a", "area-b"]);
		expect(db.state.get("air_copied_at")).toBe("2026-01-10T01:45:00.000Z");
	});

	it("作り直しに失敗しても投げず、前の写しを残す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.air.set("area-a", JSON.stringify(area("area-a")));
		mockFetch({ queryFails: true });
		await expect(scheduled(Date.parse("2026-01-10T01:45:00Z"), env, AIR_CRON)).resolves.toBeUndefined();
		expect([...db.air.keys()]).toEqual(["area-a"]);
	});
});

describe("handleFetch", () => {
	async function signer(aud = "example-aud", claims: Record<string, string> = { email: "owner@example.com" }) {
		const { publicKey, privateKey } = await generateKeyPair("RS256");
		const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: "RS256" }] });
		const token = await new SignJWT(claims)
			.setProtectedHeader({ alg: "RS256" })
			.setIssuer("https://example.cloudflareaccess.com")
			.setAudience(aud)
			.setIssuedAt()
			.setExpirationTime("5m")
			.sign(privateKey);
		return { keys, token };
	}
	const get = (path: string, token?: string) =>
		new Request(`https://lifelog.example${path}`, token ? { headers: { "Cf-Access-Jwt-Assertion": token } } : {});

	it("Access の JWT が無い・違う aud なら断る", async () => {
		const env = await makeEnv();
		const { keys, token } = await signer("other-aud");
		expect((await handleFetch(get("/api/morning"), env, MORNING, keys)).status).toBe(403);
		expect((await handleFetch(get("/api/morning", token), env, MORNING, keys)).status).toBe(403);
	});

	it("aud が未設定なら何も通さない", async () => {
		const env = { ...(await makeEnv()), ACCESS_AUD: "" };
		const { keys, token } = await signer("");
		expect((await handleFetch(get("/view/morning", token), env, MORNING, keys)).status).toBe(403);
	});

	it("/ はページに送り、/api/morning は D1 の写しを今日の日付と返す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.morning.set("2025-01-01", JSON.stringify({ date: "2025-01-01" }));
		db.morning.set("2026-01-10", JSON.stringify({ date: "2026-01-10", hrv: 1 }));
		const { keys, token } = await signer();

		const root = await handleFetch(get("/", token), env, MORNING, keys);
		expect(root.status).toBe(302);
		expect(root.headers.get("Location")).toBe("https://lifelog.example/view/morning");

		const page = await handleFetch(get("/view/morning", token), env, MORNING, keys);
		expect(page.headers.get("Content-Type")).toContain("text/html");

		const api = await handleFetch(get("/api/morning?days=30", token), env, MORNING, keys);
		expect(await api.json()).toEqual({ today: "2026-01-10", copied_at: null, rows: [{ date: "2026-01-10", hrv: 1 }] });
	});

	it("/watch は今日までの 7 日分を文字盤向けに返す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.morning.set("2026-01-03", JSON.stringify({ date: "2026-01-03", hrv: 99 }));
		db.morning.set("2026-01-10", JSON.stringify({ date: "2026-01-10", hrv: 41, sleep_secs: 600 }));
		const { keys, token } = await signer();

		const res = await handleFetch(get("/watch", token), env, MORNING, keys);
		expect(res.headers.get("Cache-Control")).toBe("no-store");
		const body = (await res.json()) as { date: string; hrv: { values: unknown[] }; sleep: { minutes: number } };
		expect(body.date).toBe("2026-01-10");
		expect(body.hrv.values).toEqual([null, null, null, null, null, null, 41]);
		expect(body.sleep.minutes).toBe(10);
		expect((await handleFetch(get("/watch"), env, MORNING, keys)).status).toBe(403);
	});

	it("時計の service token は /watch だけを読め、ほかの token は今までどおり読める", async () => {
		const env = { ...(await makeEnv()), WATCH_ACCESS_CLIENT_ID: "watch-client.access" };
		const watch = await signer("example-aud", { common_name: "watch-client.access" });
		expect((await handleFetch(get("/watch", watch.token), env, MORNING, watch.keys)).status).toBe(200);
		expect((await handleFetch(get("/api/morning", watch.token), env, MORNING, watch.keys)).status).toBe(403);
		expect((await handleFetch(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }, watch.token), env, MORNING, watch.keys)).status).toBe(403);

		const other = await signer("example-aud", { common_name: "other-client.access" });
		expect((await handleFetch(get("/api/morning", other.token), env, MORNING, other.keys)).status).toBe(200);
	});

	it("/view/air はページを返し、/api/air は置き場所の順に写しを返す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.air.set("area-b", JSON.stringify({ area: "area-b", points: [] }));
		db.air.set("area-a", JSON.stringify({ area: "area-a", points: [] }));
		db.state.set("air_copied_at", "2026-01-10T01:45:00.000Z");
		const { keys, token } = await signer();

		const page = await handleFetch(get("/view/air", token), env, MORNING, keys);
		expect(page.headers.get("Content-Type")).toContain("text/html");
		expect(await page.text()).toContain("/api/air");

		const api = await handleFetch(get("/api/air", token), env, MORNING, keys);
		expect(await api.json()).toEqual({
			copied_at: "2026-01-10T01:45:00.000Z",
			areas: [
				{ area: "area-a", points: [] },
				{ area: "area-b", points: [] },
			],
		});
		expect((await handleFetch(get("/api/air"), env, MORNING, keys)).status).toBe(403);
	});

	const rpc = (body: unknown, token?: string, headers: Record<string, string> = {}) =>
		new Request("https://lifelog.example/mcp", {
			method: "POST",
			headers: { "Content-Type": "application/json", ...(token ? { "Cf-Access-Jwt-Assertion": token } : {}), ...headers },
			body: JSON.stringify(body),
		});
	const call = (name: string, args: Record<string, unknown> = {}) => ({
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: { name, arguments: args },
	});
	type ToolResponse = { result: { structuredContent: Record<string, unknown>; isError?: boolean } };

	it("/mcp も Access の JWT が無ければ断る", async () => {
		const env = await makeEnv();
		const { keys } = await signer();
		expect((await handleFetch(rpc({ jsonrpc: "2.0", id: 1, method: "ping" }), env, MORNING, keys)).status).toBe(403);
	});

	it("/mcp は initialize と tools/list に答え、GET と通知は受けない", async () => {
		const env = await makeEnv();
		const { keys, token } = await signer();
		const init = await handleFetch(
			rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, token),
			env,
			MORNING,
			keys,
		);
		expect(await init.json()).toMatchObject({ id: 1, result: { protocolVersion: "2025-06-18", serverInfo: { name: "lifelog" } } });

		const tools = (await (await handleFetch(rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, token), env, MORNING, keys)).json()) as {
			result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] };
		};
		expect(tools.result.tools.map((t) => t.name)).toEqual(["morning", "activities", "events"]);
		expect(tools.result.tools.every((t) => t.annotations.readOnlyHint)).toBe(true);

		const notice = await handleFetch(rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, token), env, MORNING, keys);
		expect(notice.status).toBe(202);
		const getMcp = await handleFetch(get("/mcp", token), env, MORNING, keys);
		expect(getMcp.status).toBe(405);
		const crossSite = await handleFetch(rpc({ jsonrpc: "2.0", id: 3, method: "ping" }, token, { Origin: "https://evil.example" }), env, MORNING, keys);
		expect(crossSite.status).toBe(403);
	});

	it("/mcp の morning は指定した日数の朝の体調を返す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.morning.set("2026-01-03", JSON.stringify({ date: "2026-01-03" }));
		db.morning.set("2026-01-04", JSON.stringify({ date: "2026-01-04", hrv: 1 }));
		db.morning.set("2026-01-10", JSON.stringify({ date: "2026-01-10", hrv: 2 }));
		const { keys, token } = await signer();

		const res = (await (await handleFetch(rpc(call("morning", { days: 7 }), token), env, MORNING, keys)).json()) as ToolResponse;
		expect(res.result.structuredContent).toEqual({
			today: "2026-01-10",
			copied_at: null,
			rows: [{ date: "2026-01-04", hrv: 1 }, { date: "2026-01-10", hrv: 2 }],
		});
	});

	it("/mcp の activities は type で絞れ、範囲外の days は道具のエラーにする", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.activities.set("a1", { date: "2026-01-08", row: JSON.stringify({ activity_id: "a1", type: "Ride" }) });
		db.activities.set("a2", { date: "2026-01-09", row: JSON.stringify({ activity_id: "a2", type: "Run" }) });
		db.activities.set("a0", { date: "2025-06-01", row: JSON.stringify({ activity_id: "a0", type: "Ride" }) });
		const { keys, token } = await signer();

		const rides = (await (await handleFetch(rpc(call("activities", { types: ["Ride"] }), token), env, MORNING, keys)).json()) as ToolResponse;
		expect(rides.result.structuredContent).toEqual({ today: "2026-01-10", activities: [{ activity_id: "a1", type: "Ride" }] });

		const bad = (await (await handleFetch(rpc(call("activities", { days: 0 }), token), env, MORNING, keys)).json()) as ToolResponse;
		expect(bad.result.isError).toBe(true);
	});

	it("/mcp の events は直近のできごとに 1 文を付け、最後に乗った日からの日数を返す", async () => {
		const env = await makeEnv();
		const db = env.DB as unknown as FakeD1;
		db.events.set("2026-01-02|hrv_low", { date: "2026-01-02", row: JSON.stringify({ date: "2026-01-02", kind: "hrv_low", value: 10, usual: 20, streak: 1 }) });
		db.events.set("2026-01-09|hrv_low", {
			date: "2026-01-09",
			row: JSON.stringify({ date: "2026-01-09", kind: "hrv_low", value: 10.4, usual: 20, streak: 3 }),
		});
		db.activities.set("a1", { date: "2026-01-06", row: JSON.stringify({ activity_id: "a1", type: "VirtualRide" }) });
		db.activities.set("a2", { date: "2026-01-08", row: JSON.stringify({ activity_id: "a2", type: "Run" }) });
		const { keys, token } = await signer();

		const res = (await (await handleFetch(rpc(call("events"), token), env, MORNING, keys)).json()) as ToolResponse;
		expect(res.result.structuredContent).toEqual({
			today: "2026-01-10",
			last_ride: "2026-01-06",
			days_since_ride: 4,
			events: [{ date: "2026-01-09", kind: "hrv_low", value: 10.4, usual: 20, streak: 3, text: "HRV 10 ms で低め。ふだんは 20 ms（3 日続けて）" }],
		});
	});
});
