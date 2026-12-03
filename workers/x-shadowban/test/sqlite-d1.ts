import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

// migrations をそのまま流した SQLite で D1 の代わりをする。Worker が使う prepare・bind・first・all・run・batch だけを持つ
export function createTestD1(): D1Database {
	const db = new DatabaseSync(":memory:");
	const dir = join(import.meta.dirname, "..", "migrations");
	for (const file of readdirSync(dir).sort()) db.exec(readFileSync(join(dir, file), "utf8"));

	const statement = (sql: string, params: SQLInputValue[]) => ({
		bind: (...values: unknown[]) => statement(sql, values as SQLInputValue[]),
		first: async () => db.prepare(sql).get(...params) ?? null,
		all: async () => ({ results: db.prepare(sql).all(...params) }),
		run: async () => {
			db.prepare(sql).run(...params);
			return { success: true };
		},
		exec: () => db.prepare(sql).run(...params),
	});

	return {
		prepare: (sql: string) => statement(sql, []),
		batch: async (statements: ReturnType<typeof statement>[]) => {
			db.exec("BEGIN");
			try {
				for (const s of statements) s.exec();
				db.exec("COMMIT");
			} catch (err) {
				db.exec("ROLLBACK");
				throw err;
			}
			return [];
		},
	} as unknown as D1Database;
}
