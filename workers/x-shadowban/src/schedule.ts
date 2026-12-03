export type ScheduleState = {
	/** 前回観測したか、試した時刻の遅いほう */
	lastAt: Date | null;
	newestPostedAt: Date | null;
};

const ACTIVE_INTERVAL_MS = 15 * 60_000;
const IDLE_INTERVAL_MS = 60 * 60_000;
// cron の起動は数十秒ずれるので、間隔ちょうどで来た回を逃さないよう少し早めに認める
const SLACK_MS = 2 * 60_000;

/** 最新のポストが投稿から activeWindowMs のうちは 15 分おき、ほかは 1 時間おきに観測する */
export function isDue(state: ScheduleState, now: Date, activeWindowMs: number): boolean {
	if (!state.lastAt) return true;
	const active = state.newestPostedAt !== null && now.getTime() - state.newestPostedAt.getTime() < activeWindowMs;
	const interval = active ? ACTIVE_INTERVAL_MS : IDLE_INTERVAL_MS;
	return now.getTime() - state.lastAt.getTime() >= interval - SLACK_MS;
}
