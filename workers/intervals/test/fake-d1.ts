// Worker が使う文だけを解する D1 の代わり。morning と state を Map で持つ
export class FakeD1 {
	morning = new Map<string, string>();
	state = new Map<string, string>();
	batches = 0;

	prepare(sql: string) {
		return new FakeStatement(this, sql, []);
	}

	async batch(statements: FakeStatement[]) {
		this.batches++;
		const morning = new Map(this.morning);
		const state = new Map(this.state);
		try {
			for (const s of statements) s.apply();
		} catch (err) {
			this.morning = morning;
			this.state = state;
			throw err;
		}
		return [];
	}
}

class FakeStatement {
	constructor(
		private db: FakeD1,
		private sql: string,
		private params: unknown[],
	) {}

	bind(...params: unknown[]) {
		return new FakeStatement(this.db, this.sql, params);
	}

	apply(): unknown {
		const sql = this.sql;
		const p = this.params;
		if (sql === "DELETE FROM morning") {
			this.db.morning.clear();
			return;
		}
		if (sql.startsWith("INSERT INTO morning")) {
			for (let i = 0; i < p.length; i += 2) this.db.morning.set(String(p[i]), String(p[i + 1]));
			return;
		}
		if (sql.startsWith("INSERT INTO state")) {
			this.db.state.set(String(p[0]), String(p[1]));
			return;
		}
		if (sql.startsWith("SELECT value FROM state")) return this.db.state.get(String(p[0])) ?? null;
		if (sql.startsWith("SELECT row FROM morning")) {
			return [...this.db.morning.entries()]
				.filter(([date]) => date >= String(p[0]))
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([, row]) => ({ row }));
		}
		throw new Error(`FakeD1: unexpected SQL ${sql}`);
	}

	async run() {
		this.apply();
		return { success: true };
	}

	async first<T>(_column?: string): Promise<T | null> {
		return (this.apply() as T) ?? null;
	}

	async all<T>() {
		return { results: this.apply() as T[] };
	}
}
