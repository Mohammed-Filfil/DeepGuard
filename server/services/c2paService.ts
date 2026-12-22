import type {
  Context as C2paContext,
  Reader as C2paReader,
} from '@contentauth/c2pa-node';
import type {
  ClaimGeneratorInfo,
  Ingredient,
  Manifest,
  ManifestAssertion,
  ManifestStore,
  ValidationStatus,
} from '@contentauth/c2pa-types';
import { detectImageFormatFromBuffer, MAX_IMAGE_SIZE_BYTES } from '../detectors/imageDetector';
import {
  C2paActionItem,
  C2paAiDeclaration,
  C2paAssertionSummary,
  C2paIngredientSummary,
  C2paManifestSummary,
  C2paValidationIssue,
  C2paVerificationResponse,
} from '../types';

export const C2PA_SDK_LABEL = '@contentauth/c2pa-node (offline embedded manifest verification)';

const STANDARD_DISCLOSURES: string[] = [
  'Missing Content Credentials do not prove an image is AI-generated, edited, or inauthentic.',
  'Valid cryptographic Content Credentials establish manifest integrity only—not that depicted scenes or events are factually true.',
  'DeepGuard checks embedded C2PA manifests only and does not claim detection of arbitrary AI watermarks.',
  'Remote manifests, remote ingredients, OCSP revocation checks, and arbitrary external URLs are never fetched automatically.',
];

const AI_DIGITAL_SOURCE_TYPES: Record<string, string> = {
  trainedalgorithmicmedia: 'AI-generated media (IPTC trainedAlgorithmicMedia)',
  compositewithtrainedalgorithmicmedia:
    'Composite containing AI-generated elements (IPTC compositeWithTrainedAlgorithmicMedia)',
  trainedalgorithmicdata: 'Trained algorithmic data (c2pa trainedAlgorithmicData)',
  compositesynthetic: 'Composite synthetic media (IPTC compositeSynthetic)',
  algorithmicmedia: 'Algorithmically generated media (IPTC algorithmicMedia)',
};

type C2paRuntimeResult =
  | {
      ok: true;
      Reader: typeof C2paReader;
      context: C2paContext;
    }
  | {
      ok: false;
      errorReason: string;
    };

let cachedC2paRuntimePromise: Promise<C2paRuntimeResult> | null = null;

// Lazily load and reuse a single offline-only Reader Context so native SDK load errors
// remain isolated to C2PA verification instead of preventing the server from starting:
// - verifyAfterReading: true -> validates assertion hashes, data hash, and COSE signature locally
// - verifyTrust: false -> does not fetch or assert trust against remote trust lists; trust is reported as unknown
// - verifyTimestampTrust: false -> avoids implicit remote TSA trust validation
// - ocspFetch: false -> never contacts OCSP responders over the network
// - remoteManifestFetch: false -> never fetches remote manifests automatically
async function getOfflineC2paRuntime(): Promise<C2paRuntimeResult> {
  if (!cachedC2paRuntimePromise) {
    cachedC2paRuntimePromise = (async (): Promise<C2paRuntimeResult> => {
      try {
        const mod = await import('@contentauth/c2pa-node');
        if (
          !mod ||
          typeof mod.Context !== 'function' ||
          typeof mod.Reader?.fromAsset !== 'function'
        ) {
          return {
            ok: false,
            errorReason: 'The C2PA verification module loaded without required Reader/Context exports.',
          };
        }

        const context = new mod.Context({
          verify: {
            verifyAfterReading: true,
            verifyTrust: false,
            verifyTimestampTrust: false,
            ocspFetch: false,
            remoteManifestFetch: false,
          },
        });

        return {
          ok: true,
          Reader: mod.Reader,
          context,
        };
      } catch (err: unknown) {
        const raw = err instanceof Error ? err.message : String(err);
        // Strip local filesystem paths before returning an operational reason
        const sanitized = raw
          .replace(/\/[^\s:'")]+/g, '[path]')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 180);
        return {
          ok: false,
          errorReason: sanitized || 'Native C2PA bindings could not be loaded in this runtime environment.',
        };
      }
    })();
  }
  return cachedC2paRuntimePromise;
}

function truncateText(value: string, maxLen = 280): string {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 3)}...`;
}

function safeJsonPreview(value: unknown, maxLen = 320): string | undefined {
  if (value === undefined || value === null) return undefined;
  try {
    const serialized = JSON.stringify(value);
    if (!serialized) return undefined;
    return serialized.length <= maxLen ? serialized : `${serialized.slice(0, maxLen - 3)}...`;
  } catch {
    return undefined;
  }
}

function formatClaimGenerator(manifest: Manifest): string | undefined {
  if (Array.isArray(manifest.claim_generator_info) && manifest.claim_generator_info.length > 0) {
    const parts = manifest.claim_generator_info
      .map((info: ClaimGeneratorInfo) => {
        const name = typeof info.name === 'string' ? info.name.trim() : '';
        const version = typeof info.version === 'string' ? info.version.trim() : '';
        if (!name) return '';
        return version ? `${name} (${version})` : name;
      })
      .filter(Boolean);
    if (parts.length > 0) return parts.join('; ');
  }
  if (typeof manifest.claim_generator === 'string' && manifest.claim_generator.trim()) {
    return manifest.claim_generator.trim();
  }
  return undefined;
}

function formatSoftwareAgent(agent: unknown): string | undefined {
  if (typeof agent === 'string' && agent.trim()) {
    return agent.trim();
  }
  if (agent && typeof agent === 'object') {
    const rec = agent as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const version = typeof rec.version === 'string' ? rec.version.trim() : '';
    if (name) return version ? `${name} (${version})` : name;
  }
  return undefined;
}

function extractActions(assertions: ManifestAssertion[]): C2paActionItem[] {
  const extracted: C2paActionItem[] = [];

  for (const assertion of assertions) {
    if (!assertion.label.startsWith('c2pa.actions')) continue;
    const data = assertion.data;
    if (!data || typeof data !== 'object') continue;
    const actionsList = (data as { actions?: unknown }).actions;
    if (!Array.isArray(actionsList)) continue;

    for (const rawAction of actionsList) {
      if (!rawAction || typeof rawAction !== 'object') continue;
      const item = rawAction as Record<string, unknown>;
      const actionName = typeof item.action === 'string' ? item.action.trim() : '';
      if (!actionName) continue;

      extracted.push({
        action: actionName,
        when: typeof item.when === 'string' ? item.when : undefined,
        softwareAgent: formatSoftwareAgent(item.softwareAgent),
        digitalSourceType:
          typeof item.digitalSourceType === 'string' ? item.digitalSourceType : undefined,
        description:
          typeof item.description === 'string'
            ? truncateText(item.description, 160)
            : typeof (item.parameters as Record<string, unknown> | undefined)?.description ===
              'string'
            ? truncateText(
                String((item.parameters as Record<string, unknown>).description),
                160
              )
            : undefined,
      });
    }
  }

  return extracted;
}

function summarizeAssertion(assertion: ManifestAssertion): C2paAssertionSummary {
  let summary = assertion.label;
  if (assertion.label.startsWith('c2pa.actions') && assertion.data && typeof assertion.data === 'object') {
    const actions = (assertion.data as { actions?: unknown }).actions;
    if (Array.isArray(actions)) {
      const names = actions
        .map((a) => (a && typeof a === 'object' ? String((a as Record<string, unknown>).action || '') : ''))
        .filter(Boolean);
      summary = names.length > 0 ? `Actions: ${names.join(', ')}` : `${actions.length} action(s)`;
    }
  } else if (assertion.label === 'c2pa.hash.data') {
    summary = 'Cryptographic binding hash over asset media bytes';
  } else if (assertion.label.startsWith('c2pa.thumbnail')) {
    summary = 'Embedded claim/ingredient thumbnail hash reference';
  } else if (assertion.data && typeof assertion.data === 'object') {
    const keys = Object.keys(assertion.data as Record<string, unknown>);
    summary = keys.length > 0 ? `Structured assertion (${keys.slice(0, 5).join(', ')})` : assertion.label;
  }

  return {
    label: assertion.label,
    kind: assertion.kind || undefined,
    summary: truncateText(summary, 180),
    rawPreview: safeJsonPreview(assertion.data, 320),
  };
}

function extractIngredients(ingredients: Ingredient[] | undefined): C2paIngredientSummary[] {
  if (!Array.isArray(ingredients)) return [];
  return ingredients.map((ing) => {
    const rec = ing as Record<string, unknown>;
    return {
      title: typeof ing.title === 'string' && ing.title.trim() ? ing.title.trim() : 'Unnamed ingredient',
      format: typeof ing.format === 'string' ? ing.format : undefined,
      relationship: typeof ing.relationship === 'string' ? ing.relationship : undefined,
      hasEmbeddedManifestData: Boolean(rec.manifest_data || ing.active_manifest),
      hasRemoteReference: Boolean(
        typeof rec.manifest_url === 'string' || typeof rec.url === 'string'
      ),
    };
  });
}

function normalizeDigitalSourceKey(uri: string): string {
  const trimmed = uri.trim();
  const tail = trimmed.split('/').pop() || trimmed;
  return tail.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function extractAiDeclaration(assertions: ManifestAssertion[]): C2paAiDeclaration {
  for (const assertion of assertions) {
    if (!assertion.label.startsWith('c2pa.actions')) continue;
    if (!assertion.data || typeof assertion.data !== 'object') continue;
    const actionsList = (assertion.data as { actions?: unknown }).actions;
    if (!Array.isArray(actionsList)) continue;

    for (const rawAction of actionsList) {
      if (!rawAction || typeof rawAction !== 'object') continue;
      const dst = (rawAction as Record<string, unknown>).digitalSourceType;
      if (typeof dst !== 'string' || !dst.trim()) continue;

      const key = normalizeDigitalSourceKey(dst);
      const matchedDesc = AI_DIGITAL_SOURCE_TYPES[key];
      if (matchedDesc) {
        return {
          present: true,
          summary: `Explicit AI/synthetic source declaration found: ${matchedDesc}.`,
          supportingAssertionLabel: assertion.label,
          digitalSourceType: dst.trim(),
          supportingDetails: safeJsonPreview(rawAction, 280),
        };
      }
    }
  }

  return {
    present: false,
    summary:
      'No explicit AI-generation declaration was found in supported embedded assertions. Absence of a declaration does not prove non-AI origin.',
  };
}

function mapValidationStatuses(list: ValidationStatus[] | null | undefined): C2paValidationIssue[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((entry) => entry && typeof entry.code === 'string')
    .map((entry) => ({
      code: entry.code,
      explanation:
        typeof entry.explanation === 'string' && entry.explanation.trim()
          ? entry.explanation.trim()
          : entry.code,
    }));
}

function buildManifestSummary(
  manifest: Manifest,
  activeLabel: string,
  manifestCountInStore: number,
  isEmbedded: boolean,
  remoteUrl: string
): C2paManifestSummary {
  const assertions = Array.isArray(manifest.assertions) ? manifest.assertions : [];
  const sig = manifest.signature_info;

  return {
    label: activeLabel,
    title: typeof manifest.title === 'string' && manifest.title.trim() ? manifest.title.trim() : undefined,
    claimGenerator: formatClaimGenerator(manifest),
    issuer: typeof sig?.issuer === 'string' && sig.issuer.trim() ? sig.issuer.trim() : undefined,
    signerCommonName:
      typeof sig?.common_name === 'string' && sig.common_name.trim()
        ? sig.common_name.trim()
        : undefined,
    signingAlgorithm: typeof sig?.alg === 'string' ? sig.alg : undefined,
    signingTime: typeof sig?.time === 'string' && sig.time.trim() ? sig.time.trim() : undefined,
    certSerialNumber:
      typeof sig?.cert_serial_number === 'string' && sig.cert_serial_number.trim()
        ? sig.cert_serial_number.trim()
        : undefined,
    isEmbedded,
    remoteManifestUrlPresent: Boolean(remoteUrl && remoteUrl.trim()),
    actions: extractActions(assertions),
    assertions: assertions.map(summarizeAssertion),
    ingredients: extractIngredients(manifest.ingredients),
    redactionsCount: Array.isArray(manifest.redactions) ? manifest.redactions.length : 0,
    manifestCountInStore,
  };
}

export async function verifyImageC2paBuffer(
  file?: Express.Multer.File
): Promise<C2paVerificationResponse & { httpStatus: number }> {
  const verifiedAt = new Date().toISOString();

  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    return {
      httpStatus: 400,
      status: 'validation_failed',
      analysisType: 'c2pa',
      sdk: C2PA_SDK_LABEL,
      verifiedAt,
      message: 'No image file was provided for Content Credentials verification.',
      cryptographicIntegrity: 'not_applicable',
      cryptographicIntegrityNote: 'No image bytes were supplied.',
      signerTrust: 'not_applicable',
      signerTrustNote: 'Not applicable because no file was uploaded.',
      aiDeclaration: {
        present: false,
        summary: 'Not evaluated because no file was uploaded.',
      },
      activeManifest: null,
      validationFailures: [],
      validationInformational: [],
      validationSuccesses: [],
      disclosures: STANDARD_DISCLOSURES,
      errorCode: 'MISSING_FILE',
    };
  }

  const effectiveSize = Math.max(file.size || 0, file.buffer.length);
  if (effectiveSize > MAX_IMAGE_SIZE_BYTES) {
    return {
      httpStatus: 413,
      status: 'validation_failed',
      analysisType: 'c2pa',
      sdk: C2PA_SDK_LABEL,
      verifiedAt,
      message: `Image exceeds the 10 MB limit (${(effectiveSize / (1024 * 1024)).toFixed(2)} MB received).`,
      cryptographicIntegrity: 'not_applicable',
      cryptographicIntegrityNote: 'File exceeded maximum upload size before C2PA parsing.',
      signerTrust: 'not_applicable',
      signerTrustNote: 'Not applicable.',
      aiDeclaration: {
        present: false,
        summary: 'Not evaluated because the file exceeded the 10 MB size limit.',
      },
      activeManifest: null,
      validationFailures: [],
      validationInformational: [],
      validationSuccesses: [],
      disclosures: STANDARD_DISCLOSURES,
      errorCode: 'FILE_TOO_LARGE',
    };
  }

  const detected = detectImageFormatFromBuffer(file.buffer);
  if (!detected) {
    return {
      httpStatus: 415,
      status: 'unsupported_format',
      analysisType: 'c2pa',
      sdk: C2PA_SDK_LABEL,
      verifiedAt,
      message:
        'Unsupported format for DeepGuard image C2PA inspection. Supported formats are JPG/JPEG, PNG, and WebP.',
      detectedFormat: file.mimetype || 'unknown',
      cryptographicIntegrity: 'not_applicable',
      cryptographicIntegrityNote: 'C2PA inspection was not run on this unsupported format.',
      signerTrust: 'not_applicable',
      signerTrustNote: 'Not applicable for unsupported formats.',
      aiDeclaration: {
        present: false,
        summary: 'Not evaluated because the uploaded file format is unsupported.',
      },
      activeManifest: null,
      validationFailures: [],
      validationInformational: [],
      validationSuccesses: [],
      disclosures: STANDARD_DISCLOSURES,
      errorCode: 'UNSUPPORTED_FORMAT',
    };
  }

  try {
    const runtime = await getOfflineC2paRuntime();
    if (!runtime.ok) {
      return {
        httpStatus: 503,
        status: 'validation_unavailable',
        analysisType: 'c2pa',
        sdk: C2PA_SDK_LABEL,
        verifiedAt,
        message:
          'Content Credentials verification is currently unavailable because the native C2PA SDK could not be loaded on the server.',
        detectedFormat: detected.mimeType,
        cryptographicIntegrity: 'unavailable',
        cryptographicIntegrityNote: runtime.errorReason,
        signerTrust: 'unknown',
        signerTrustNote: 'Unknown — server-side C2PA native verification SDK is unavailable.',
        aiDeclaration: {
          present: false,
          summary: 'Not evaluated because C2PA verification is unavailable on this server.',
        },
        activeManifest: null,
        validationFailures: [],
        validationInformational: [],
        validationSuccesses: [],
        disclosures: STANDARD_DISCLOSURES,
        errorCode: 'C2PA_SDK_UNAVAILABLE',
      };
    }

    const reader = await runtime.Reader.fromAsset(
      { buffer: file.buffer, mimeType: detected.mimeType },
      runtime.context
    );

    if (!reader) {
      return {
        httpStatus: 200,
        status: 'no_credentials',
        analysisType: 'c2pa',
        sdk: C2PA_SDK_LABEL,
        verifiedAt,
        message: 'No embedded C2PA Content Credentials were found in this image.',
        detectedFormat: detected.mimeType,
        cryptographicIntegrity: 'not_applicable',
        cryptographicIntegrityNote:
          'No embedded C2PA manifest store is present to cryptographically validate.',
        signerTrust: 'not_applicable',
        signerTrustNote: 'No embedded signer certificate is present.',
        aiDeclaration: {
          present: false,
          summary:
            'No embedded Content Credentials found; no C2PA AI-generation declaration could be read.',
        },
        activeManifest: null,
        validationFailures: [],
        validationInformational: [],
        validationSuccesses: [],
        disclosures: STANDARD_DISCLOSURES,
      };
    }

    const store: ManifestStore = reader.json();
    const isEmbedded = reader.isEmbedded();
    const remoteUrl = reader.remoteUrl() || '';
    const activeLabel = reader.activeLabel() || store.active_manifest || '';
    const activeManifest =
      reader.getActive() ||
      (activeLabel && store.manifests ? store.manifests[activeLabel] : undefined);
    const manifestCount = store.manifests ? Object.keys(store.manifests).length : 0;

    const activeResults = store.validation_results?.activeManifest;
    const validationFailures = mapValidationStatuses(
      activeResults?.failure ?? store.validation_status?.filter((s) => !s.passed)
    );
    const validationInformational = mapValidationStatuses(activeResults?.informational);
    const validationSuccesses = mapValidationStatuses(activeResults?.success);

    // Remote-only manifest reference with no embedded active manifest -> unavailable without automatic network fetch
    if (!activeManifest && remoteUrl.trim()) {
      return {
        httpStatus: 200,
        status: 'validation_unavailable',
        analysisType: 'c2pa',
        sdk: C2PA_SDK_LABEL,
        verifiedAt,
        message:
          'This file references a remote Content Credentials manifest URL, which DeepGuard does not fetch automatically. Embedded verification is unavailable.',
        detectedFormat: detected.mimeType,
        cryptographicIntegrity: 'unavailable',
        cryptographicIntegrityNote:
          'Remote manifest content was not fetched because automatic network manifest retrieval is disabled.',
        signerTrust: 'unknown',
        signerTrustNote:
          'Signer trust is unknown because no manifest could be evaluated locally and no trust list is configured.',
        aiDeclaration: {
          present: false,
          summary: 'Unavailable because the referenced manifest is stored remotely and was not fetched.',
        },
        activeManifest: null,
        validationFailures,
        validationInformational,
        validationSuccesses,
        disclosures: STANDARD_DISCLOSURES,
        errorCode: 'REMOTE_MANIFEST_NOT_FETCHED',
      };
    }

    if (!activeManifest) {
      return {
        httpStatus: 200,
        status: 'no_credentials',
        analysisType: 'c2pa',
        sdk: C2PA_SDK_LABEL,
        verifiedAt,
        message: 'No active embedded C2PA manifest was found in this image.',
        detectedFormat: detected.mimeType,
        cryptographicIntegrity: 'not_applicable',
        cryptographicIntegrityNote: 'No active embedded manifest is present.',
        signerTrust: 'not_applicable',
        signerTrustNote: 'No active embedded signer certificate is present.',
        aiDeclaration: {
          present: false,
          summary: 'No active embedded manifest found.',
        },
        activeManifest: null,
        validationFailures,
        validationInformational,
        validationSuccesses,
        disclosures: STANDARD_DISCLOSURES,
      };
    }

    const manifestSummary = buildManifestSummary(
      activeManifest,
      activeLabel || activeManifest.label || 'active_manifest',
      manifestCount,
      isEmbedded,
      remoteUrl
    );
    const assertions = Array.isArray(activeManifest.assertions) ? activeManifest.assertions : [];
    const aiDeclaration = extractAiDeclaration(assertions);

    const hasInaccessibleDependency = validationFailures.some(
      (f) =>
        f.code.includes('inaccessible') ||
        f.code.includes('remote') ||
        f.code.includes('ocsp')
    );
    const hasHardCryptoFailure =
      store.validation_state === 'Invalid' ||
      validationFailures.some((f) => !f.code.includes('signingCredential.untrusted'));

    if (hasHardCryptoFailure) {
      return {
        httpStatus: 200,
        status: hasInaccessibleDependency && store.validation_state !== 'Invalid'
          ? 'validation_unavailable'
          : 'validation_failed',
        analysisType: 'c2pa',
        sdk: C2PA_SDK_LABEL,
        verifiedAt,
        message:
          hasInaccessibleDependency && store.validation_state !== 'Invalid'
            ? 'Embedded Content Credentials were found, but complete validation could not be finished offline.'
            : 'Embedded Content Credentials were found, but cryptographic validation failed (content or manifest may have been modified after signing).',
        detectedFormat: detected.mimeType,
        cryptographicIntegrity:
          hasInaccessibleDependency && store.validation_state !== 'Invalid'
            ? 'unavailable'
            : 'failed',
        cryptographicIntegrityNote:
          'Cryptographic signature or assertion/data hash verification failed against the embedded image bytes.',
        signerTrust: 'unknown',
        signerTrustNote:
          'Signer trust is reported as unknown because no C2PA trust anchor list is configured and cryptographic validation failed.',
        aiDeclaration,
        activeManifest: manifestSummary,
        validationFailures,
        validationInformational,
        validationSuccesses,
        disclosures: STANDARD_DISCLOSURES,
      };
    }

    // Cryptographic signature & data hashes verified locally (`validation_state === 'Valid'`)
    // Trust remains explicitly 'unknown' because no trust anchor list or online revocation check is configured.
    const hasSignatureValidated = validationSuccesses.some(
      (s) => s.code === 'claimSignature.validated'
    );
    const hasDataHashMatch = validationSuccesses.some(
      (s) => s.code === 'assertion.dataHash.match' || s.code === 'assertion.bmffHash.match'
    );

    if (store.validation_state === 'Valid' || (hasSignatureValidated && hasDataHashMatch)) {
      return {
        httpStatus: 200,
        status: 'validation_completed',
        analysisType: 'c2pa',
        sdk: C2PA_SDK_LABEL,
        verifiedAt,
        message:
          'Embedded Content Credentials found and cryptographic signature/hash validation completed. Signer certificate trust is unknown (no trust list configured).',
        detectedFormat: detected.mimeType,
        cryptographicIntegrity: 'verified',
        cryptographicIntegrityNote:
          'Manifest cryptographic signature and embedded asset hash checks passed offline. This confirms the manifest binds to these exact bytes, not who the signer is.',
        signerTrust: 'unknown',
        signerTrustNote:
          'Unknown — no C2PA trust anchor list or online certificate revocation check (OCSP) is configured. A cryptographically valid signature does not establish real-world identity or organizational trust.',
        aiDeclaration,
        activeManifest: manifestSummary,
        validationFailures,
        validationInformational,
        validationSuccesses,
        disclosures: STANDARD_DISCLOSURES,
      };
    }

    return {
      httpStatus: 200,
      status: 'validation_unavailable',
      analysisType: 'c2pa',
      sdk: C2PA_SDK_LABEL,
      verifiedAt,
      message:
        'Embedded Content Credentials were parsed, but validation status was incomplete under offline settings.',
      detectedFormat: detected.mimeType,
      cryptographicIntegrity: 'unavailable',
      cryptographicIntegrityNote:
        'Complete cryptographic verification codes were not confirmed by the C2PA reader.',
      signerTrust: 'unknown',
      signerTrustNote:
        'Unknown — no C2PA trust anchor list is configured.',
      aiDeclaration,
      activeManifest: manifestSummary,
      validationFailures,
      validationInformational,
      validationSuccesses,
      disclosures: STANDARD_DISCLOSURES,
    };
  } catch (err: unknown) {
    const rawMsg =
      err instanceof Error ? `${err.name || ''} ${err.message || ''}`.trim() : String(err);

    if (/UnsupportedType|type is unsupported/i.test(rawMsg)) {
      return {
        httpStatus: 415,
        status: 'unsupported_format',
        analysisType: 'c2pa',
        sdk: C2PA_SDK_LABEL,
        verifiedAt,
        message: 'This file format is not supported by the C2PA reader.',
        detectedFormat: detected.mimeType,
        cryptographicIntegrity: 'not_applicable',
        cryptographicIntegrityNote: 'C2PA reader rejected the format as unsupported.',
        signerTrust: 'not_applicable',
        signerTrustNote: 'Not applicable for unsupported formats.',
        aiDeclaration: {
          present: false,
          summary: 'Not evaluated because the C2PA reader reported an unsupported format.',
        },
        activeManifest: null,
        validationFailures: [],
        validationInformational: [],
        validationSuccesses: [],
        disclosures: STANDARD_DISCLOSURES,
        errorCode: 'UNSUPPORTED_FORMAT',
      };
    }

    if (
      /InvalidAsset|Jumbf|Cose|Claim|Signature|Hash|could not be parsed|malformed|corrupt/i.test(
        rawMsg
      )
    ) {
      return {
        httpStatus: 200,
        status: 'validation_failed',
        analysisType: 'c2pa',
        sdk: C2PA_SDK_LABEL,
        verifiedAt,
        message:
          'Content Credentials validation failed because the image structure or embedded C2PA data is malformed or corrupted.',
        detectedFormat: detected.mimeType,
        cryptographicIntegrity: 'failed',
        cryptographicIntegrityNote:
          'The C2PA reader reported malformed image or manifest data while parsing the file.',
        signerTrust: 'unknown',
        signerTrustNote: 'Signer trust could not be verified.',
        aiDeclaration: {
          present: false,
          summary: 'Not available because parsing failed on malformed asset or manifest bytes.',
        },
        activeManifest: null,
        validationFailures: [
          {
            code: 'asset.malformed',
            explanation: truncateText(rawMsg, 220),
          },
        ],
        validationInformational: [],
        validationSuccesses: [],
        disclosures: STANDARD_DISCLOSURES,
        errorCode: 'MALFORMED_ASSET',
      };
    }

    return {
      httpStatus: 500,
      status: 'validation_unavailable',
      analysisType: 'c2pa',
      sdk: C2PA_SDK_LABEL,
      verifiedAt,
      message:
        'Content Credentials verification is unavailable due to a server-side C2PA reader error.',
      detectedFormat: detected.mimeType,
      cryptographicIntegrity: 'unavailable',
      cryptographicIntegrityNote: 'Verification could not be completed by the C2PA SDK.',
      signerTrust: 'unknown',
      signerTrustNote: 'Unknown.',
      aiDeclaration: {
        present: false,
        summary: 'Not evaluated because C2PA verification was unavailable.',
      },
      activeManifest: null,
      validationFailures: [],
      validationInformational: [],
      validationSuccesses: [],
      disclosures: STANDARD_DISCLOSURES,
      errorCode: 'C2PA_READER_UNAVAILABLE',
    };
  }
}
