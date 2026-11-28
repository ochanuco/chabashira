import { type InsertRow, insertRows } from "./bigquery.ts";
import { pushGatus } from "./gatus.ts";
import { fetchGoogleAccessToken } from "./google.ts";
import { type DateRange, fetchActivities, fetchWellness } from "./intervals.ts";

export type Bindings = {
	GCP_PROJECT_ID: string;
	GATUS_URL: string;
	GATUS_ENDPOINT_KEY: string;
	INTERVALS_API_KEY: string;
	GCP_SERVICE_ACCOUNT_KEY: string;
	GATUS_TOKEN: string;
	CF_ACCESS_CLIENT_ID: string;
	CF_ACCESS_CLIENT_SECRET: string;
};

export type Credentials = { intervalsApiKey: string; serviceAccountKey: string; projectId: string };

// 睡眠や HRV が後から埋まる日と、後から直したアクティビティを拾うため、毎回この日数を取り直す
export const WINDOW_DAYS = 14;
// insertAll は 1 回 500 行までを勧めている
const INSERT_CHUNK = 500;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function jstDate(now: Date, offsetDays = 0): string {
	return new Date(now.getTime() + JST_OFFSET_MS + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

export function windowRange(now: Date): DateRange {
	return { oldest: jstDate(now, -(WINDOW_DAYS - 1)), newest: jstDate(now) };
}

function toTimestamp(value: unknown): string | null {
	return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

async function insertChunked(token: string, projectId: string, dataset: string, table: string, rows: InsertRow[]) {
	for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
		await insertRows(token, projectId, dataset, table, rows.slice(i, i + INSERT_CHUNK));
	}
}

export type IngestResult = { activities: number; wellness: number };

export async function ingestRange(creds: Credentials, runId: string, range: DateRange, now: Date): Promise<IngestResult> {
	const [activities, wellness] = await Promise.all([
		fetchActivities(creds.intervalsApiKey, range),
		fetchWellness(creds.intervalsApiKey, range),
	]);

	const token = await fetchGoogleAccessToken(creds.serviceAccountKey, now);
	const fetchedAt = now.toISOString();
	await insertChunked(
		token,
		creds.projectId,
		"intervals_raw",
		"activities",
		activities.map((item) => ({
			insertId: `${item.id}/${runId}`,
			json: {
				activity_id: String(item.id),
				start_date: toTimestamp(item.start_date),
				item: JSON.stringify(item),
				fetched_at: fetchedAt,
				run_id: runId,
			},
		})),
	);
	await insertChunked(
		token,
		creds.projectId,
		"intervals_raw",
		"wellness",
		wellness.map((item) => ({
			insertId: `${item.id}/${runId}`,
			json: { date: item.id, item: JSON.stringify(item), fetched_at: fetchedAt, run_id: runId },
		})),
	);
	return { activities: activities.length, wellness: wellness.length };
}

export type RunRecord = {
	run_id: string;
	started_at: string;
	finished_at: string;
	status: "ok" | "error";
	oldest: string;
	newest: string;
	activities: number;
	wellness: number;
	error: string | null;
};

export async function recordRun(creds: Credentials, row: RunRecord, now: Date): Promise<void> {
	const token = await fetchGoogleAccessToken(creds.serviceAccountKey, now);
	await insertRows(token, creds.projectId, "intervals_ops", "runs", [{ insertId: row.run_id, json: row }]);
}

// 範囲を 1 回取り、結果を runs に書く。Gatus への push は呼び出し側が決める
export async function runRange(creds: Credentials, range: DateRange, now: Date = new Date()): Promise<RunRecord> {
	const runId = crypto.randomUUID();
	let result: IngestResult = { activities: 0, wellness: 0 };
	let error: string | null = null;
	try {
		result = await ingestRange(creds, runId, range, now);
	} catch (err) {
		error = err instanceof Error ? err.message : String(err);
		console.error("ingest failed", { runId, error });
	}
	const record: RunRecord = {
		run_id: runId,
		started_at: now.toISOString(),
		finished_at: new Date().toISOString(),
		status: error === null ? "ok" : "error",
		oldest: range.oldest,
		newest: range.newest,
		...result,
		error,
	};
	try {
		await recordRun(creds, record, now);
	} catch (err) {
		console.error("recording the run failed", { runId, error: String(err) });
	}
	return record;
}

export async function run(env: Bindings, now: Date = new Date()): Promise<void> {
	const creds: Credentials = {
		intervalsApiKey: env.INTERVALS_API_KEY,
		serviceAccountKey: env.GCP_SERVICE_ACCOUNT_KEY,
		projectId: env.GCP_PROJECT_ID,
	};
	const record = await runRange(creds, windowRange(now), now);
	try {
		await pushGatus(
			env.GATUS_URL,
			env.GATUS_ENDPOINT_KEY,
			env.GATUS_TOKEN,
			{ clientId: env.CF_ACCESS_CLIENT_ID, clientSecret: env.CF_ACCESS_CLIENT_SECRET },
			{ success: record.status === "ok", error: record.error ?? undefined, durationMs: Date.now() - now.getTime() },
		);
	} catch (err) {
		console.error("Gatus push failed", { runId: record.run_id, error: String(err) });
	}
}

export default {
	async scheduled(_controller: ScheduledController, env: Bindings, ctx: ExecutionContext): Promise<void> {
		ctx.waitUntil(run(env));
	},
} satisfies ExportedHandler<Bindings>;
