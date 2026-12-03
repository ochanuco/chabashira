// chatsumi の checkShadowban の応答の形（chatsumi の src/api.ts と合わせる）
export type Verdict = "search_ok" | "search_excluded" | "quote_source_excluded" | "error";

export type Post = {
	id: string | null;
	url: string;
	type: string | null;
	pinned: boolean;
	verdict: Verdict;
	status: string | null;
	code: number | null;
};

export type AccountFlags = {
	notFound: boolean | null;
	suspended: boolean | null;
	protected: boolean | null;
	noTweet: boolean | null;
	searchSuggestionBan: boolean | null;
	searchBan: boolean | null;
	ghostBan: boolean | null;
	replyDeboosting: boolean | null;
	noReply: boolean | null;
};

export type Report = { screenName: string; account: AccountFlags; posts: Post[] };

export const EXCLUDED: ReadonlySet<Verdict> = new Set(["search_excluded", "quote_source_excluded"]);
