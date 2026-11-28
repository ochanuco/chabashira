// 過去の分を 1 年ずつ取る。Worker と同じ書き方で raw に入れ、年ごとに runs に 1 行書く。
// 使い方（repo のルートで）:
//   op run --env-file=.github/deploy/worker.env.op -- node workers/intervals/scripts/backfill.ts <最初の年>
import { type Credentials, jstDate, runRange } from "../src/index.ts";

const firstYear = Number(process.argv[2]);
if (!Number.isInteger(firstYear)) {
	console.error("usage: node workers/intervals/scripts/backfill.ts <最初の年>");
	process.exit(2);
}

const creds: Credentials = {
	intervalsApiKey: process.env.INTERVALS_API_KEY ?? "",
	serviceAccountKey: process.env.GCP_SERVICE_ACCOUNT_KEY ?? "",
	projectId: "chanuco",
};
if (!creds.intervalsApiKey || !creds.serviceAccountKey) {
	console.error("INTERVALS_API_KEY と GCP_SERVICE_ACCOUNT_KEY が要る（op run で渡す）");
	process.exit(1);
}

const today = jstDate(new Date());
const lastYear = Number(today.slice(0, 4));
let failed = false;
for (let year = firstYear; year <= lastYear; year++) {
	const range = { oldest: `${year}-01-01`, newest: year === lastYear ? today : `${year}-12-31` };
	const record = await runRange(creds, range);
	console.log(`${year}: ${record.status} activities=${record.activities} wellness=${record.wellness}${record.error ? ` ${record.error}` : ""}`);
	if (record.status !== "ok") failed = true;
}
process.exit(failed ? 1 : 0);
