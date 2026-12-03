import { postedAt } from "./snowflake.ts";
import { type AccountFlags, EXCLUDED, type Report, type Verdict } from "./types.ts";

export type PreviousPost = { verdict: Verdict; firstSeenAt: string; changedAt: string };

export type Previous = {
	/** 前回のアカウントの判定。初めての観測なら null */
	flags: AccountFlags | null;
	posts: ReadonlyMap<string, PreviousPost>;
};

export type PostChange =
	| { kind: "changed"; tweetId: string; url: string; postedAt: Date | null; from: Verdict; to: Verdict }
	| { kind: "born_excluded"; tweetId: string; url: string; postedAt: Date | null; verdict: Verdict };

export type AccountChange = { key: keyof AccountFlags; from: boolean; to: boolean };

/** D1 に書く、ポストごとの今の判定 */
export type ObservedPost = {
	tweetId: string;
	url: string;
	verdict: Verdict;
	firstSeenAt: string;
	changedAt: string;
};

export type Diff = {
	first: boolean;
	postChanges: PostChange[];
	accountChanges: AccountChange[];
	observed: ObservedPost[];
	/** 固定ポストを除いた、いちばん新しいポストの投稿の時刻 */
	newestPostedAt: Date | null;
};

// 知らせるアカウントの判定。noTweet と noReply は判定の材料で、変わっても知らせない
export const NOTIFIED_FLAGS: (keyof AccountFlags)[] = [
	"searchSuggestionBan",
	"searchBan",
	"ghostBan",
	"replyDeboosting",
	"notFound",
	"suspended",
	"protected",
];

/**
 * 前回の判定と今回の観測を比べる。判定が error のポストと ID の無いポストは、取れなかったものとして扱い、前回の判定を残す。
 * 直近の窓から外れたポストは何もしない。初めての観測では個々の変化を出さない（呼ぶ側が要約を送る）
 */
export function diff(previous: Previous, report: Report, now: Date): Diff {
	const first = previous.flags === null;
	const nowIso = now.toISOString();
	const postChanges: PostChange[] = [];
	const observed: ObservedPost[] = [];
	let newestPostedAt: Date | null = null;

	for (const post of report.posts) {
		if (!post.id) continue;
		const at = postedAt(post.id);
		if (!post.pinned && at && (!newestPostedAt || at > newestPostedAt)) newestPostedAt = at;
		if (post.verdict === "error") continue;

		const before = previous.posts.get(post.id);
		if (!before) {
			if (!first && EXCLUDED.has(post.verdict)) {
				postChanges.push({ kind: "born_excluded", tweetId: post.id, url: post.url, postedAt: at, verdict: post.verdict });
			}
			observed.push({ tweetId: post.id, url: post.url, verdict: post.verdict, firstSeenAt: nowIso, changedAt: nowIso });
			continue;
		}
		const changed = before.verdict !== post.verdict;
		if (changed) {
			postChanges.push({ kind: "changed", tweetId: post.id, url: post.url, postedAt: at, from: before.verdict, to: post.verdict });
		}
		observed.push({
			tweetId: post.id,
			url: post.url,
			verdict: post.verdict,
			firstSeenAt: before.firstSeenAt,
			changedAt: changed ? nowIso : before.changedAt,
		});
	}

	const accountChanges: AccountChange[] = [];
	if (previous.flags) {
		for (const key of NOTIFIED_FLAGS) {
			const from = previous.flags[key];
			const to = report.account[key];
			if (from !== null && to !== null && from !== to) accountChanges.push({ key, from, to });
		}
	}

	return { first, postChanges, accountChanges, observed, newestPostedAt };
}
