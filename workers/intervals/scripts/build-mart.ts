// mart を BigQuery で作り直し、読み返した行数と日付の範囲を出す。D1 には書かない。SA の権限と SQL を手元で確かめるのに使う。
// 使い方（repo のルートで）:
//   op run --env-file=.github/deploy/worker.env.op -- node workers/intervals/scripts/build-mart.ts
import { martDate, rebuildMorningMart } from "../src/mart.ts";

const serviceAccountKey = process.env.GCP_SERVICE_ACCOUNT_KEY ?? "";
if (!serviceAccountKey) {
	console.error("GCP_SERVICE_ACCOUNT_KEY が要る（op run で渡す）");
	process.exit(1);
}

const rows = await rebuildMorningMart({ serviceAccountKey, projectId: "chanuco", location: "asia-northeast1" }, new Date());
const dates = rows.map(martDate);
console.log(`lifelog_mart.morning: ${rows.length} 行 ${dates[0] ?? "-"} 〜 ${dates.at(-1) ?? "-"}`);
