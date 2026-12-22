import { parseDomainDetails } from './domainUtils';
import { validateHttpUrl } from './fileUtils';

export const SUBDOMAIN_DEPTH_THRESHOLD = 3;
export const LONG_URL_LENGTH_THRESHOLD = 100;

export interface UrlStructureRuleResult {
  id:
    | 'ip_host'
    | 'embedded_credentials'
    | 'non_https_scheme'
    | 'punycode_labels'
    | 'excessive_subdomains'
    | 'long_url';
  label: string;
  triggered: boolean;
  threshold: string;
  observed: string;
  explanation: string;
}

export interface UrlStructureAnalysisResult {
  status: 'ok';
  normalizedUrlLength: number;
  rawUrlLength: number;
  scheme: string;
  asciiHostname: string;
  unicodeHostname: string;
  registrableDomain: string | null;
  publicSuffix: string | null;
  subdomain: string;
  subdomainDepth: number;
  isIpHost: boolean;
  triggeredCount: number;
  rules: UrlStructureRuleResult[];
  inspectedAt: string;
}

export type UrlStructureAnalysisOutcome =
  | UrlStructureAnalysisResult
  | { status: 'error'; message: string };

/**
 * Analyzes structural URL indicators locally using the URL API and tldts public suffix parser.
 * Never visits the URL, resolves DNS, or follows redirects.
 */
export function analyzeUrlStructureLocally(rawInput: string): UrlStructureAnalysisOutcome {
  const validation = validateHttpUrl(rawInput);
  if (!validation.valid || !validation.parsed) {
    return {
      status: 'error',
      message: validation.error || 'Please enter a valid http:// or https:// URL.',
    };
  }

  const parsed = validation.parsed;
  const trimmedLength = rawInput.trim().length;
  const domainInfo = parseDomainDetails(parsed.hostname);

  const hasEmbeddedCredentials = parsed.username !== '' || parsed.password !== '';
  const isNonHttps = parsed.protocol === 'http:';
  const hasExcessiveSubdomains =
    !domainInfo.isIp &&
    domainInfo.registrableDomain !== null &&
    domainInfo.subdomainLabels.length >= SUBDOMAIN_DEPTH_THRESHOLD;
  const isLongUrl = trimmedLength > LONG_URL_LENGTH_THRESHOLD;

  const rules: UrlStructureRuleResult[] = [
    {
      id: 'ip_host',
      label: 'IP-Address Host',
      triggered: domainInfo.isIp,
      threshold: 'Host is an IPv4 or IPv6 literal instead of a domain name',
      observed: domainInfo.isIp ? domainInfo.asciiHostname : 'Domain hostname',
      explanation: domainInfo.isIp
        ? 'The URL uses a raw IP address instead of a registered domain name, which can obscure the destination identity.'
        : 'The URL specifies a domain hostname rather than a raw IP address.',
    },
    {
      id: 'embedded_credentials',
      label: 'Embedded Credentials (@ Userinfo)',
      triggered: hasEmbeddedCredentials,
      threshold: 'Non-empty username or password component before @ in URL authority',
      observed: hasEmbeddedCredentials
        ? `Present (username ${parsed.username ? 'provided' : 'empty'}, password ${parsed.password ? 'provided' : 'empty'})`
        : 'None',
      explanation: hasEmbeddedCredentials
        ? 'The URL includes userinfo before "@", a pattern sometimes used to make an earlier domain look like the actual host.'
        : 'No embedded username or password segment was found.',
    },
    {
      id: 'non_https_scheme',
      label: 'Non-HTTPS Scheme',
      triggered: isNonHttps,
      threshold: 'Scheme is http:// rather than https://',
      observed: parsed.protocol.replace(':', '').toUpperCase(),
      explanation: isNonHttps
        ? 'The URL uses unencrypted HTTP instead of HTTPS. Legitimate local or legacy links may still use HTTP, so review in context.'
        : 'The URL specifies HTTPS.',
    },
    {
      id: 'punycode_labels',
      label: 'Punycode (IDN) Labels',
      triggered: domainInfo.hasPunycode,
      threshold: 'Any hostname label starting with "xn--"',
      observed: domainInfo.hasPunycode
        ? `${domainInfo.punycodeLabels.join(', ')} (Unicode: ${domainInfo.unicodeHostname})`
        : 'None',
      explanation: domainInfo.hasPunycode
        ? 'The hostname uses Punycode (xn--) to represent internationalized Unicode characters. Legitimate non-ASCII domains also use Punycode, while some lookalike links use it to mimic Latin text.'
        : 'No Punycode (xn--) labels were found in the hostname.',
    },
    {
      id: 'excessive_subdomains',
      label: 'Excessive Subdomain Depth',
      triggered: hasExcessiveSubdomains,
      threshold: `>= ${SUBDOMAIN_DEPTH_THRESHOLD} subdomain labels before the registrable domain (parsed via tldts)`,
      observed: domainInfo.isIp
        ? 'Not applicable (IP host)'
        : domainInfo.registrableDomain
        ? `${domainInfo.subdomainLabels.length} label(s)${domainInfo.subdomain ? ` (${domainInfo.subdomain})` : ''}`
        : 'No public-suffix registrable domain resolved',
      explanation: hasExcessiveSubdomains
        ? `The hostname has ${domainInfo.subdomainLabels.length} subdomain labels before "${domainInfo.registrableDomain}", which meets or exceeds the heuristic threshold of ${SUBDOMAIN_DEPTH_THRESHOLD} and can push the true domain out of view.`
        : `Subdomain depth is below the ${SUBDOMAIN_DEPTH_THRESHOLD}-label heuristic threshold.`,
    },
    {
      id: 'long_url',
      label: 'Unusually Long URL',
      triggered: isLongUrl,
      threshold: `Total URL length > ${LONG_URL_LENGTH_THRESHOLD} characters`,
      observed: `${trimmedLength.toLocaleString()} characters`,
      explanation: isLongUrl
        ? `At ${trimmedLength.toLocaleString()} characters, this URL exceeds the ${LONG_URL_LENGTH_THRESHOLD}-character heuristic threshold. Tracking parameters and OAuth links can also be long, so review the host and query parameters.`
        : `URL length (${trimmedLength.toLocaleString()} characters) is within the ${LONG_URL_LENGTH_THRESHOLD}-character threshold.`,
    },
  ];

  return {
    status: 'ok',
    normalizedUrlLength: parsed.href.length,
    rawUrlLength: trimmedLength,
    scheme: parsed.protocol.replace(':', '').toUpperCase(),
    asciiHostname: domainInfo.asciiHostname,
    unicodeHostname: domainInfo.unicodeHostname,
    registrableDomain: domainInfo.registrableDomain,
    publicSuffix: domainInfo.publicSuffix,
    subdomain: domainInfo.subdomain,
    subdomainDepth: domainInfo.subdomainLabels.length,
    isIpHost: domainInfo.isIp,
    triggeredCount: rules.filter((rule) => rule.triggered).length,
    rules,
    inspectedAt: new Date().toISOString(),
  };
}
