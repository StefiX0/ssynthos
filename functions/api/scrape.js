/**
 * SYNTH OS v2.0 — Cloudflare Pages Function: /api/scrape
 * Server-side e-shop HTML fetcher for BOM AI extraction.
 *
 * Security controls:
 * - Strictly POST with JSON body { "url": "https://..." }
 * - Strict SSRF protection: HTTPS-only, standard port only, blocks localhost,
 *   local/internal domains, cloud metadata hosts, and private/reserved IPv4/IPv6 ranges.
 * - Manual redirect validation (max 3 hops), re-checking every redirect Location.
 * - 5 second request timeout and 1 MB body read cap.
 * - Strips scripts/styles/tags and returns clean plain text (~8,000 chars) + title + price hints.
 */

const FETCH_TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB safety cap
const MAX_TEXT_CHARS = 8000;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  '169.254.169.254'
]);

const BLOCKED_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.localdomain',
  '.home.arpa',
  '.lan',
  '.intranet',
  '.corp',
  '.private'
];

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function parseIPv4(host) {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isBlockedIPv4(octets) {
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8 current network
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true; // 192.88.99.0/24 6to4 relay
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
  return false;
}

function isIPv6Literal(host) {
  return host.includes(':');
}

function isBlockedIPv6(rawHost) {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === '::' || host === '::1') return true;
  if (/^0*:0*:0*:0*:0*:0*:0*:[01]$/.test(host)) return true;

  // IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (host.startsWith('::ffff:')) {
    const tail = host.slice(7);
    const v4 = parseIPv4(tail);
    if (v4) return isBlockedIPv4(v4);
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      return isBlockedIPv4([(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255]);
    }
    return true;
  }

  // Unique local (fc00::/7 -> fc.. / fd..), link-local (fe80::/10 -> fe8..feb), multicast (ff..), doc (2001:db8::)
  if (/^(fc|fd|fe[89ab]|ff)/.test(host)) return true;
  if (host.startsWith('2001:db8:') || host.startsWith('2001:0db8:')) return true;
  if (host.startsWith('64:ff9b:')) return true; // NAT64 well-known prefix
  return false;
}

export function validatePublicHttpsUrl(rawInput) {
  if (typeof rawInput !== 'string') {
    return { valid: false, reason: 'URL musí být textový řetězec.' };
  }

  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, reason: 'Neplatná délka URL adresy.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Neplatný formát URL adresy.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Povoleny jsou výhradně veřejné https:// adresy.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URL nesmí obsahovat přihlašovací údaje.' };
  }

  if (parsed.port && parsed.port !== '443') {
    return { valid: false, reason: 'Povolen je pouze standardní HTTPS port (443).' };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) {
    return { valid: false, reason: 'Chybí doména v URL adrese.' };
  }

  // Reject pure numeric/hex/octal obfuscated IP encodings (e.g. 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return { valid: false, reason: 'Přímé číselné IP adresy nejsou povoleny.' };
  }

  if (BLOCKED_HOSTNAMES.has(host)) {
    return { valid: false, reason: 'Přístup na lokální nebo interní adresu je zablokován.' };
  }

  for (const suffix of BLOCKED_SUFFIXES) {
    if (host.endsWith(suffix)) {
      return { valid: false, reason: 'Přístup na interní doménu je zablokován.' };
    }
  }

  if (isIPv6Literal(host)) {
    if (isBlockedIPv6(host)) {
      return { valid: false, reason: 'Privátní nebo lokální IPv6 adresa je zablokována.' };
    }
    return { valid: false, reason: 'Použij veřejnou doménu místo přímé IPv6 adresy.' };
  }

  const ipv4 = parseIPv4(host);
  if (ipv4) {
    if (isBlockedIPv4(ipv4)) {
      return { valid: false, reason: 'Privátní nebo lokální IPv4 adresa je zablokována.' };
    }
    return { valid: false, reason: 'Použij veřejnou doménu e-shopu místo přímé IP adresy.' };
  }

  // Require a valid public multi-label domain with alphabetic TLD (blocks single-label intranet hosts)
  const labels = host.split('.');
  if (labels.length < 2) {
    return { valid: false, reason: 'Zadej platnou veřejnou doménu.' };
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,24}$|^xn--[a-z0-9-]{2,59}$/.test(tld)) {
    return { valid: false, reason: 'Doména nemá platnou veřejnou koncovku.' };
  }

  return { valid: true, url: parsed.toString() };
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 31 && code < 0x10ffff ? String.fromCodePoint(code) : ' ';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 31 && code < 0x10ffff ? String.fromCodePoint(code) : ' ';
    });
}

function extractPriceHints(html) {
  const hints = [];

  // Extract OpenGraph / product meta tags (title, price, currency)
  const metaRe = /<meta\b[^>]*>/gi;
  let m;
  while ((m = metaRe.exec(html)) !== null && hints.length < 10) {
    const tag = m[0];
    const propMatch = tag.match(/(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i);
    const contentMatch = tag.match(/content\s*=\s*["']([^"']+)["']/i);
    if (!propMatch || !contentMatch) continue;
    const key = propMatch[1].toLowerCase();
    if (
      key.includes('price') ||
      key.includes('currency') ||
      key === 'og:title' ||
      key === 'description'
    ) {
      const val = decodeHtmlEntities(contentMatch[1]).replace(/\s+/g, ' ').trim();
      if (val) hints.push(`${key}: ${val.slice(0, 240)}`);
    }
  }

  // Extract compact JSON-LD Product / Offer snippets before stripping <script>
  const ldRe = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  while ((m = ldRe.exec(html)) !== null && hints.length < 14) {
    const rawJson = m[1].trim();
    if (!rawJson || rawJson.length > 40000) continue;
    try {
      const parsed = JSON.parse(rawJson);
      const nodes = Array.isArray(parsed)
        ? parsed
        : parsed['@graph'] && Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const typeStr = String(node['@type'] || '').toLowerCase();
        if (typeStr.includes('product') || node.offers) {
          const name = node.name ? String(node.name).slice(0, 200) : '';
          const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const price = offers?.price ?? offers?.lowPrice ?? '';
          const currency = offers?.priceCurrency ?? '';
          const summary = [
            name ? `product: ${name}` : '',
            price !== '' ? `offer_price: ${price} ${currency}`.trim() : ''
          ]
            .filter(Boolean)
            .join(' | ');
          if (summary) hints.push(summary);
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  return hints;
}

export function extractCleanContent(html) {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim().slice(0, 240)
    : '';

  const hints = extractPriceHints(html);

  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|br|section|article|td|th)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const bodyText = decodeHtmlEntities(stripped)
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

  const headerBlock = hints.length > 0 ? `[META]\n${hints.join('\n')}\n[/META]\n` : '';
  const remainingBudget = Math.max(1000, MAX_TEXT_CHARS - headerBlock.length);
  const text = (headerBlock + bodyText.slice(0, remainingBudget)).slice(0, MAX_TEXT_CHARS);

  return { title, text };
}

async function readTextWithLimit(response, maxBytes) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const fallback = await response.text();
    return fallback.slice(0, maxBytes);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let totalBytes = 0;
  let output = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        const overflow = totalBytes - maxBytes;
        const keep = value.subarray(0, Math.max(0, value.byteLength - overflow));
        output += decoder.decode(keep, { stream: false });
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
        break;
      }
      output += decoder.decode(value, { stream: true });
    }
    output += decoder.decode();
  } finally {
    reader.releaseLock();
  }

  return output;
}

async function fetchWithSafeRedirects(initialUrl) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  let currentUrl = initialUrl;

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; SynthOS-BOM-Scraper/2.0; +https://github.com/StefiX0/stef-s-synth)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.1',
          'Accept-Language': 'cs-CZ,cs;q=0.9,en;q=0.8'
        }
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error('Server vrátil neplatné přesměrování.');
        }
        if (hop === MAX_REDIRECTS) {
          throw new Error('Příliš mnoho přesměrování na cílové stránce.');
        }

        const resolved = new URL(location, currentUrl).toString();
        const check = validatePublicHttpsUrl(resolved);
        if (!check.valid) {
          throw new Error(`Přesměrování zablokováno: ${check.reason}`);
        }
        currentUrl = check.url;
        continue;
      }

      if (!response.ok) {
        throw new Error(`Cílová stránka vrátila chybu HTTP ${response.status}.`);
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (
        contentType &&
        !contentType.includes('text/html') &&
        !contentType.includes('application/xhtml+xml') &&
        !contentType.includes('text/plain')
      ) {
        throw new Error('Cílová adresa nevrací čitelnou HTML stránku.');
      }

      const html = await readTextWithLimit(response, MAX_BODY_BYTES);
      return { finalUrl: currentUrl, html };
    }

    throw new Error('Nepodařilo se načíst cílovou stránku.');
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('Vypršel 5s časový limit při načítání stránky.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function onRequestPost(context) {
  let body;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Neplatné JSON tělo požadavku.' }, 400);
  }

  const check = validatePublicHttpsUrl(body?.url);
  if (!check.valid) {
    return jsonResponse({ ok: false, error: check.reason }, 400);
  }

  try {
    const { finalUrl, html } = await fetchWithSafeRedirects(check.url);
    const { title, text } = extractCleanContent(html);

    if (!title && !text) {
      return jsonResponse(
        { ok: false, error: 'Ze stránky se nepodařilo získat žádný textový obsah.' },
        422
      );
    }

    return jsonResponse({
      ok: true,
      url: finalUrl,
      title,
      text
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err?.message || 'Nepodařilo se stáhnout obsah stránky.' },
      502
    );
  }
}

export async function onRequest(context) {
  if (context.request.method === 'POST') {
    return onRequestPost(context);
  }
  return jsonResponse({ ok: false, error: 'Povolena je pouze metoda POST.' }, 405);
}
