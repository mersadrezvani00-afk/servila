import "server-only";

import { Resolver } from "node:dns/promises";
import { request } from "node:https";
import { checkServerIdentity } from "node:tls";
import { restaurantDomainDnsRecord, restaurantDomainProofBody, restaurantDomainProofPath } from "./restaurant-domain";

const resolver = new Resolver({ timeout: 2500, tries: 2 });

async function addresses(hostname: string) {
  const results = await Promise.allSettled([resolver.resolve4(hostname), resolver.resolve6(hostname)]);
  return new Set(results.flatMap(result => result.status === "fulfilled" ? result.value : []));
}

function verifyHttps(address: string, hostname: string, proof: string) {
  return new Promise<boolean>(resolve => {
    const connection = request({
      hostname: address,
      servername: hostname,
      path: restaurantDomainProofPath,
      headers: { Host: hostname, Accept: "text/plain" },
      checkServerIdentity: (_server, certificate) => checkServerIdentity(hostname, certificate),
      agent: false,
      signal: AbortSignal.timeout(4000),
    }, response => {
      if (response.statusCode !== 200) {
        response.resume();
        resolve(false);
        return;
      }
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => {
        body += chunk;
        if (body.length > 256) { response.destroy(); resolve(false); }
      });
      response.on("end", () => resolve(body === proof));
      response.on("error", () => resolve(false));
    });
    connection.on("error", () => resolve(false));
    connection.end();
  });
}

export async function verifyRestaurantDomainDns(domain: { hostname: string; verificationCode: string }) {
  const record = restaurantDomainDnsRecord(domain.hostname, domain.verificationCode);
  const text = await resolver.resolveTxt(record.host).catch(() => []);
  return text.some(entry => entry.join("") === record.value);
}

export async function verifyRestaurantDomainHttps(domain: { id: string; hostname: string }, target: string) {
  const [destination, allowed] = await Promise.all([addresses(domain.hostname), addresses(target)]);
  if (!destination.size || [...destination].some(address => !allowed.has(address))) return false;
  const proof = restaurantDomainProofBody(domain.id);
  // Connect only to the configured ingress, with the customer's hostname as the TLS identity.
  const verified = await Promise.all([...destination].map(address => verifyHttps(address, domain.hostname, proof)));
  return verified.every(Boolean);
}
