import type { AccountChange, PostChange } from "./diff.ts";
import { postedAt } from "./snowflake.ts";
import { type AccountFlags, EXCLUDED, type Report, type Verdict } from "./types.ts";

export type Severity = "red" | "yellow" | "green";

export type DiscordEmbed = { title: string; description: string; color: number };

export type DiscordMessage = {
	content: string;
	embeds: DiscordEmbed[];
	allowed_mentions: { parse: never[]; users?: string[] };
};

export type Recipient = { screenName: string; discordUserId: string | null };

const ORDER: Severity[] = ["red", "yellow", "green"];

const STYLE: Record<Severity, { emoji: string; title: string; color: number }> = {
	red: { emoji: "🔴", title: "判定が悪くなった", color: 0xed4245 },
	yellow: { emoji: "🟡", title: "判定に注意", color: 0xfee75c },
	green: { emoji: "🟢", title: "判定が良くなった", color: 0x57f287 },
};

const VERDICT_LABELS: Record<Verdict, string> = {
	search_ok: "検索OK",
	search_excluded: "検索除外",
	quote_source_excluded: "引用元除外",
	error: "エラー",
};

// 悪さの順。引用元除外は引用元の問題で、自分のポストの検索除外より軽い
const VERDICT_RANK: Record<Verdict, number> = { search_ok: 0, quote_source_excluded: 1, search_excluded: 2, error: 0 };

const FLAG_LABELS: Partial<Record<keyof AccountFlags, string>> = {
	searchSuggestionBan: "Search Suggestion Ban",
	searchBan: "Search Ban",
	ghostBan: "Ghost Ban",
	replyDeboosting: "Reply Deboosting",
	notFound: "アカウントが見つからない",
	suspended: "凍結",
	protected: "非公開",
};

// 付いたら注意で済む判定。ほかは付いたら悪くなったとみなす
const MILD_FLAGS: ReadonlySet<keyof AccountFlags> = new Set(["protected"]);

// コードブロックの中ではリンクが押せないので、変化は「前 → 後」の地の文で書く
type Line = { severity: Severity; text: string };

function jst(date: Date): string {
	const d = new Date(date.getTime() + 9 * 3600_000);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function post(url: string, postedAt: Date | null): string {
	return postedAt ? `[${jst(postedAt)}](${url})` : url;
}

const flag = (value: boolean) => (value ? "あり" : "なし");

function postSeverity(from: Verdict, to: Verdict): Severity {
	if (VERDICT_RANK[to] > VERDICT_RANK[from]) return to === "search_excluded" ? "red" : "yellow";
	return to === "search_ok" ? "green" : "yellow";
}

function accountLine(c: AccountChange): Line {
	const label = FLAG_LABELS[c.key] ?? c.key;
	const severity: Severity = !c.to ? "green" : MILD_FLAGS.has(c.key) ? "yellow" : "red";
	return { severity, text: `${label}: ${flag(c.from)} → ${flag(c.to)}` };
}

function postLine(c: PostChange): Line {
	const target = post(c.url, c.postedAt);
	if (c.kind === "born_excluded") {
		return { severity: "yellow", text: `${VERDICT_LABELS[c.verdict]} ${target}` };
	}
	return { severity: postSeverity(c.from, c.to), text: `${VERDICT_LABELS[c.from]} → ${VERDICT_LABELS[c.to]} ${target}` };
}

// embed の description は 4096 文字まで
const MAX_DESCRIPTION = 4000;

// 切るときは行の境目で切る。リンクの途中で切ると壊れた書式が出る
function description(lines: Line[]): string {
	const kept: string[] = [];
	let length = 0;
	for (const [i, { text }] of lines.entries()) {
		const rest = `…ほか ${lines.length - i} 件`;
		if (length + text.length + 1 + rest.length > MAX_DESCRIPTION) return [...kept, rest].join("\n");
		kept.push(text);
		length += text.length + 1;
	}
	return kept.join("\n");
}

function message(to: Recipient, embeds: DiscordEmbed[], severity: Severity): DiscordMessage {
	const mention = to.discordUserId ? `<@${to.discordUserId}> ` : "";
	return {
		content: `${mention}ID: ${to.screenName} ${STYLE[severity].emoji}`,
		embeds,
		allowed_mentions: { parse: [], ...(to.discordUserId ? { users: [to.discordUserId] } : {}) },
	};
}

/** 判定の変化を色ごとの embed にまとめて 1 通にする。見出しの色はいちばん悪いもの。変化が無ければ null */
export function changeMessage(to: Recipient, postChanges: PostChange[], accountChanges: AccountChange[]): DiscordMessage | null {
	const lines = [...accountChanges.map(accountLine), ...postChanges.map(postLine)];
	if (lines.length === 0) return null;
	const present = ORDER.filter((s) => lines.some((l) => l.severity === s));
	const embeds = present.map((s) => ({
		title: STYLE[s].title,
		description: description(lines.filter((l) => l.severity === s)),
		color: STYLE[s].color,
	}));
	return message(to, embeds, present[0] as Severity);
}

/** 初めての観測で送る要約。いま付いている BAN と検索除外のポストを並べる */
export function firstMessage(to: Recipient, report: Report): DiscordMessage {
	const judged = report.posts.filter((p) => p.id && p.verdict !== "error");
	const excluded = judged.filter((p) => EXCLUDED.has(p.verdict));
	const flags = (Object.keys(FLAG_LABELS) as (keyof AccountFlags)[]).filter((key) => report.account[key] === true);
	const lines: Line[] = [
		...flags.map((key): Line => ({ severity: MILD_FLAGS.has(key) ? "yellow" : "red", text: `${FLAG_LABELS[key]}: あり` })),
		...excluded.map((p): Line => ({ severity: "yellow", text: `${VERDICT_LABELS[p.verdict]} ${post(p.url, p.id ? postedAt(p.id) : null)}` })),
	];
	const severity = ORDER.find((s) => lines.some((l) => l.severity === s)) ?? "green";
	const title = `見張りを始めた。直近 ${judged.length} 件のうち検索除外は ${excluded.length} 件`;
	const embed = {
		title,
		description: lines.length > 0 ? description(lines) : "BAN なし、検索除外なし",
		color: STYLE[severity].color,
	};
	return message(to, [embed], severity);
}

export async function postDiscord(webhookUrl: string, body: DiscordMessage): Promise<void> {
	const res = await fetch(webhookUrl, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	if (!res.ok) throw new Error(`Discord webhook failed: ${res.status} ${await res.text()}`);
}
