// athlete ID の 0 は、API key の持ち主を指す
const BASE_URL = "https://intervals.icu/api/v1/athlete/0";

export type DateRange = { oldest: string; newest: string };

export type Activity = { id: string | number; start_date?: string | null } & Record<string, unknown>;
export type Wellness = { id: string } & Record<string, unknown>;

async function getList<T>(apiKey: string, path: string, params: Record<string, string>): Promise<T[]> {
	const url = new URL(`${BASE_URL}/${path}`);
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
	const res = await fetch(url, {
		headers: { Authorization: `Basic ${btoa(`API_KEY:${apiKey}`)}`, Accept: "application/json" },
	});
	if (!res.ok) {
		throw new Error(`intervals.icu ${path} failed: ${res.status} ${(await res.text()).slice(0, 500)}`);
	}
	const body: unknown = await res.json();
	if (!Array.isArray(body)) throw new Error(`intervals.icu ${path} returned a non-array body`);
	return body as T[];
}

// activities の newest は日付だけだとその日の 0 時と読まれうるので、その日の終わりまでを渡す
export function fetchActivities(apiKey: string, range: DateRange): Promise<Activity[]> {
	return getList<Activity>(apiKey, "activities", { oldest: range.oldest, newest: `${range.newest}T23:59:59` });
}

export function fetchWellness(apiKey: string, range: DateRange): Promise<Wellness[]> {
	return getList<Wellness>(apiKey, "wellness", { oldest: range.oldest, newest: range.newest });
}
