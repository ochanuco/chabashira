import { afterEach, describe, expect, it, vi } from "vitest";
import { runQuery } from "../src/bigquery.ts";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("runQuery", () => {
	it("終わっていなければ結果を待ち、pageToken をたどって最初の列を返す", async () => {
		const urls: string[] = [];
		const responses = [
			{ jobComplete: false, jobReference: { jobId: "j1" } },
			{ jobComplete: true, rows: [{ f: [{ v: "a" }] }], pageToken: "p2" },
			{ jobComplete: true, rows: [{ f: [{ v: "b" }] }] },
		];
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: RequestInfo | URL) => {
				urls.push(String(input));
				return Response.json(responses.shift());
			}),
		);
		vi.useFakeTimers();
		const result = runQuery("t", "example-project", "example-location", "SELECT 1");
		await vi.runAllTimersAsync();

		expect(await result).toEqual(["a", "b"]);
		expect(urls[1]).toContain("/queries/j1?location=example-location");
		expect(urls[2]).toContain("pageToken=p2");
	});

	it("失敗したら状態とメッセージを投げる", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => new Response("denied", { status: 403 })));
		await expect(runQuery("t", "p", "l", "SELECT 1")).rejects.toThrow("403 denied");
	});
});
