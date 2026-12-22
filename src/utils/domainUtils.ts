import { parse as parseTld } from 'tldts';

export interface ParsedDomainInfo {
  asciiHostname: string;
  unicodeHostname: string;
  hasPunycode: boolean;
  punycodeLabels: string[];
  isIp: boolean;
  registrableDomain: string | null;
  registrableUnicode: string | null;
  publicSuffix: string | null;
  subdomain: string;
  subdomainLabels: string[];
}

const PUNYCODE_BASE = 36;
const PUNYCODE_TMIN = 1;
const PUNYCODE_TMAX = 26;
const PUNYCODE_SKEW = 38;
const PUNYCODE_DAMP = 700;
const PUNYCODE_INITIAL_BIAS = 72;
const PUNYCODE_INITIAL_N = 128;

function adaptBias(delta: number, numPoints: number, firstTime: boolean): number {
  let d = firstTime ? Math.floor(delta / PUNYCODE_DAMP) : delta >> 1;
  d += Math.floor(d / numPoints);
  let k = 0;
  while (d > ((PUNYCODE_BASE - PUNYCODE_TMIN) * PUNYCODE_TMAX) >> 1) {
    d = Math.floor(d / (PUNYCODE_BASE - PUNYCODE_TMIN));
    k += PUNYCODE_BASE;
  }
  return k + Math.floor(((PUNYCODE_BASE - PUNYCODE_TMIN + 1) * d) / (d + PUNYCODE_SKEW));
}

function decodeDigit(codePoint: number): number {
  if (codePoint >= 48 && codePoint <= 57) return codePoint - 22; // '0'-'9' -> 26..35
  if (codePoint >= 65 && codePoint <= 90) return codePoint - 65; // 'A'-'Z' -> 0..25
  if (codePoint >= 97 && codePoint <= 122) return codePoint - 97; // 'a'-'z' -> 0..25
  return PUNYCODE_BASE;
}

/**
 * Decodes a single RFC 3492 Punycode label (without the "xn--" prefix).
 * Returns null if the label is malformed.
 */
export function decodePunycodeLabel(encoded: string): string | null {
  const output: number[] = [];
  const basicEnd = encoded.lastIndexOf('-');
  let inputIdx = 0;

  if (basicEnd > 0) {
    for (let j = 0; j < basicEnd; j += 1) {
      const cp = encoded.charCodeAt(j);
      if (cp >= 0x80) return null;
      output.push(cp);
    }
    inputIdx = basicEnd + 1;
  } else if (basicEnd === 0) {
    inputIdx = 1;
  }

  let n = PUNYCODE_INITIAL_N;
  let i = 0;
  let bias = PUNYCODE_INITIAL_BIAS;

  while (inputIdx < encoded.length) {
    const oldi = i;
    let w = 1;
    let k = PUNYCODE_BASE;

    while (true) {
      if (inputIdx >= encoded.length) return null;
      const digit = decodeDigit(encoded.charCodeAt(inputIdx));
      inputIdx += 1;
      if (digit >= PUNYCODE_BASE) return null;
      if (digit > Math.floor((0x7fffffff - i) / w)) return null;
      i += digit * w;
      const t = k <= bias ? PUNYCODE_TMIN : k >= bias + PUNYCODE_TMAX ? PUNYCODE_TMAX : k - bias;
      if (digit < t) break;
      if (w > Math.floor(0x7fffffff / (PUNYCODE_BASE - t))) return null;
      w *= PUNYCODE_BASE - t;
      k += PUNYCODE_BASE;
    }

    const outLen = output.length + 1;
    bias = adaptBias(i - oldi, outLen, oldi === 0);
    if (Math.floor(i / outLen) > 0x7fffffff - n) return null;
    n += Math.floor(i / outLen);
    i %= outLen;

    if (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return null;
    output.splice(i, 0, n);
    i += 1;
  }

  try {
    return String.fromCodePoint(...output);
  } catch {
    return null;
  }
}

export function punycodeHostnameToUnicode(asciiHostname: string): string {
  if (!asciiHostname) return '';
  return asciiHostname
    .split('.')
    .map((label) => {
      const lower = label.toLowerCase();
      if (!lower.startsWith('xn--')) return lower;
      const decoded = decodePunycodeLabel(lower.slice(4));
      return decoded ?? lower;
    })
    .join('.');
}

export function parseDomainDetails(rawHostname: string): ParsedDomainInfo {
  const cleanHost = rawHostname.trim().toLowerCase().replace(/\.+$/, '');
  const unbracketed =
    cleanHost.startsWith('[') && cleanHost.endsWith(']')
      ? cleanHost.slice(1, -1)
      : cleanHost;

  const parsed = parseTld(unbracketed, { allowPrivateDomains: false });
  const labels = unbracketed.split('.').filter(Boolean);
  const punycodeLabels = labels.filter((label) => label.startsWith('xn--'));
  const isIp = Boolean(parsed.isIp) || cleanHost.startsWith('[');
  const unicodeHostname = isIp ? cleanHost : punycodeHostnameToUnicode(cleanHost);
  const registrableDomain = parsed.domain ? parsed.domain.toLowerCase() : null;
  const registrableUnicode = registrableDomain
    ? punycodeHostnameToUnicode(registrableDomain)
    : null;
  const subdomain = parsed.subdomain ? parsed.subdomain.toLowerCase() : '';
  const subdomainLabels = subdomain ? subdomain.split('.').filter(Boolean) : [];

  return {
    asciiHostname: cleanHost,
    unicodeHostname,
    hasPunycode: punycodeLabels.length > 0,
    punycodeLabels,
    isIp,
    registrableDomain,
    registrableUnicode,
    publicSuffix: parsed.publicSuffix ? parsed.publicSuffix.toLowerCase() : null,
    subdomain,
    subdomainLabels,
  };
}
