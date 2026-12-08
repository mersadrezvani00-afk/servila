import { isIP } from "node:net";
import { domainToASCII } from "node:url";

export const restaurantDomainProofPath = "/api/menu-domain-proof";
export const restaurantDomainScopeHeader = "x-servila-menu-restaurant";

export function normalizeRestaurantHostname(value: string) {
  const host = value.trim().toLowerCase().replace(/\.$/, "");
  if (!host || /[\s/:@?#%\\]/u.test(host)) return undefined;
  const ascii = domainToASCII(host);
  const labels = ascii.split(".");
  if (ascii.length > 253 || labels.length < 2 || isIP(ascii) || !labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return undefined;
  return ascii;
}

export function restaurantHostnameFromHeader(host: string) {
  return normalizeRestaurantHostname(host.replace(/:\d+$/, ""));
}

function configuredHost(value?: string) {
  return value && URL.canParse(value) ? normalizeRestaurantHostname(new URL(value).hostname) : undefined;
}

export function platformRestaurantDomains() {
  return [process.env.APP_URL, process.env.AUTH_URL, process.env.NEXTAUTH_URL, process.env.STAFF_APP_URL]
    .flatMap(value => { const host = configuredHost(value); if (!host) return []; const bare = host.replace(/^www\./, ""); return [bare, `www.${bare}`]; });
}

export function restaurantDomainTarget() {
  return normalizeRestaurantHostname(process.env.MENU_DOMAIN_TARGET ?? "") ?? configuredHost(process.env.APP_URL) ?? configuredHost(process.env.AUTH_URL);
}

export function isReservedRestaurantHostname(hostname: string) {
  return [...platformRestaurantDomains(), restaurantDomainTarget(), "localhost"].some(host => host && (hostname === host || hostname.endsWith(`.${host}`)));
}

export function restaurantDomainDnsRecord(hostname: string, code: string) {
  return { host: `_servila-verification.${hostname}`, value: `servila-verification=${code}` };
}

export function restaurantDomainProofBody(id: string) {
  return `servila-menu-domain=${id}`;
}
