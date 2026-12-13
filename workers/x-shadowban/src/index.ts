import { insertRows, runQuery } from "./bigquery.ts";
import { checkShadowban } from "./chatsumi.ts";
import { diff } from "./diff.ts";
import { pushGatus } from "./gatus.ts";
import { fetchGoogleAccessToken } from "./google.ts";
import { changeMessage, firstMessage, postDiscord } from "./notify.ts";
import { isDue } from "./schedule.ts";
import { buildAccountVerdictChanges, buildPostVerdictChanges } from "./sql/marts.ts";
import { listTargets, loadPrevious, markAttempt, saveObservation, type Target } from "./store.ts";

export type Bindings = {
	DB: D1Database;
	GCP_PROJECT_ID: string;
	BQ_LOCATION: string;
	ACTIVE_WINDOW_MINUTES: string;
	GCP_SERVICE_ACCOUNT_KEY: string;
	CHATSUMI_URL: string;
	CF_ACCESS_CLIENT_ID: string;
	CF_ACCESS_CLIENT_SECRET: string;
	DISCORD_WEBHOOK_URL: string;
	GATUS_URL: string;
	GATUS_ENDPOINT_KEY: string;
	GATUS_CHECKER_ENDPOINT_KEY: string;
	GATUS_TOKEN: string;
	GATUS_ACCESS_CLIENT_ID: string;
	GATUS_ACCESS_CLIENT_SECRET: string;
};

const RAW_DATASET = "x_shadowban_raw";
const OPS_DATASET = "x_shadowban_ops";
// 作り直しを取りこぼした日も、毎日この時刻（JST）の回で作り直す
const DAILY_REBUILD_HOUR_JST = 4;

export type RunRecord = {
	run_id: string;
	started_at: string;
	finished_at: string;
	screen_name: string;
	status: "ok" | "error";
	posts: number | null;
	changes: number | null;
	error: string | null;
};

/** checker は、失敗が判定サイトの側の不調によるものか */
export type ObserveResult = { record: RunRecord; rebuild: boolean; checker: boolean };

export async function run(env: Bindings, now: Date): Promise<ObserveResult[]> {
	const activeWindowMs = Number(env.ACTIVE_WINDOW_MINUTES) * 60_000;
	const results: ObserveResult[] = [];
	for (const target of await listTargets(env.DB)) {
		if (!isDue({ lastAt: latest(target), newestPostedAt: target.newestPostedAt }, now, activeWindowMs)) continue;
		results.push(await observe(env, target, now));
	}
	const jstHour = (now.getUTCHours() + 9) % 24;
	const daily = jstHour === DAILY_REBUILD_HOUR_JST && now.getUTCMinutes() < 15;
	const failed = (checker: boolean) =>
		results.flatMap((r) => (r.record.error === null || r.checker !== checker ? [] : [`${r.record.screen_name}: ${r.record.error}`]));
	const errors = failed(false);
	const checkerErrors = failed(true);
	if (daily || results.some((r) => r.rebuild)) {
		try {
			await rebuildMarts(env, now);
		} catch (err) {
			console.error("mart rebuild failed", err);
			errors.push(`mart: ${err instanceof Error ? err.message : String(err)}`);
		}
	}
	// 観測した回だけ送る。間隔が来ずに何もしなかった回は送らず、Gatus の heartbeat が途切れで止まったことを拾う
	// 判定サイトの側の不調は待てば直ることが多いので別の endpoint に送り、続いたときだけ知らせる（Gatus の failure-threshold）
	if (results.length > 0) {
		await report(env, env.GATUS_ENDPOINT_KEY, now, errors);
		await report(env, env.GATUS_CHECKER_ENDPOINT_KEY, now, checkerErrors);
	}
	return results;
}

async function report(env: Bindings, key: string, now: Date, errors: string[]): Promise<void> {
	try {
		await pushGatus(
			env.GATUS_URL,
			key,
			env.GATUS_TOKEN,
			{ clientId: env.GATUS_ACCESS_CLIENT_ID, clientSecret: env.GATUS_ACCESS_CLIENT_SECRET },
			{ success: errors.length === 0, error: errors.join("; ") || undefined, durationMs: Date.now() - now.getTime() },
		);
	} catch (err) {
		console.error("Gatus push failed", key, err);
	}
}

function latest(target: Target): Date | null {
	const times = [target.lastAttemptAt, target.observedAt].filter((d): d is Date => d !== null);
	return times.length === 0 ? null : new Date(Math.max(...times.map((d) => d.getTime())));
}

/**
 * 1 つのアカウントを観測する。raw に書いてから比べて知らせ、最後に D1 の前回の判定を書き換える。
 * 途中で失敗したら D1 は前のままなので、次の回で同じ変化をもう一度知らせる（知らせ損ねるより重なるほうを選ぶ）
 */
export async function observe(env: Bindings, target: Target, now: Date): Promise<ObserveResult> {
	const { screenName } = target;
	const runId = crypto.randomUUID();
	const record: RunRecord = {
		run_id: runId,
		started_at: now.toISOString(),
		finished_at: now.toISOString(),
		screen_name: screenName,
		status: "error",
		posts: null,
		changes: null,
		error: null,
	};
	let rebuild = false;
	let checker = false;
	let token: string | null = null;
	const accessToken = async () => (token ??= await fetchGoogleAccessToken(env.GCP_SERVICE_ACCOUNT_KEY, now));

	try {
		const result = await checkShadowban(
			{ url: env.CHATSUMI_URL, clientId: env.CF_ACCESS_CLIENT_ID, clientSecret: env.CF_ACCESS_CLIENT_SECRET },
			screenName,
		);
		if (!result.ok) {
			checker = result.checker;
			throw new Error(result.error);
		}
		const report = result.report;

		await insertRows(await accessToken(), env.GCP_PROJECT_ID, RAW_DATASET, "observations", [
			{
				insertId: runId,
				json: { observed_at: now.toISOString(), screen_name: screenName, item: JSON.stringify(report), run_id: runId },
			},
		]);

		const d = diff(await loadPrevious(env.DB, screenName), report, now);
		const message = d.first ? firstMessage(target, report) : changeMessage(target, d.postChanges, d.accountChanges);
		if (message) await postDiscord(env.DISCORD_WEBHOOK_URL, message);
		await saveObservation(env.DB, screenName, report.account, d.newestPostedAt, d.observed, now);

		record.status = "ok";
		record.posts = report.posts.length;
		record.changes = d.postChanges.length + d.accountChanges.length;
		rebuild = d.first || record.changes > 0;
	} catch (err) {
		record.error = err instanceof Error ? err.message : String(err);
		console.error("observe failed", record.error);
		// 失敗した回も試した時刻を残し、判定サイトを 15 分おきに叩き続けないようにする
		await markAttempt(env.DB, screenName, now).catch((e: unknown) => console.error("markAttempt failed", e));
	}

	record.finished_at = new Date().toISOString();
	try {
		await insertRows(await accessToken(), env.GCP_PROJECT_ID, OPS_DATASET, "runs", [{ insertId: runId, json: record }]);
	} catch (err) {
		console.error("recording run failed", err);
	}
	return { record, rebuild, checker };
}

export async function rebuildMarts(env: Bindings, now: Date): Promise<void> {
	const token = await fetchGoogleAccessToken(env.GCP_SERVICE_ACCOUNT_KEY, now);
	await runQuery(token, env.GCP_PROJECT_ID, env.BQ_LOCATION, buildPostVerdictChanges);
	await runQuery(token, env.GCP_PROJECT_ID, env.BQ_LOCATION, buildAccountVerdictChanges);
}

export default {
	async scheduled(controller: ScheduledController, env: Bindings): Promise<void> {
		await run(env, new Date(controller.scheduledTime));
	},
} satisfies ExportedHandler<Bindings>;
