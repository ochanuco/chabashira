import type { AccountFlags, Post, Report, Verdict } from "../src/types.ts";

// 投稿の時刻から、X と同じ形の ID を作る
export function tweetId(postedAt: string, seq = 0): string {
	return String(((BigInt(Date.parse(postedAt)) - 1288834974657n) << 22n) + BigInt(seq));
}

export const cleanAccount: AccountFlags = {
	notFound: false,
	suspended: false,
	protected: false,
	noTweet: false,
	searchSuggestionBan: false,
	searchBan: false,
	ghostBan: false,
	replyDeboosting: false,
	noReply: false,
};

export function post(id: string, verdict: Verdict, extra: Partial<Post> = {}): Post {
	return {
		id,
		url: `https://x.com/example_user/status/${id}`,
		type: "POST",
		pinned: false,
		verdict,
		status: null,
		code: null,
		...extra,
	};
}

export function report(posts: Post[], account: Partial<AccountFlags> = {}): Report {
	return { screenName: "example_user", account: { ...cleanAccount, ...account }, posts };
}
