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

// 体の記録を返すので、Access の手前で設定が漏れても Worker で断る。aud が空なら何も通さない
export async function isAllowed(request: Request, config: AccessConfig, keys?: JWTVerifyGetKey): Promise<boolean> {
	const token = request.headers.get("Cf-Access-Jwt-Assertion");
	if (!token || !config.aud || !config.teamDomain) return false;
	try {
		await jwtVerify(token, keys ?? keysFor(config.teamDomain), {
			algorithms: ["RS256"],
			issuer: `https://${config.teamDomain}`,
			audience: config.aud,
		});
		return true;
	} catch {
		return false;
	}
}
