import { daysBetween, describe, type EventRow } from "./events.ts";
import { getState } from "./mart.ts";

// 新しい順。相手が求めた版を知っていればそれで、知らなければ先頭の版で答える
export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

const SERVER_INFO = { name: "lifelog", version: "1.0.0" };

const INSTRUCTIONS =
	"owner 本人の体の記録（朝の体調、運動、ふだんと違った日のできごと）を読む。値は intervals.icu（Garmin）と Home Assistant から毎日取り込んだもの。日付と時刻は JST。最近の様子をつかむなら events から読む。";

export const DAYS_MAX = 400;

export type McpContext = { db: D1Database; today: string; since: (days: number) => string };

type Tool = {
	name: string;
	title: string;
	description: string;
	inputSchema: Record<string, unknown>;
	run: (args: Record<string, unknown>, context: McpContext) => Promise<Record<string, unknown>>;
};

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const days = (fallback: number) => ({
	type: "integer",
	minimum: 1,
	maximum: DAYS_MAX,
	description: `今日から遡る日数（今日を含む）。省くと ${fallback}`,
});

class InvalidArguments extends Error {}

function readDays(args: Record<string, unknown>, fallback: number): number {
	const value = args.days ?? fallback;
	if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > DAYS_MAX) {
		throw new InvalidArguments(`days は 1〜${DAYS_MAX} の整数`);
	}
	return value;
}

function readTypes(args: Record<string, unknown>): string[] | null {
	if (args.types === undefined) return null;
	if (!Array.isArray(args.types) || !args.types.every((t) => typeof t === "string")) {
		throw new InvalidArguments("types は文字列の配列");
	}
	return args.types;
}

const rows = (results: { row: string }[]) => results.map((r) => JSON.parse(r.row) as unknown);

export const TOOLS: Tool[] = [
	{
		name: "morning",
		title: "朝の体調を読む",
		description:
			"1 日 1 行の朝の体調。hrv（ms）、resting_hr（bpm）、sleep_secs（秒）、sleep_start・sleep_end（入眠と起床、UTC の日時）、ctl・atl（intervals.icu のフィットネスと疲労）、weight（kg）。hrv・resting_hr・sleep_secs には _avg7（今日を含む 7 日の平均）、_avg28・_sd28（今日を含まない 28 日の平均と標準偏差）が付く。_avg28 ± _sd28 の外なら、ふだんより高い・低いと読む。記録の無い日は行が無い。",
		inputSchema: { type: "object", properties: { days: days(14) }, additionalProperties: false },
		run: async (args, context) => {
			const since = context.since(readDays(args, 14));
			const { results } = await context.db
				.prepare("SELECT row FROM morning WHERE date >= ? ORDER BY date")
				.bind(since)
				.all<{ row: string }>();
			return { today: context.today, copied_at: await getState(context.db, "copied_at"), rows: rows(results) };
		},
	},
	{
		name: "activities",
		title: "運動の記録を読む",
		description:
			"運動の 1 件 1 行、古い順。type（Ride、VirtualRide、Run、WeightTraining など）、trainer（室内）、date・start_local（JST）、moving_secs・elapsed_secs、distance_m、elevation_gain_m、avg_watts・np_watts・ftp、intensity（IF）、training_load（TSS）、avg_hr・max_hr、avg_cadence、calories、decoupling（%）。測っていない値は null。",
		inputSchema: {
			type: "object",
			properties: {
				days: days(60),
				types: { type: "array", items: { type: "string" }, description: "この type だけに絞る。省くとすべて" },
			},
			additionalProperties: false,
		},
		run: async (args, context) => {
			const since = context.since(readDays(args, 60));
			const types = readTypes(args);
			const { results } = await context.db
				.prepare("SELECT row FROM activities WHERE date >= ? ORDER BY date, id")
				.bind(since)
				.all<{ row: string }>();
			const all = rows(results) as { type?: unknown }[];
			return {
				today: context.today,
				activities: types === null ? all : all.filter((a) => typeof a.type === "string" && types.includes(a.type)),
			};
		},
	},
	{
		name: "events",
		title: "ふだんと違った日のできごとを読む",
		description:
			"ふだんと違った日の 1 日 1 種類 1 行、古い順。kind は late_sleep（入眠がふだんより遅い）、short_sleep、hrv_low、resting_hr_high（いずれも朝の通知と同じく 28 日の平均 ± 標準偏差の外）、few_steps（3000 歩未満）、many_steps（10000 歩以上）、ride（乗った日）。text はそのまま話に使える 1 文、streak は同じ種類が続いた日数。何も無い日は行が無い。last_ride は最後に乗った日、days_since_ride は今日までの日数（記録が無ければ null）。",
		inputSchema: { type: "object", properties: { days: days(7) }, additionalProperties: false },
		run: async (args, context) => {
			const since = context.since(readDays(args, 7));
			const { results } = await context.db
				.prepare("SELECT row FROM events WHERE date >= ? ORDER BY date, kind")
				.bind(since)
				.all<{ row: string }>();
			const lastRide = await context.db
				.prepare("SELECT MAX(date) AS date FROM activities WHERE json_extract(row, '$.type') IN ('Ride', 'VirtualRide')")
				.first<string | null>("date");
			return {
				today: context.today,
				last_ride: lastRide ?? null,
				days_since_ride: lastRide ? daysBetween(lastRide, context.today) : null,
				events: (rows(results) as EventRow[]).map((e) => ({ ...e, text: describe(e) })),
			};
		},
	},
];

type RpcError = { code: number; message: string };
type Outcome = { result: unknown } | { error: RpcError };

async function callTool(params: Record<string, unknown>, context: McpContext): Promise<Outcome> {
	const tool = TOOLS.find((t) => t.name === params.name);
	if (!tool) return { error: { code: -32602, message: `知らない道具: ${String(params.name)}` } };
	const args = params.arguments ?? {};
	if (typeof args !== "object" || args === null || Array.isArray(args)) {
		return { error: { code: -32602, message: "arguments が object ではない" } };
	}
	const toolResult = (structured: Record<string, unknown>, isError: boolean) => ({
		result: {
			content: [{ type: "text", text: JSON.stringify(structured) }],
			structuredContent: structured,
			...(isError ? { isError: true } : {}),
		},
	});
	try {
		return toolResult(await tool.run(args as Record<string, unknown>, context), false);
	} catch (e) {
		if (!(e instanceof InvalidArguments)) throw e;
		return toolResult({ error: "invalid_input", message: e.message }, true);
	}
}

async function dispatch(method: string, params: Record<string, unknown>, context: McpContext): Promise<Outcome> {
	switch (method) {
		case "initialize": {
			const requested = params.protocolVersion;
			const version = typeof requested === "string" && PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0];
			return {
				result: {
					protocolVersion: version,
					capabilities: { tools: { listChanged: false } },
					serverInfo: SERVER_INFO,
					instructions: INSTRUCTIONS,
				},
			};
		}
		case "ping":
			return { result: {} };
		case "tools/list":
			return {
				result: { tools: TOOLS.map(({ run: _, ...tool }) => ({ ...tool, annotations: READ })) },
			};
		case "tools/call":
			return callTool(params, context);
	}
	return { error: { code: -32601, message: `知らないメソッド: ${method}` } };
}

const rpcError = (id: string | number | null, error: RpcError, status = 200) =>
	Response.json({ jsonrpc: "2.0", id, error }, { status });

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// MCP の Streamable HTTP を、状態を持たない形で受ける。サーバーから送りたいものが無いので、SSE の流れもセッションも持たない
export async function handleMcp(request: Request, context: McpContext): Promise<Response> {
	if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
	// Access を通っていても、ブラウザから別のサイト経由で叩かれないよう Origin を見る
	const origin = request.headers.get("origin");
	if (origin !== null && URL.parse(origin)?.host !== new URL(request.url).host) {
		return rpcError(null, { code: -32600, message: "Origin が違う" }, 403);
	}
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return rpcError(null, { code: -32700, message: "JSON として読めない" }, 400);
	}
	if (
		!isRecord(body) ||
		body.jsonrpc !== "2.0" ||
		(body.id !== undefined && body.id !== null && typeof body.id !== "string" && typeof body.id !== "number") ||
		(body.method !== undefined && typeof body.method !== "string") ||
		(body.params !== undefined && !isRecord(body.params))
	) {
		return rpcError(null, { code: -32600, message: "JSON-RPC 2.0 のメッセージではない" }, 400);
	}
	const id = body.id as string | number | null | undefined;
	const method = body.method as string | undefined;
	// 通知と、こちらが出していない要求への応答は、受け取ったとだけ返す
	if (id === undefined || id === null || method === undefined) return new Response(null, { status: 202 });
	const outcome = await dispatch(method, (body.params as Record<string, unknown> | undefined) ?? {}, context);
	return "error" in outcome ? rpcError(id, outcome.error) : Response.json({ jsonrpc: "2.0", id, result: outcome.result });
}
