import { runQuery } from "./bigquery.ts";
import { fetchGoogleAccessToken } from "./google.ts";
import { buildActivitiesMart, readActivitiesMart } from "./sql/activities.ts";
import { buildEnvironmentMart, readEnvironmentMart } from "./sql/environment.ts";
import { buildEventsMart, readEventsMart } from "./sql/events.ts";
import { buildMorningMart, readMorningMart } from "./sql/morning.ts";

export type MartConfig = { serviceAccountKey: string; projectId: string; location: string };

// D1 は 1 文に 100 個までしか値を束縛できない。morning は 1 行 2 個、activities と events は 3 個
const MORNING_ROWS_PER_INSERT = 50;
const THREE_COLUMN_ROWS_PER_INSERT = 33;

export async function rebuildMorningMart(config: MartConfig, now: Date): Promise<string[]> {
	const token = await fetchGoogleAccessToken(config.serviceAccountKey, now);
	await runQuery(token, config.projectId, config.location, buildMorningMart);
	return runQuery(token, config.projectId, config.location, readMorningMart);
}

export async function rebuildActivitiesMart(config: MartConfig, now: Date): Promise<string[]> {
	const token = await fetchGoogleAccessToken(config.serviceAccountKey, now);
	await runQuery(token, config.projectId, config.location, buildActivitiesMart);
	return runQuery(token, config.projectId, config.location, readActivitiesMart);
}

export async function rebuildEventsMart(config: MartConfig, now: Date): Promise<string[]> {
	const token = await fetchGoogleAccessToken(config.serviceAccountKey, now);
	await runQuery(token, config.projectId, config.location, buildEventsMart);
	return runQuery(token, config.projectId, config.location, readEventsMart);
}

export async function rebuildEnvironmentMart(config: MartConfig, now: Date): Promise<string[]> {
	const token = await fetchGoogleAccessToken(config.serviceAccountKey, now);
	await runQuery(token, config.projectId, config.location, buildEnvironmentMart);
	return runQuery(token, config.projectId, config.location, readEnvironmentMart);
}

function field(row: string, key: string): string {
	const value = (JSON.parse(row) as Record<string, unknown>)[key];
	if (typeof value !== "string") throw new Error(`mart row has no ${key}`);
	return value;
}

export function martDate(row: string): string {
	return field(row, "date");
}

// 消すのと入れるのを 1 つの batch にして、ページが空の表を読む時間を作らない
export async function copyToD1(db: D1Database, rows: string[], now: Date): Promise<void> {
	const statements: D1PreparedStatement[] = [db.prepare("DELETE FROM morning")];
	for (let i = 0; i < rows.length; i += MORNING_ROWS_PER_INSERT) {
		const chunk = rows.slice(i, i + MORNING_ROWS_PER_INSERT);
		statements.push(
			db
				.prepare(`INSERT INTO morning (date, row) VALUES ${chunk.map(() => "(?, ?)").join(", ")}`)
				.bind(...chunk.flatMap((row) => [martDate(row), row])),
		);
	}
	statements.push(setState(db, "copied_at", now.toISOString()));
	await db.batch(statements);
}

export async function copyActivitiesToD1(db: D1Database, rows: string[]): Promise<void> {
	const statements: D1PreparedStatement[] = [db.prepare("DELETE FROM activities")];
	for (let i = 0; i < rows.length; i += THREE_COLUMN_ROWS_PER_INSERT) {
		const chunk = rows.slice(i, i + THREE_COLUMN_ROWS_PER_INSERT);
		statements.push(
			db
				.prepare(`INSERT INTO activities (id, date, row) VALUES ${chunk.map(() => "(?, ?, ?)").join(", ")}`)
				.bind(...chunk.flatMap((row) => [field(row, "activity_id"), martDate(row), row])),
		);
	}
	await db.batch(statements);
}

export async function copyEventsToD1(db: D1Database, rows: string[]): Promise<void> {
	const statements: D1PreparedStatement[] = [db.prepare("DELETE FROM events")];
	for (let i = 0; i < rows.length; i += THREE_COLUMN_ROWS_PER_INSERT) {
		const chunk = rows.slice(i, i + THREE_COLUMN_ROWS_PER_INSERT);
		statements.push(
			db
				.prepare(`INSERT INTO events (date, kind, row) VALUES ${chunk.map(() => "(?, ?, ?)").join(", ")}`)
				.bind(...chunk.flatMap((row) => [martDate(row), field(row, "kind"), row])),
		);
	}
	await db.batch(statements);
}

export const ENVIRONMENT_COPIED_AT = "environment_copied_at";

// 1 行が 48 時間ぶんの点を持ち、D1 の 1 文の大きさの上限に近づくので、1 行ずつ入れる
export async function copyEnvironmentToD1(db: D1Database, rows: string[], now: Date): Promise<void> {
	await db.batch([
		db.prepare("DELETE FROM environment"),
		...rows.map((row) => db.prepare("INSERT INTO environment (area, row) VALUES (?, ?)").bind(field(row, "area"), row)),
		setState(db, ENVIRONMENT_COPIED_AT, now.toISOString()),
	]);
}

export function setState(db: D1Database, key: string, value: string): D1PreparedStatement {
	return db
		.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
		.bind(key, value);
}

export async function getState(db: D1Database, key: string): Promise<string | null> {
	return db.prepare("SELECT value FROM state WHERE key = ?").bind(key).first<string>("value");
}
