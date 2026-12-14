// Worker が使う文だけを解する D1 の代わり。morning・activities・events・environment・state を Map で持つ
export class FakeD1 {
	morning = new Map<string, string>();
	activities = new Map<string, { date: string; row: string }>();
	events = new Map<string, { date: string; row: string }>();
	environment = new Map<string, string>();
	state = new Map<string, string>();
	batches = 0;

	prepare(sql: string) {
		return new FakeStatement(this, sql, []);
	}

	async batch(statements: FakeStatement[]) {
		this.batches++;
		const morning = new Map(this.morning);
		const activities = new Map(this.activities);
		const events = new Map(this.events);
		const environment = new Map(this.environment);
		const state = new Map(this.state);
		try {
			for (const s of statements) s.apply();
		} catch (err) {
			this.morning = morning;
			this.activities = activities;
			this.events = events;
			this.environment = environment;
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
		if (sql === "DELETE FROM activities") {
			this.db.activities.clear();
			return;
		}
		if (sql.startsWith("INSERT INTO activities")) {
			for (let i = 0; i < p.length; i += 3) this.db.activities.set(String(p[i]), { date: String(p[i + 1]), row: String(p[i + 2]) });
			return;
		}
		if (sql.startsWith("SELECT row FROM activities")) {
			return [...this.db.activities.entries()]
				.filter(([, a]) => a.date >= String(p[0]))
				.sort(([ia, a], [ib, b]) => a.date.localeCompare(b.date) || ia.localeCompare(ib))
				.map(([, a]) => ({ row: a.row }));
		}
		if (sql === "DELETE FROM events") {
			this.db.events.clear();
			return;
		}
		if (sql.startsWith("INSERT INTO events")) {
			for (let i = 0; i < p.length; i += 3) {
				const key = `${p[i]}|${p[i + 1]}`;
				if (this.db.events.has(key)) throw new Error("UNIQUE constraint failed: events.date, events.kind");
				this.db.events.set(key, { date: String(p[i]), row: String(p[i + 2]) });
			}
			return;
		}
		if (sql.startsWith("SELECT row FROM events")) {
			return [...this.db.events.entries()]
				.filter(([, e]) => e.date >= String(p[0]))
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([, e]) => ({ row: e.row }));
		}
		if (sql.startsWith("SELECT MAX(date) AS date FROM activities")) {
			const dates = [...this.db.activities.values()]
				.filter((a) => ["Ride", "VirtualRide"].includes(String((JSON.parse(a.row) as { type?: unknown }).type)))
				.map((a) => a.date)
				.sort();
			return dates.at(-1) ?? null;
		}
		if (sql === "DELETE FROM environment") {
			this.db.environment.clear();
			return;
		}
		if (sql.startsWith("INSERT INTO environment")) {
			if (this.db.environment.has(String(p[0]))) throw new Error("UNIQUE constraint failed: environment.area");
			this.db.environment.set(String(p[0]), String(p[1]));
			return;
		}
		if (sql === "SELECT row FROM environment ORDER BY area") {
			return [...this.db.environment.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => ({ row }));
		}
		if (sql.startsWith("INSERT INTO state")) {
			this.db.state.set(String(p[0]), String(p[1]));
			return;
		}
		if (sql.startsWith("SELECT value FROM state")) return this.db.state.get(String(p[0])) ?? null;
		if (sql === "SELECT row FROM morning WHERE date = ?") return this.db.morning.get(String(p[0])) ?? null;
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
