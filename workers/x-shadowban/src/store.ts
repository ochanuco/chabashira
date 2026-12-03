import type { ObservedPost, Previous, PreviousPost } from "./diff.ts";
import type { AccountFlags, Verdict } from "./types.ts";

export type Target = {
	screenName: string;
	discordUserId: string | null;
	lastAttemptAt: Date | null;
	observedAt: Date | null;
	newestPostedAt: Date | null;
};

const date = (value: unknown): Date | null => (typeof value === "string" ? new Date(value) : null);

export async function listTargets(db: D1Database): Promise<Target[]> {
	const { results } = await db
		.prepare(
			`SELECT t.screen_name, t.discord_user_id, t.last_attempt_at, a.observed_at, a.newest_posted_at
			 FROM targets AS t LEFT JOIN accounts AS a ON a.screen_name = t.screen_name
			 WHERE t.enabled = 1 ORDER BY t.screen_name`,
		)
		.all<Record<string, unknown>>();
	return results.map((r) => ({
		screenName: String(r.screen_name),
		discordUserId: typeof r.discord_user_id === "string" && r.discord_user_id !== "" ? r.discord_user_id : null,
		lastAttemptAt: date(r.last_attempt_at),
		observedAt: date(r.observed_at),
		newestPostedAt: date(r.newest_posted_at),
	}));
}

export async function markAttempt(db: D1Database, screenName: string, now: Date): Promise<void> {
	await db.prepare("UPDATE targets SET last_attempt_at = ? WHERE screen_name = ?").bind(now.toISOString(), screenName).run();
}

export async function loadPrevious(db: D1Database, screenName: string): Promise<Previous> {
	const account = await db
		.prepare("SELECT flags FROM accounts WHERE screen_name = ?")
		.bind(screenName)
		.first<{ flags: string }>();
	const { results } = await db
		.prepare("SELECT tweet_id, verdict, first_seen_at, changed_at FROM posts WHERE screen_name = ?")
		.bind(screenName)
		.all<{ tweet_id: string; verdict: string; first_seen_at: string; changed_at: string }>();
	const posts = new Map<string, PreviousPost>();
	for (const r of results) {
		posts.set(String(r.tweet_id), { verdict: r.verdict as Verdict, firstSeenAt: r.first_seen_at, changedAt: r.changed_at });
	}
	return { flags: account ? (JSON.parse(account.flags) as AccountFlags) : null, posts };
}

/** 今回の観測を、次の比較のために残す。1 つの batch にして、途中までだけ書かれた状態を作らない */
export async function saveObservation(
	db: D1Database,
	screenName: string,
	flags: AccountFlags,
	newestPostedAt: Date | null,
	observed: ObservedPost[],
	now: Date,
): Promise<void> {
	const nowIso = now.toISOString();
	const statements: D1PreparedStatement[] = [
		db
			.prepare(
				`INSERT INTO accounts (screen_name, flags, newest_posted_at, observed_at) VALUES (?, ?, ?, ?)
				 ON CONFLICT (screen_name) DO UPDATE SET flags = excluded.flags, newest_posted_at = excluded.newest_posted_at, observed_at = excluded.observed_at`,
			)
			.bind(screenName, JSON.stringify(flags), newestPostedAt?.toISOString() ?? null, nowIso),
		db.prepare("UPDATE targets SET last_attempt_at = ? WHERE screen_name = ?").bind(nowIso, screenName),
	];
	for (const p of observed) {
		statements.push(
			db
				.prepare(
					`INSERT INTO posts (screen_name, tweet_id, url, verdict, first_seen_at, changed_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)
					 ON CONFLICT (screen_name, tweet_id) DO UPDATE SET url = excluded.url, verdict = excluded.verdict, changed_at = excluded.changed_at, last_seen_at = excluded.last_seen_at`,
				)
				.bind(screenName, p.tweetId, p.url, p.verdict, p.firstSeenAt, p.changedAt, nowIso),
		);
	}
	await db.batch(statements);
}
