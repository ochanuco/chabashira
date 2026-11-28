import { afterEach, describe, expect, it, vi } from "vitest";
import { type Bindings, run, windowRange } from "../src/index.ts";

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

async function makeEnv(): Promise<Bindings> {
	return {
		GCP_PROJECT_ID: "example-project",
		GATUS_URL: "https://status.example",
		GATUS_ENDPOINT_KEY: "chabashira_intervals",
		INTERVALS_API_KEY: "intervals-key",
		GCP_SERVICE_ACCOUNT_KEY: await testServiceAccountKey(),
		GATUS_TOKEN: "gatus-token",
		CF_ACCESS_CLIENT_ID: "access-id",
		CF_ACCESS_CLIENT_SECRET: "access-secret",
	};
}

type Call = { url: string; init?: RequestInit };
type InsertBody = { rows: { insertId: string; json: Record<string, unknown> }[] };

function mockFetch(handlers: { activities?: Response; wellness?: Response }) {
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
			if (url.startsWith("https://status.example/")) return new Response("", { status: 200 });
			throw new Error(`unexpected fetch ${url}`);
		}),
	);
	return calls;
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
