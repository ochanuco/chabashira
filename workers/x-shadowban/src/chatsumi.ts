import type { AccountFlags, Post, Report, Verdict } from "./types.ts";

export type ChatsumiConfig = { url: string; clientId: string; clientSecret: string };

/** checker は、判定サイトの側の不調（落ちている、X から取れなかった、混んでいる）で、待てば直る失敗か */
export type CheckResult = { ok: true; report: Report } | { ok: false; error: string; checker: boolean };

// chatsumi が判定サイトの側の不調として返す type。site_changed（画面や応答の変化）など、ほかは直すまで直らない
const CHECKER_ERROR_TYPES: ReadonlySet<string> = new Set(["network_error", "upstream_error", "rate_limited", "timeout"]);

// chatsumi は判定サイトの画面を操作するので 5〜10 秒かかる。chatsumi 側の制限時間（45 秒）より長く待つ
const TIMEOUT_MS = 60_000;

const VERDICTS: ReadonlySet<string> = new Set(["search_ok", "search_excluded", "quote_source_excluded", "error"]);
const FLAG_KEYS: (keyof AccountFlags)[] = [
	"notFound",
	"suspended",
	"protected",
	"noTweet",
	"searchSuggestionBan",
	"searchBan",
	"ghostBan",
	"replyDeboosting",
	"noReply",
];

export async function checkShadowban(config: ChatsumiConfig, screenName: string): Promise<CheckResult> {
	let res: Response;
	try {
		res = await fetch(new URL("/checkShadowban", config.url), {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"CF-Access-Client-Id": config.clientId,
				"CF-Access-Client-Secret": config.clientSecret,
			},
			body: JSON.stringify({ screenName }),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	} catch (err) {
		return { ok: false, error: `chatsumi unreachable: ${err instanceof Error ? err.message : String(err)}`, checker: false };
	}
	if (!res.ok) return { ok: false, error: `chatsumi returned ${res.status}`, checker: false };
	let body: unknown;
	try {
		body = await res.json();
	} catch {
		return { ok: false, error: "chatsumi returned non-JSON", checker: false };
	}
	return parseResponse(body);
}

export function parseResponse(body: unknown): CheckResult {
	if (!isObject(body)) return { ok: false, error: "unexpected chatsumi response", checker: false };
	if (body.ok !== true) {
		const error = isObject(body.error) ? body.error : {};
		const type = String(error.type ?? "unknown");
		return { ok: false, error: `${type}: ${String(error.message ?? "")}`, checker: CHECKER_ERROR_TYPES.has(type) };
	}
	const account = parseAccount(body.account);
	const posts = Array.isArray(body.posts) ? body.posts.map(parsePost) : null;
	if (typeof body.screenName !== "string" || !account || !posts || posts.some((p) => p === null)) {
		return { ok: false, error: "unexpected chatsumi response", checker: false };
	}
	return { ok: true, report: { screenName: body.screenName, account, posts: posts as Post[] } };
}

function parseAccount(value: unknown): AccountFlags | null {
	if (!isObject(value)) return null;
	const flags = {} as AccountFlags;
	for (const key of FLAG_KEYS) {
		const v = value[key];
		flags[key] = typeof v === "boolean" ? v : null;
	}
	return flags;
}

function parsePost(value: unknown): Post | null {
	if (!isObject(value) || typeof value.url !== "string" || typeof value.verdict !== "string") return null;
	return {
		id: typeof value.id === "string" ? value.id : null,
		url: value.url,
		type: typeof value.type === "string" ? value.type : null,
		pinned: value.pinned === true,
		verdict: (VERDICTS.has(value.verdict) ? value.verdict : "error") as Verdict,
		status: typeof value.status === "string" ? value.status : null,
		code: typeof value.code === "number" ? value.code : null,
	};
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
