// X の ID は先頭の 41 ビットが 2010-11-04 からのミリ秒。投稿の時刻は ID から分かる
const TWITTER_EPOCH_MS = 1288834974657n;

export function postedAt(tweetId: string): Date | null {
	if (!/^\d+$/.test(tweetId)) return null;
	return new Date(Number((BigInt(tweetId) >> 22n) + TWITTER_EPOCH_MS));
}
