import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from "jose";

export type AccessConfig = { teamDomain: string; aud: string };

const remoteKeys = new Map<string, JWTVerifyGetKey>();

function keysFor(teamDomain: string): JWTVerifyGetKey {
	let keys = remoteKeys.get(teamDomain);
	if (!keys) {
		keys = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
		remoteKeys.set(teamDomain, keys);
	}
	return keys;
}

export type AccessCaller = { serviceTokenClientId: string | null };

// 体の記録を返すので、Access の手前で設定が漏れても Worker で断る。aud が空なら何も通さない。
// 通したときは、service token の呼び出しならその Client ID（JWT の common_name）を返す
export async function verifyAccess(
	request: Request,
	config: AccessConfig,
	keys?: JWTVerifyGetKey,
): Promise<AccessCaller | null> {
	const token = request.headers.get("Cf-Access-Jwt-Assertion");
	if (!token || !config.aud || !config.teamDomain) return null;
	try {
		const { payload } = await jwtVerify(token, keys ?? keysFor(config.teamDomain), {
			algorithms: ["RS256"],
			issuer: `https://${config.teamDomain}`,
			audience: config.aud,
		});
		const commonName = payload.common_name;
		return { serviceTokenClientId: typeof commonName === "string" && commonName !== "" ? commonName : null };
	} catch {
		return null;
	}
}
