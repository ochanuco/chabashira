import { type InsertRow, insertRows } from "./bigquery.ts";
import { pushGatus } from "./gatus.ts";
import { fetchGoogleAccessToken } from "./google.ts";
import { type DateRange, type Activity, fetchActivities, fetchWellness, type Wellness } from "./intervals.ts";
import type { JWTVerifyGetKey } from "jose";
import { type AccessConfig, verifyAccess } from "./access.ts";
import {
	copyActivitiesToD1,
	copyAirToD1,
	copyEventsToD1,
	AIR_COPIED_AT,
	copyToD1,
	getState,
	type MartConfig,
	rebuildActivitiesMart,
	rebuildAirMart,
	rebuildEventsMart,
	rebuildMorningMart,
	setState,
} from "./mart.ts";
import { handleMcp } from "./mcp.ts";
import { morningMessage, postDiscord } from "./notify.ts";
import { AIR_PAGE } from "./air-page.ts";
import { MORNING_PAGE } from "./page.ts";
import { WATCH_DAYS, watchBody } from "./watch.ts";

export type Bindings = {
	GCP_PROJECT_ID: string;
	BQ_LOCATION: string;
	ACCESS_TEAM_DOMAIN: string;
	ACCESS_AUD: string;
	DB: D1Database;
	GATUS_URL: string;
	GATUS_ENDPOINT_KEY: string;
	INTERVALS_API_KEY: string;
	GCP_SERVICE_ACCOUNT_KEY: string;
	GATUS_TOKEN: string;
	CF_ACCESS_CLIENT_ID: string;
	CF_ACCESS_CLIENT_SECRET: string;
	MORNING_URL: string;
	DISCORD_WEBHOOK_URL: string;
	WATCH_ACCESS_CLIENT_ID: string;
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

async function writeRaw(
	creds: Credentials,
	runId: string,
	now: Date,
	activities: Activity[],
	wellness: Wellness[],
): Promise<IngestResult> {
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

export async function ingestRange(creds: Credentials, runId: string, range: DateRange, now: Date): Promise<IngestResult> {
	const [activities, wellness] = await Promise.all([
		fetchActivities(creds.intervalsApiKey, range),
		fetchWellness(creds.intervalsApiKey, range),
	]);
	return writeRaw(creds, runId, now, activities, wellness);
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

function credentials(env: Bindings): Credentials {
	return { intervalsApiKey: env.INTERVALS_API_KEY, serviceAccountKey: env.GCP_SERVICE_ACCOUNT_KEY, projectId: env.GCP_PROJECT_ID };
}

function martConfig(env: Bindings): MartConfig {
	return { serviceAccountKey: env.GCP_SERVICE_ACCOUNT_KEY, projectId: env.GCP_PROJECT_ID, location: env.BQ_LOCATION };
}

async function refreshMart(env: Bindings, now: Date): Promise<void> {
	await copyToD1(env.DB, await rebuildMorningMart(martConfig(env), now), now);
}

// 運動とできごとの mart は朝の見回り（Discord に送る前）では作らない。こちらが落ちても朝の体調は届く
async function refreshActivities(env: Bindings, now: Date): Promise<void> {
	await copyActivitiesToD1(env.DB, await rebuildActivitiesMart(martConfig(env), now));
}

// morning と activities の mart から作るので、その 2 つの後に作る
async function refreshEvents(env: Bindings, now: Date): Promise<void> {
	await copyEventsToD1(env.DB, await rebuildEventsMart(martConfig(env), now));
}

// 12 時: 直近 14 日を取り直し、mart を作り直して D1 に写す。結果を Gatus に送る
export async function run(env: Bindings, now: Date = new Date()): Promise<void> {
	const record = await runRange(credentials(env), windowRange(now), now);
	let error = record.error;
	if (error === null) {
		const errors: string[] = [];
		for (const [name, refresh] of [
			["mart", refreshMart],
			["activities", refreshActivities],
			["events", refreshEvents],
		] as const) {
			try {
				await refresh(env, now);
			} catch (err) {
				errors.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
				console.error(`${name} refresh failed`, { runId: record.run_id, error: errors.at(-1) });
			}
		}
		if (errors.length > 0) error = errors.join("; ");
	}
	try {
		await pushGatus(
			env.GATUS_URL,
			env.GATUS_ENDPOINT_KEY,
			env.GATUS_TOKEN,
			{ clientId: env.CF_ACCESS_CLIENT_ID, clientSecret: env.CF_ACCESS_CLIENT_SECRET },
			{ success: error === null, error: error ?? undefined, durationMs: Date.now() - now.getTime() },
		);
	} catch (err) {
		console.error("Gatus push failed", { runId: record.run_id, error: String(err) });
	}
}

export const MORNING_READY = "morning_ready";

export function isMorningComplete(w: Wellness | undefined): boolean {
	return w !== undefined && [w.hrv, w.restingHR, w.sleepSecs].every((v) => typeof v === "number");
}

export type PollResult = "already" | "waiting" | "ready" | "incomplete";

// 5〜11 時の 10 分ごと: 今朝の HRV・安静時心拍・睡眠時間がそろったら、その日だけ raw に書き、mart を作り直して D1 に写し、Discord に送る。
// そろうまでは何も書かない。済んだ印は送った後に付けるので、途中で落ちたら次の回がやり直す
export async function pollMorning(env: Bindings, now: Date = new Date()): Promise<PollResult> {
	const today = jstDate(now);
	if ((await getState(env.DB, MORNING_READY)) === today) {
		await refillSleepTimes(env, today, now);
		return "already";
	}

	const creds = credentials(env);
	const wellness = await fetchWellness(creds.intervalsApiKey, { oldest: today, newest: today });
	const todays = wellness.find((w) => w.id === today);
	if (!isMorningComplete(todays)) return "waiting";

	await ingestToday(env, creds, todays as Wellness, now);
	await notifyMorning(env, today, false);
	await setState(env.DB, MORNING_READY, today).run();
	return "ready";
}

// 11 時: そろわないまま見回りが終わった日は、届いた分だけで mart を作り直して送る。何も届いていなくても送る（時計を着けずに寝た日が分かる）
export async function finishMorning(env: Bindings, now: Date = new Date()): Promise<PollResult> {
	const today = jstDate(now);
	if ((await getState(env.DB, MORNING_READY)) === today) {
		await refillSleepTimes(env, today, now);
		return "already";
	}

	const creds = credentials(env);
	const wellness = await fetchWellness(creds.intervalsApiKey, { oldest: today, newest: today });
	const todays = wellness.find((w) => w.id === today);
	if (todays && [todays.hrv, todays.restingHR, todays.sleepSecs].some((v) => typeof v === "number")) {
		await ingestToday(env, creds, todays, now);
	}
	await notifyMorning(env, today, true);
	await setState(env.DB, MORNING_READY, today).run();
	return "incomplete";
}

// 13〜23 時の毎時: 時計の同期が遅れて昼過ぎに届いた睡眠や HRV を拾う。今日の行に欠けた値が intervals.icu に届いていれば、今日の分を書き直す。
// Discord には送らない（11 時に送った後なので）
export async function lateMorning(env: Bindings, now: Date = new Date()): Promise<"complete" | "waiting" | "filled"> {
	const today = jstDate(now);
	const stored = await env.DB.prepare("SELECT row FROM morning WHERE date = ?").bind(today).first<string>("row");
	const row = stored === null ? {} : (JSON.parse(stored) as Record<string, unknown>);
	// intervals.icu の名前と mart の列名の組
	const missing = (
		[
			["hrv", "hrv"],
			["restingHR", "resting_hr"],
			["sleepSecs", "sleep_secs"],
		] as const
	)
		.filter(([, column]) => typeof row[column] !== "number")
		.map(([key]) => key);
	if (missing.length === 0) {
		await refillSleepTimes(env, today, now);
		return "complete";
	}

	const creds = credentials(env);
	const wellness = await fetchWellness(creds.intervalsApiKey, { oldest: today, newest: today });
	const todays = wellness.find((w) => w.id === today);
	if (!todays || !missing.some((key) => typeof todays[key] === "number")) return "waiting";

	await ingestToday(env, creds, todays, now);
	return "filled";
}

// 入眠と起床の時刻は Home Assistant から intervals.icu の数字より遅れて届くことがあるので、送った後も届くまで mart を作り直す
async function refillSleepTimes(env: Bindings, today: string, now: Date): Promise<void> {
	const row = await env.DB.prepare("SELECT row FROM morning WHERE date = ?").bind(today).first<string>("row");
	if (row === null) return;
	const parsed = JSON.parse(row) as Record<string, unknown>;
	if (typeof parsed.sleep_secs !== "number" || parsed.sleep_start != null) return;
	await refreshMart(env, now);
}

async function notifyMorning(env: Bindings, today: string, incomplete: boolean): Promise<void> {
	const { results } = await env.DB.prepare("SELECT row FROM morning WHERE date >= ? ORDER BY date").bind(today).all<{ row: string }>();
	const row = results.map((r) => JSON.parse(r.row) as Record<string, unknown>).find((r) => r.date === today);
	await postDiscord(env.DISCORD_WEBHOOK_URL, morningMessage(today, row, env.MORNING_URL, incomplete));
}

async function ingestToday(env: Bindings, creds: Credentials, todays: Wellness, now: Date): Promise<void> {
	const today = jstDate(now);
	const runId = crypto.randomUUID();
	const result = await writeRaw(creds, runId, now, [], [todays]);
	await recordRun(
		creds,
		{
			run_id: runId,
			started_at: now.toISOString(),
			finished_at: new Date().toISOString(),
			status: "ok",
			oldest: today,
			newest: today,
			...result,
			error: null,
		},
		now,
	);
	await refreshMart(env, now);
}

export function jstHour(time: number): number {
	return new Date(time + JST_OFFSET_MS).getUTCHours();
}

// wrangler.jsonc の crons のうち、家の空気の mart を作り直すもの。ほかの cron と同じ分にも動くので、時刻ではなく cron の式で見分ける
export const AIR_CRON = "*/15 * * * *";

// 失敗しても朝の体調と 14 日の取り直しには響かせない。次の回がやり直す
export async function refreshAir(env: Bindings, now: Date = new Date()): Promise<void> {
	try {
		await copyAirToD1(env.DB, await rebuildAirMart(martConfig(env), now), now);
	} catch (err) {
		console.error("air refresh failed", { error: err instanceof Error ? err.message : String(err) });
	}
}

export async function scheduled(scheduledTime: number, env: Bindings, cron?: string): Promise<void> {
	if (cron === AIR_CRON) {
		await refreshAir(env, new Date(scheduledTime));
		return;
	}
	const now = new Date(scheduledTime);
	const hour = jstHour(scheduledTime);
	if (hour >= 5 && hour < 11) {
		const result = await pollMorning(env, now);
		console.log("morning poll", { result });
		return;
	}
	if (hour === 11) {
		const result = await finishMorning(env, now);
		console.log("morning finish", { result });
		return;
	}
	if (hour >= 13) {
		const result = await lateMorning(env, now);
		console.log("late morning", { result });
		return;
	}
	await run(env, now);
}

const API_DAYS_MAX = 400;

export async function handleFetch(
	request: Request,
	env: Bindings,
	now: Date = new Date(),
	keys?: JWTVerifyGetKey,
): Promise<Response> {
	const access: AccessConfig = { teamDomain: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD };
	const caller = await verifyAccess(request, access, keys);
	if (!caller) return new Response("forbidden", { status: 403 });

	const url = new URL(request.url);
	// 時計の token は設定に入れて Garmin のサーバーを通るので、/watch のほかは読ませない
	if (
		env.WATCH_ACCESS_CLIENT_ID &&
		caller.serviceTokenClientId === env.WATCH_ACCESS_CLIENT_ID &&
		url.pathname !== "/watch"
	) {
		return new Response("forbidden", { status: 403 });
	}
	if (url.pathname === "/mcp") {
		return handleMcp(request, { db: env.DB, today: jstDate(now), since: (days) => jstDate(now, -(days - 1)) });
	}
	if (request.method !== "GET") return new Response("method not allowed", { status: 405 });
	if (url.pathname === "/") return Response.redirect(new URL("/view/morning", url).toString(), 302);
	if (url.pathname === "/view/morning") {
		return new Response(MORNING_PAGE, {
			headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
		});
	}
	if (url.pathname === "/view/air") {
		return new Response(AIR_PAGE, {
			headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
		});
	}
	if (url.pathname === "/api/air") {
		const { results } = await env.DB.prepare("SELECT row FROM air ORDER BY area").all<{ row: string }>();
		return Response.json(
			{
				copied_at: await getState(env.DB, AIR_COPIED_AT),
				areas: results.map((r) => JSON.parse(r.row) as unknown),
			},
			{ headers: { "Cache-Control": "no-store" } },
		);
	}
	if (url.pathname === "/api/morning") {
		const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 90, 1), API_DAYS_MAX);
		const today = jstDate(now);
		const since = jstDate(now, -(days - 1));
		const { results } = await env.DB.prepare("SELECT row FROM morning WHERE date >= ? ORDER BY date")
			.bind(since)
			.all<{ row: string }>();
		return Response.json(
			{
				today,
				copied_at: await getState(env.DB, "copied_at"),
				rows: results.map((r) => JSON.parse(r.row) as unknown),
			},
			{ headers: { "Cache-Control": "no-store" } },
		);
	}
	if (url.pathname === "/watch") {
		// 基準の帯は今日の行にまだ無いことがあるので、前の数日まで読んでおく
		const { results } = await env.DB.prepare("SELECT row FROM morning WHERE date >= ? ORDER BY date")
			.bind(jstDate(now, -(WATCH_DAYS + 6)))
			.all<{ row: string }>();
		const rows = results.map((r) => JSON.parse(r.row) as { date: string } & Record<string, unknown>);
		return Response.json(watchBody(rows, jstDate(now)), { headers: { "Cache-Control": "no-store" } });
	}
	return new Response("not found", { status: 404 });
}

export default {
	async scheduled(controller: ScheduledController, env: Bindings): Promise<void> {
		await scheduled(controller.scheduledTime, env, controller.cron);
	},
	async fetch(request: Request, env: Bindings): Promise<Response> {
		return handleFetch(request, env);
	},
} satisfies ExportedHandler<Bindings>;
