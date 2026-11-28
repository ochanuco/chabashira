import { runQuery } from "./bigquery.ts";
import { fetchGoogleAccessToken } from "./google.ts";
import { buildMorningMart, readMorningMart } from "./sql/morning.ts";

export type MartConfig = { serviceAccountKey: string; projectId: string; location: string };

// D1 は 1 文に 100 個までしか値を束縛できない。1 行 2 個なので 50 行ずつ
const ROWS_PER_INSERT = 50;

export async function rebuildMorningMart(config: MartConfig, now: Date): Promise<string[]> {
	const token = await fetchGoogleAccessToken(config.serviceAccountKey, now);
	await runQuery(token, config.projectId, config.location, buildMorningMart);
	return runQuery(token, config.projectId, config.location, readMorningMart);
}

export function martDate(row: string): string {
	const date = (JSON.parse(row) as { date?: unknown }).date;
	if (typeof date !== "string") throw new Error("mart row has no date");
	return date;
}

// 消すのと入れるのを 1 つの batch にして、ページが空の表を読む時間を作らない
export async function copyToD1(db: D1Database, rows: string[], now: Date): Promise<void> {
	const statements: D1PreparedStatement[] = [db.prepare("DELETE FROM morning")];
	for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
		const chunk = rows.slice(i, i + ROWS_PER_INSERT);
		statements.push(
			db
				.prepare(`INSERT INTO morning (date, row) VALUES ${chunk.map(() => "(?, ?)").join(", ")}`)
				.bind(...chunk.flatMap((row) => [martDate(row), row])),
		);
	}
	statements.push(setState(db, "copied_at", now.toISOString()));
	await db.batch(statements);
}

export function setState(db: D1Database, key: string, value: string): D1PreparedStatement {
	return db
		.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
		.bind(key, value);
}

export async function getState(db: D1Database, key: string): Promise<string | null> {
	return db.prepare("SELECT value FROM state WHERE key = ?").bind(key).first<string>("value");
}
