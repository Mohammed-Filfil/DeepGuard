import { ParsedDomainInfo, parseDomainDetails } from './domainUtils';
import { validateDomainOrUrl, validateHttpUrl } from './fileUtils';

export type DomainRelationship =
  | 'exact_match'
  | 'subdomain_of_official'
  | 'different_domain';

export interface BrandCheckEndpointInfo {
  asciiHostname: string;
  unicodeHostname: string;
  registrableDomain: string | null;
  registrableUnicode: string | null;
  subdomain: string;
  hasPunycode: boolean;
  isIp: boolean;
}

export interface BrandImpersonationResult {
  status: 'ok';
  relationship: DomainRelationship;
  relationshipLabel: string;
  relationshipSummary: string;
  candidate: BrandCheckEndpointInfo;
  official: BrandCheckEndpointInfo;
  editDistance: {
    registrableDistance: number | null;
    primaryLabelDistance: number | null;
    candidatePrimaryLabel: string | null;
    officialPrimaryLabel: string | null;
    similarSpelling: boolean;
    thresholdDescription: string;
  };
  brandTextInUnrelatedLocation: {
    detected: boolean;
    matchedTokens: string[];
    locations: Array<'hostname_subdomain' | 'registrable_domain' | 'path_or_query'>;
    note: string;
  };
  checkedAt: string;
}

export type BrandImpersonationOutcome =
  | BrandImpersonationResult
  | { status: 'error'; field: 'candidate' | 'official'; message: string };

/**
 * Standard Levenshtein edit distance between two strings.
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev = new Array<number>(b.length + 1);
  let curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        curr[j - 1] + 1,
        prev[j] + 1,
        prev[j - 1] + cost
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[b.length];
}

function getPrimaryDomainLabel(info: ParsedDomainInfo): string | null {
  if (!info.registrableDomain) return null;
  if (info.publicSuffix && info.registrableDomain.endsWith(`.${info.publicSuffix}`)) {
    const withoutSuffix = info.registrableDomain.slice(
      0,
      info.registrableDomain.length - info.publicSuffix.length - 1
    );
    return withoutSuffix || info.registrableDomain;
  }
  return info.registrableDomain.split('.')[0] || info.registrableDomain;
}

function toEndpointInfo(info: ParsedDomainInfo): BrandCheckEndpointInfo {
  return {
    asciiHostname: info.asciiHostname,
    unicodeHostname: info.unicodeHostname,
    registrableDomain: info.registrableDomain,
    registrableUnicode: info.registrableUnicode,
    subdomain: info.subdomain,
    hasPunycode: info.hasPunycode,
    isIp: info.isIp,
  };
}

/**
 * Compares a candidate URL against a user-supplied official domain locally using
 * URL parsing, tldts registrable domain extraction, Levenshtein edit distance,
 * and unrelated hostname/path brand-mention checks. Never visits either address.
 */
export function checkBrandImpersonationLocally(
  rawCandidateUrl: string,
  rawOfficialDomain: string
): BrandImpersonationOutcome {
  const urlValidation = validateHttpUrl(rawCandidateUrl);
  if (!urlValidation.valid || !urlValidation.parsed) {
    return {
      status: 'error',
      field: 'candidate',
      message:
        urlValidation.error ||
        'Enter a valid candidate URL above starting with http:// or https://.',
    };
  }

  const officialValidation = validateDomainOrUrl(rawOfficialDomain);
  if (!officialValidation.valid || !officialValidation.host) {
    return {
      status: 'error',
      field: 'official',
      message: officialValidation.error || 'Enter a valid official domain.',
    };
  }

  const candidateUrl = urlValidation.parsed;
  const candidateInfo = parseDomainDetails(candidateUrl.hostname);
  const officialInfo = parseDomainDetails(officialValidation.host);

  let relationship: DomainRelationship = 'different_domain';
  let relationshipLabel = 'Different Registrable Domain';
  let relationshipSummary = '';

  const candReg = candidateInfo.registrableDomain;
  const offReg = officialInfo.registrableDomain;

  if (candidateInfo.asciiHostname === officialInfo.asciiHostname) {
    relationship = 'exact_match';
    relationshipLabel = 'Exact Hostname Match';
    relationshipSummary = `The candidate hostname (${candidateInfo.asciiHostname}) matches the official domain you provided.`;
  } else if (candReg && offReg && candReg === offReg) {
    if (
      candidateInfo.asciiHostname.endsWith(`.${officialInfo.asciiHostname}`) ||
      candidateInfo.asciiHostname === offReg ||
      officialInfo.asciiHostname.endsWith(`.${candidateInfo.asciiHostname}`)
    ) {
      relationship = 'subdomain_of_official';
      relationshipLabel = 'Same Registrable Domain / Subdomain';
      relationshipSummary = `Both hostnames share the registrable domain "${offReg}" (${candidateInfo.asciiHostname} vs. ${officialInfo.asciiHostname}).`;
    } else {
      relationship = 'subdomain_of_official';
      relationshipLabel = 'Same Registrable Domain (Sibling Subdomain)';
      relationshipSummary = `Both hostnames belong to the same registrable domain "${offReg}", though under different subdomains.`;
    }
  } else {
    relationship = 'different_domain';
    relationshipLabel = 'Different Registrable Domain';
    if (candidateInfo.isIp) {
      relationshipSummary = `The candidate URL uses an IP address (${candidateInfo.asciiHostname}) instead of the official domain "${offReg || officialInfo.asciiHostname}".`;
    } else {
      relationshipSummary = `The candidate registrable domain (${candReg || candidateInfo.asciiHostname}) differs from the official registrable domain (${offReg || officialInfo.asciiHostname}).`;
    }
  }

  const candPrimary = getPrimaryDomainLabel(candidateInfo);
  const offPrimary = getPrimaryDomainLabel(officialInfo);

  const registrableDistance =
    candReg && offReg ? levenshteinDistance(candReg, offReg) : null;
  const primaryLabelDistance =
    candPrimary && offPrimary ? levenshteinDistance(candPrimary, offPrimary) : null;

  const isDifferentDomain = relationship === 'different_domain';
  const similarByPrimary =
    isDifferentDomain &&
    primaryLabelDistance !== null &&
    candPrimary !== null &&
    offPrimary !== null &&
    offPrimary.length >= 4 &&
    primaryLabelDistance > 0 &&
    primaryLabelDistance <= (offPrimary.length >= 7 ? 2 : 1);

  const similarByFullRegistrable =
    isDifferentDomain &&
    registrableDistance !== null &&
    candReg !== null &&
    offReg !== null &&
    offReg.length >= 6 &&
    registrableDistance > 0 &&
    registrableDistance <= 2;

  const similarSpelling = Boolean(similarByPrimary || similarByFullRegistrable);

  // Check if the official domain or primary brand label appears inside an unrelated host/path
  const locations: Array<'hostname_subdomain' | 'registrable_domain' | 'path_or_query'> = [];
  const matchedTokens: string[] = [];

  if (isDifferentDomain) {
    const tokensToCheck: string[] = [];
    if (offReg) tokensToCheck.push(offReg);
    if (offPrimary && offPrimary.length >= 3 && !tokensToCheck.includes(offPrimary)) {
      tokensToCheck.push(offPrimary);
    }

    const subdomainLower = candidateInfo.subdomain.toLowerCase();
    const registrableLower = (candReg || candidateInfo.asciiHostname).toLowerCase();
    const pathAndQueryLower = `${candidateUrl.pathname}${candidateUrl.search}`.toLowerCase();

    for (const token of tokensToCheck) {
      if (subdomainLower && subdomainLower.includes(token)) {
        if (!locations.includes('hostname_subdomain')) locations.push('hostname_subdomain');
        if (!matchedTokens.includes(token)) matchedTokens.push(token);
      }
      if (registrableLower.includes(token)) {
        if (!locations.includes('registrable_domain')) locations.push('registrable_domain');
        if (!matchedTokens.includes(token)) matchedTokens.push(token);
      }
      if (pathAndQueryLower.includes(token)) {
        if (!locations.includes('path_or_query')) locations.push('path_or_query');
        if (!matchedTokens.includes(token)) matchedTokens.push(token);
      }
    }
  }

  const brandTextDetected = locations.length > 0;
  const brandNote = brandTextDetected
    ? `Found official domain/brand text (${matchedTokens.join(', ')}) inside an unrelated ${locations
        .map((loc) =>
          loc === 'hostname_subdomain'
            ? 'subdomain'
            : loc === 'registrable_domain'
            ? 'registrable domain'
            : 'URL path/query'
        )
        .join(', ')}. This is an indicator for manual review, not proof of impersonation on its own (for example, legitimate partner or redirect parameters can mention another domain).`
    : isDifferentDomain
    ? 'The official domain or primary label was not found inside the candidate subdomain, registrable domain, or path/query.'
    : 'Candidate belongs to the same registrable domain as the user-supplied official domain.';

  return {
    status: 'ok',
    relationship,
    relationshipLabel,
    relationshipSummary,
    candidate: toEndpointInfo(candidateInfo),
    official: toEndpointInfo(officialInfo),
    editDistance: {
      registrableDistance,
      primaryLabelDistance,
      candidatePrimaryLabel: candPrimary,
      officialPrimaryLabel: offPrimary,
      similarSpelling,
      thresholdDescription:
        'Levenshtein edit distance on ASCII labels: primary label <= 1 edit (or <= 2 edits for labels >= 7 chars), or full registrable domain <= 2 edits.',
    },
    brandTextInUnrelatedLocation: {
      detected: brandTextDetected,
      matchedTokens,
      locations,
      note: brandNote,
    },
    checkedAt: new Date().toISOString(),
  };
}
