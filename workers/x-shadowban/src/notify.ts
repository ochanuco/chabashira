import type { AccountChange, PostChange } from "./diff.ts";
import { type AccountFlags, EXCLUDED, type Report, type Verdict } from "./types.ts";

const VERDICT_LABELS: Record<Verdict, string> = {
	search_ok: "検索OK",
	search_excluded: "検索除外",
	quote_source_excluded: "引用元除外",
	error: "エラー",
};

const FLAG_LABELS: Partial<Record<keyof AccountFlags, string>> = {
	searchSuggestionBan: "Search Suggestion Ban",
	searchBan: "Search Ban",
	ghostBan: "Ghost Ban",
	replyDeboosting: "Reply Deboosting",
	notFound: "アカウントが見つからない",
	suspended: "凍結",
	protected: "非公開",
};

function jst(date: Date): string {
	const d = new Date(date.getTime() + 9 * 3600_000);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function posted(at: Date | null): string {
	return at ? `（${jst(at)} の投稿）` : "";
}

function flag(value: boolean): string {
	return value ? "あり" : "なし";
}

/** 判定の変化を 1 通にまとめる。変化が無ければ null */
export function changeMessage(screenName: string, postChanges: PostChange[], accountChanges: AccountChange[]): string | null {
	if (postChanges.length === 0 && accountChanges.length === 0) return null;
	const lines = [`@${screenName} の判定が変わった`];
	for (const c of accountChanges) {
		lines.push(`${FLAG_LABELS[c.key] ?? c.key}: ${flag(c.from)} → ${flag(c.to)}`);
	}
	for (const c of postChanges) {
		if (c.kind === "changed") {
			lines.push(`${VERDICT_LABELS[c.from]} → ${VERDICT_LABELS[c.to]}${posted(c.postedAt)}`, c.url);
		} else {
			lines.push(`初めから${VERDICT_LABELS[c.verdict]}${posted(c.postedAt)}`, c.url);
		}
	}
	return lines.join("\n");
}

/** 初めての観測で送る要約。個々の変化の代わりに、いま検索除外のポストとアカウントの判定を並べる */
export function firstMessage(report: Report): string {
	const judged = report.posts.filter((p) => p.id && p.verdict !== "error");
	const excluded = judged.filter((p) => EXCLUDED.has(p.verdict));
	const lines = [`@${report.screenName} の見張りを始めた。直近 ${judged.length} 件のうち検索除外は ${excluded.length} 件`];
	const bans = Object.entries(FLAG_LABELS)
		.filter(([key]) => report.account[key as keyof AccountFlags] === true)
		.map(([, label]) => label);
	lines.push(bans.length > 0 ? `アカウント: ${bans.join("、")}` : "アカウント: BAN なし");
	for (const p of excluded) lines.push(`${VERDICT_LABELS[p.verdict]}: ${p.url}`);
	return lines.join("\n");
}

// Discord は 1 通 2000 文字まで
const MAX_CONTENT = 2000;

export async function postDiscord(webhookUrl: string, content: string): Promise<void> {
	const text = content.length > MAX_CONTENT ? `${content.slice(0, MAX_CONTENT - 1)}…` : content;
	// ポストのリンクのプレビューで長くなるので、埋め込みは出さない（flags 4）
	const res = await fetch(webhookUrl, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ content: text, flags: 4, allowed_mentions: { parse: [] } }),
	});
	if (!res.ok) throw new Error(`Discord webhook failed: ${res.status} ${await res.text()}`);
}
