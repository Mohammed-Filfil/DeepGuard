import { AddressObject, simpleParser } from 'mailparser';
import { Parser } from 'htmlparser2';
import { parse as parseTld } from 'tldts';
import {
  EmlDomainComparisonStatus,
  EmlExtractedLink,
  EmlParseResponse,
} from '../types';

export const MAX_EML_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_EXTRACTED_EML_LINKS = 50;

const IGNORED_HTML_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'head',
  'title',
  'iframe',
  'object',
  'embed',
]);

const BLOCK_HTML_TAGS = new Set([
  'p',
  'div',
  'br',
  'li',
  'tr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'section',
  'article',
  'header',
  'footer',
]);

const URL_IN_TEXT_REGEX = /https?:\/\/[^\s<>"'()[\]{}]+/gi;

function stripTrailingUrlPunctuation(raw: string): string {
  return raw.replace(/[.,;:!?'"`)\]]+$/, '');
}

function normalizeHttpUrl(raw: string): string | null {
  const cleaned = stripTrailingUrlPunctuation(raw.trim());
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || parsed.username !== '' || parsed.password !== '') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function extractDomainFromEmailAddress(address: string): string | null {
  const atIndex = address.lastIndexOf('@');
  if (atIndex === -1 || atIndex === address.length - 1) return null;
  const domain = address.slice(atIndex + 1).trim().toLowerCase().replace(/\.+$/, '');
  if (!domain || !domain.includes('.')) return null;
  return domain;
}

function toRegistrableDomain(domain: string): string {
  const parsed = parseTld(domain, { allowPrivateDomains: false });
  return (parsed.domain || domain).toLowerCase();
}

function doesLabelContainMismatchedHost(label: string | null, targetUrl: string): boolean {
  if (!label) return false;
  const trimmed = label.trim();
  if (!trimmed) return false;

  const urlMatch = trimmed.match(/https?:\/\/[^\s<>"')]+/i);
  let labelHost: string | null = null;
  if (urlMatch) {
    try {
      labelHost = new URL(stripTrailingUrlPunctuation(urlMatch[0])).hostname.toLowerCase();
    } catch {
      labelHost = null;
    }
  } else if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(trimmed)) {
    labelHost = trimmed.toLowerCase();
  }

  if (!labelHost) return false;

  try {
    const targetHost = new URL(targetUrl).hostname.toLowerCase();
    return toRegistrableDomain(labelHost) !== toRegistrableDomain(targetHost);
  } catch {
    return false;
  }
}

function flattenAddressObject(addrObj: AddressObject | AddressObject[] | undefined): {
  displayText: string | null;
  addresses: string[];
} {
  if (!addrObj) {
    return { displayText: null, addresses: [] };
  }
  const list = Array.isArray(addrObj) ? addrObj : [addrObj];
  const texts: string[] = [];
  const addresses: string[] = [];

  for (const item of list) {
    if (item.text && item.text.trim()) {
      texts.push(item.text.trim());
    }
    if (Array.isArray(item.value)) {
      for (const entry of item.value) {
        if (entry.address && entry.address.trim()) {
          addresses.push(entry.address.trim().toLowerCase());
        } else if (Array.isArray(entry.group)) {
          for (const nested of entry.group) {
            if (nested.address && nested.address.trim()) {
              addresses.push(nested.address.trim().toLowerCase());
            }
          }
        }
      }
    }
  }

  return {
    displayText: texts.length > 0 ? texts.join(', ') : null,
    addresses: Array.from(new Set(addresses)),
  };
}

export function extractPlainTextAndLinksFromHtml(html: string): {
  plainText: string;
  anchors: Array<{ url: string; label: string | null }>;
} {
  const textChunks: string[] = [];
  const anchors: Array<{ url: string; label: string | null }> = [];
  let ignoredDepth = 0;
  let activeAnchor: { href: string; labelParts: string[] } | null = null;

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const tag = name.toLowerCase();
        if (IGNORED_HTML_TAGS.has(tag)) {
          ignoredDepth += 1;
          return;
        }
        if (ignoredDepth > 0) return;

        if (BLOCK_HTML_TAGS.has(tag)) {
          textChunks.push('\n');
        }

        if (tag === 'a' && typeof attribs.href === 'string') {
          activeAnchor = { href: attribs.href, labelParts: [] };
        }
      },
      ontext(text) {
        if (ignoredDepth > 0) return;
        textChunks.push(text);
        if (activeAnchor) {
          activeAnchor.labelParts.push(text);
        }
      },
      onclosetag(name) {
        const tag = name.toLowerCase();
        if (IGNORED_HTML_TAGS.has(tag)) {
          ignoredDepth = Math.max(0, ignoredDepth - 1);
          return;
        }
        if (ignoredDepth > 0) return;

        if (tag === 'a' && activeAnchor) {
          const normalized = normalizeHttpUrl(activeAnchor.href);
          if (normalized) {
            const labelRaw = activeAnchor.labelParts.join(' ').replace(/\s+/g, ' ').trim();
            anchors.push({
              url: normalized,
              label: labelRaw || null,
            });
          }
          activeAnchor = null;
        }

        if (BLOCK_HTML_TAGS.has(tag)) {
          textChunks.push('\n');
        }
      },
    },
    { decodeEntities: true }
  );

  parser.write(html);
  parser.end();

  const normalizedText = textChunks
    .join('')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return { plainText: normalizedText, anchors };
}

export function extractHttpUrlsFromPlainText(text: string): string[] {
  if (!text) return [];
  const matches = text.match(URL_IN_TEXT_REGEX) || [];
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const raw of matches) {
    const normalized = normalizeHttpUrl(raw);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      urls.push(normalized);
    }
  }
  return urls;
}

function hasBinaryNonEmailSignature(buffer: Buffer): boolean {
  if (buffer.length >= 4) {
    // PDF, PNG, ZIP/DOCX/JAR, JPEG, GIF, RIFF
    const head4 = buffer.subarray(0, 4).toString('latin1');
    if (head4 === '%PDF' || head4 === 'PK\x03\x04' || head4 === 'GIF8' || head4 === 'RIFF') {
      return true;
    }
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      return true;
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return true;
    }
  }
  // NUL bytes inside first 4 KB strongly indicate binary content rather than RFC-822 text
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  return sample.includes(0x00);
}

function compareSenderAndReplyToDomains(
  fromAddresses: string[],
  replyToAddresses: string[]
): {
  status: EmlDomainComparisonStatus;
  fromDomains: string[];
  replyToDomains: string[];
  summary: string;
} {
  const fromDomains = Array.from(
    new Set(
      fromAddresses
        .map(extractDomainFromEmailAddress)
        .filter((d): d is string => Boolean(d))
    )
  );
  const replyToDomains = Array.from(
    new Set(
      replyToAddresses
        .map(extractDomainFromEmailAddress)
        .filter((d): d is string => Boolean(d))
    )
  );

  if (replyToAddresses.length === 0) {
    return {
      status: 'no_reply_to',
      fromDomains,
      replyToDomains,
      summary:
        'No Reply-To header is present in this email. Header fields alone do not authenticate the sender (SPF, DKIM, and DMARC are not verified).',
    };
  }

  if (fromDomains.length === 0 || replyToDomains.length === 0) {
    return {
      status: 'unparseable',
      fromDomains,
      replyToDomains,
      summary:
        'Could not extract comparable domain names from both From and Reply-To headers. Review the raw header values manually.',
    };
  }

  const fromRegistrable = new Set(fromDomains.map(toRegistrableDomain));
  const replyRegistrable = new Set(replyToDomains.map(toRegistrableDomain));
  const sharesRegistrable = Array.from(replyRegistrable).some((dom) => fromRegistrable.has(dom));

  if (sharesRegistrable) {
    const exactMatch = replyToDomains.some((dom) => fromDomains.includes(dom));
    return {
      status: 'match',
      fromDomains,
      replyToDomains,
      summary: exactMatch
        ? `From domain (${fromDomains.join(', ')}) matches Reply-To domain (${replyToDomains.join(', ')}). Note: header domain matching does not verify SPF, DKIM, or DMARC authenticity.`
        : `From (${fromDomains.join(', ')}) and Reply-To (${replyToDomains.join(', ')}) share the same registrable domain. Note: this does not verify SPF, DKIM, or DMARC authenticity.`,
    };
  }

  return {
    status: 'different_domain',
    fromDomains,
    replyToDomains,
    summary: `Observation: Reply-To domain (${replyToDomains.join(', ')}) differs from From domain (${fromDomains.join(', ')}). This can happen legitimately with mailing lists or ticketing tools and is not proof of phishing. SPF, DKIM, and DMARC are not verified.`,
  };
}

export async function parseEmlFileBuffer(
  file: Express.Multer.File | undefined
): Promise<EmlParseResponse & { httpStatus: number }> {
  const parsedAt = new Date().toISOString();

  if (!file) {
    return {
      httpStatus: 400,
      status: 'error',
      errorCode: 'MISSING_FILE',
      message: 'Please select a .eml email file to parse.',
      parsedAt,
      headers: {
        from: null,
        replyTo: null,
        subject: null,
        date: null,
        fromAddresses: [],
        replyToAddresses: [],
      },
      domainComparison: {
        status: 'unparseable',
        fromDomains: [],
        replyToDomains: [],
        summary: 'No email file was provided.',
      },
      body: { plainText: '', source: 'none', charCount: 0 },
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      attachments: [],
      limitations: [],
    };
  }

  if (file.size === 0 || !file.buffer || file.buffer.length === 0) {
    return {
      httpStatus: 400,
      status: 'error',
      errorCode: 'EMPTY_FILE',
      message: 'The uploaded .eml file is empty.',
      parsedAt,
      filename: file.originalname,
      fileSizeBytes: file.size,
      headers: {
        from: null,
        replyTo: null,
        subject: null,
        date: null,
        fromAddresses: [],
        replyToAddresses: [],
      },
      domainComparison: {
        status: 'unparseable',
        fromDomains: [],
        replyToDomains: [],
        summary: 'Uploaded file is empty.',
      },
      body: { plainText: '', source: 'none', charCount: 0 },
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      attachments: [],
      limitations: [],
    };
  }

  if (file.size > MAX_EML_SIZE_BYTES || file.buffer.length > MAX_EML_SIZE_BYTES) {
    return {
      httpStatus: 413,
      status: 'error',
      errorCode: 'FILE_TOO_LARGE',
      message: `Email file exceeds the 5 MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB).`,
      parsedAt,
      filename: file.originalname,
      fileSizeBytes: file.size,
      headers: {
        from: null,
        replyTo: null,
        subject: null,
        date: null,
        fromAddresses: [],
        replyToAddresses: [],
      },
      domainComparison: {
        status: 'unparseable',
        fromDomains: [],
        replyToDomains: [],
        summary: 'Email file exceeded size limit.',
      },
      body: { plainText: '', source: 'none', charCount: 0 },
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      attachments: [],
      limitations: [],
    };
  }

  const lowerName = (file.originalname || '').toLowerCase();
  const lowerMime = (file.mimetype || '').toLowerCase();
  const isEmlExtension = lowerName.endsWith('.eml');
  const isEmlMime = lowerMime === 'message/rfc822' || lowerMime === 'application/eml';
  if (!isEmlExtension && !isEmlMime) {
    return {
      httpStatus: 400,
      status: 'error',
      errorCode: 'UNSUPPORTED_FILE_TYPE',
      message: 'Unsupported file type. Please upload an RFC-822 .eml file.',
      parsedAt,
      filename: file.originalname,
      fileSizeBytes: file.size,
      headers: {
        from: null,
        replyTo: null,
        subject: null,
        date: null,
        fromAddresses: [],
        replyToAddresses: [],
      },
      domainComparison: {
        status: 'unparseable',
        fromDomains: [],
        replyToDomains: [],
        summary: 'Unsupported file type.',
      },
      body: { plainText: '', source: 'none', charCount: 0 },
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      attachments: [],
      limitations: [],
    };
  }

  if (hasBinaryNonEmailSignature(file.buffer)) {
    return {
      httpStatus: 400,
      status: 'error',
      errorCode: 'INVALID_EML_CONTENT',
      message: 'The uploaded file appears to be binary rather than a text RFC-822 .eml message.',
      parsedAt,
      filename: file.originalname,
      fileSizeBytes: file.size,
      headers: {
        from: null,
        replyTo: null,
        subject: null,
        date: null,
        fromAddresses: [],
        replyToAddresses: [],
      },
      domainComparison: {
        status: 'unparseable',
        fromDomains: [],
        replyToDomains: [],
        summary: 'Binary content rejected.',
      },
      body: { plainText: '', source: 'none', charCount: 0 },
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      attachments: [],
      limitations: [],
    };
  }

  let mail;
  try {
    mail = await simpleParser(file.buffer, {
      skipHtmlToText: true,
      skipTextToHtml: true,
      skipImageLinks: true,
      skipTextLinks: true,
      keepCidLinks: true,
      maxHtmlLengthToParse: 2 * 1024 * 1024,
    });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Unable to parse MIME message.';
    return {
      httpStatus: 400,
      status: 'error',
      errorCode: 'EML_PARSE_ERROR',
      message: `Could not parse the .eml file: ${errMsg}`,
      parsedAt,
      filename: file.originalname,
      fileSizeBytes: file.size,
      headers: {
        from: null,
        replyTo: null,
        subject: null,
        date: null,
        fromAddresses: [],
        replyToAddresses: [],
      },
      domainComparison: {
        status: 'unparseable',
        fromDomains: [],
        replyToDomains: [],
        summary: 'MIME parsing failed.',
      },
      body: { plainText: '', source: 'none', charCount: 0 },
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      attachments: [],
      limitations: [],
    };
  }

  const fromFlat = flattenAddressObject(mail.from);
  const replyToFlat = flattenAddressObject(mail.replyTo);
  const subjectText = typeof mail.subject === 'string' && mail.subject.trim()
    ? mail.subject.trim()
    : null;
  const dateText = mail.date instanceof Date && !Number.isNaN(mail.date.getTime())
    ? mail.date.toISOString()
    : null;

  const hasAnyHeaders = mail.headers.size > 0;
  const rawTextBody = typeof mail.text === 'string' ? mail.text.replace(/\r\n/g, '\n').trim() : '';
  const rawHtmlBody = typeof mail.html === 'string' ? mail.html : '';

  if (!hasAnyHeaders && !rawTextBody && !rawHtmlBody) {
    return {
      httpStatus: 400,
      status: 'error',
      errorCode: 'INVALID_EML_CONTENT',
      message: 'No readable RFC-822 headers or message body were found in this file.',
      parsedAt,
      filename: file.originalname,
      fileSizeBytes: file.size,
      headers: {
        from: null,
        replyTo: null,
        subject: null,
        date: null,
        fromAddresses: [],
        replyToAddresses: [],
      },
      domainComparison: {
        status: 'unparseable',
        fromDomains: [],
        replyToDomains: [],
        summary: 'No headers found.',
      },
      body: { plainText: '', source: 'none', charCount: 0 },
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      attachments: [],
      limitations: [],
    };
  }

  const htmlParsed = rawHtmlBody
    ? extractPlainTextAndLinksFromHtml(rawHtmlBody)
    : { plainText: '', anchors: [] };

  let finalBodyText = '';
  let bodySource: 'text_part' | 'html_stripped' | 'none' = 'none';
  if (rawTextBody) {
    finalBodyText = rawTextBody;
    bodySource = 'text_part';
  } else if (htmlParsed.plainText) {
    finalBodyText = htmlParsed.plainText;
    bodySource = 'html_stripped';
  }

  // Combine HTML anchor links and plain-text HTTP/HTTPS links safely without deduplicating distinct anchor labels away
  const linkMap = new Map<string, EmlExtractedLink>();
  for (const anchor of htmlParsed.anchors) {
    const existing = linkMap.get(anchor.url);
    const mismatch = doesLabelContainMismatchedHost(anchor.label, anchor.url);
    if (!existing) {
      linkMap.set(anchor.url, {
        url: anchor.url,
        label: anchor.label,
        source: 'html_anchor',
        labelHostMismatch: mismatch || undefined,
      });
    } else if (!existing.label && anchor.label) {
      existing.label = anchor.label;
      existing.labelHostMismatch = mismatch || undefined;
    }
  }

  const plainUrls = extractHttpUrlsFromPlainText(finalBodyText);
  for (const url of plainUrls) {
    if (!linkMap.has(url)) {
      linkMap.set(url, {
        url,
        label: null,
        source: 'plain_text',
      });
    }
  }

  const allLinks = Array.from(linkMap.values());
  const boundedLinks = allLinks.slice(0, MAX_EXTRACTED_EML_LINKS);

  const attachments = (mail.attachments || []).map((att, idx) => ({
    filename: att.filename?.trim() || `attachment-${idx + 1}`,
    contentType: att.contentType || 'application/octet-stream',
    sizeBytes: typeof att.size === 'number' ? att.size : 0,
  }));

  const domainComparison = compareSenderAndReplyToDomains(
    fromFlat.addresses,
    replyToFlat.addresses
  );

  return {
    httpStatus: 200,
    status: 'completed',
    message: 'Email file parsed safely on the server without rendering HTML or opening attachments.',
    parsedAt,
    filename: file.originalname,
    fileSizeBytes: file.size,
    headers: {
      from: fromFlat.displayText,
      replyTo: replyToFlat.displayText,
      subject: subjectText,
      date: dateText,
      fromAddresses: fromFlat.addresses,
      replyToAddresses: replyToFlat.addresses,
    },
    domainComparison,
    body: {
      plainText: finalBodyText,
      source: bodySource,
      charCount: finalBodyText.length,
    },
    links: boundedLinks,
    totalLinksFound: allLinks.length,
    linksTruncated: allLinks.length > MAX_EXTRACTED_EML_LINKS,
    attachments,
    limitations: [
      'SPF, DKIM, and DMARC cryptographic email authentication are not verified.',
      'HTML content is never rendered or executed, and remote tracking images are never loaded.',
      'Attachments are listed as metadata only and are never opened, executed, or malware-scanned.',
      'Header mismatches and extracted text are inspection observations, not proof of phishing.',
    ],
  };
}
