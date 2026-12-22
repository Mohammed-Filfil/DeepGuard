import React, { useEffect, useRef, useState } from 'react';
import {
  GlobeLock,
  GitBranch,
  Scale,
  AlertCircle,
  Loader2,
  Info,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { SessionCheckEntry, UrlToolId } from '../types';
import { StatusBadge } from './shared/StatusBadge';
import { WorkspaceHeader } from './shared/WorkspaceHeader';
import { UrlCheckResultPanel } from './shared/UrlCheckResultPanel';
import { validateHttpUrl } from '../utils/fileUtils';
import { checkUrlSafety, UrlCheckApiResponse } from '../utils/urlCheckClient';
import {
  analyzeUrlStructureLocally,
  UrlStructureAnalysisResult,
} from '../utils/urlStructure';
import {
  BrandImpersonationResult,
  checkBrandImpersonationLocally,
} from '../utils/brandImpersonation';
import { DownloadReportButton } from './shared/DownloadReportButton';
import {
  buildBrandCheckReportRecord,
  buildUrlCheckReportRecord,
  buildUrlStructureReportRecord,
} from '../utils/reportBuilders';

interface UrlAnalysisProps {
  activeTool: UrlToolId;
  onToolChange: (tool: UrlToolId) => void;
  prefillUrl?: string;
  prefillNonce?: number;
  onConsumePrefill?: () => void;
  onBackHome: () => void;
  onRecordCheck: (entry: SessionCheckEntry) => void;
}

export const UrlAnalysis: React.FC<UrlAnalysisProps> = ({
  activeTool,
  onToolChange,
  prefillUrl,
  prefillNonce = 0,
  onConsumePrefill,
  onBackHome,
  onRecordCheck,
}) => {
  const [urlInput, setUrlInput] = useState<string>(prefillUrl || '');
  const [urlValidationError, setUrlValidationError] = useState<string | null>(null);

  // Separate preserved results for each URL tool
  const urlCheckRequestIdRef = useRef<number>(0);
  const [isUrlCheckLoading, setIsUrlCheckLoading] = useState<boolean>(false);
  const [urlCheckResult, setUrlCheckResult] = useState<UrlCheckApiResponse | null>(null);
  const [urlCheckNetworkError, setUrlCheckNetworkError] = useState<string | null>(null);

  const [urlStructureResult, setUrlStructureResult] =
    useState<UrlStructureAnalysisResult | null>(null);
  const [urlStructureError, setUrlStructureError] = useState<string | null>(null);

  // Brand Impersonation specific setting (second input)
  const [officialDomainInput, setOfficialDomainInput] = useState<string>('');
  const [brandValidationError, setBrandValidationError] = useState<string | null>(null);
  const [brandComparisonResult, setBrandComparisonResult] =
    useState<BrandImpersonationResult | null>(null);

  useEffect(() => {
    if (prefillUrl) {
      urlCheckRequestIdRef.current += 1;
      setUrlInput(prefillUrl);
      setUrlValidationError(null);
      setUrlCheckResult(null);
      setUrlCheckNetworkError(null);
      setIsUrlCheckLoading(false);
      setUrlStructureResult(null);
      setUrlStructureError(null);
      setBrandComparisonResult(null);
      setBrandValidationError(null);
      onConsumePrefill?.();
    }
  }, [prefillUrl, prefillNonce, onConsumePrefill]);

  useEffect(() => {
    return () => {
      urlCheckRequestIdRef.current += 1;
    };
  }, []);

  const tools: { id: UrlToolId; label: string; icon: React.ReactNode }[] = [
    {
      id: 'url-check',
      label: 'Malicious URL Checking',
      icon: <GlobeLock className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'url-structure',
      label: 'Suspicious URL Structure',
      icon: <GitBranch className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'brand-check',
      label: 'Brand Impersonation Check',
      icon: <Scale className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
  ];

  const handleClearUrl = () => {
    urlCheckRequestIdRef.current += 1;
    setUrlInput('');
    setUrlValidationError(null);
    setBrandValidationError(null);
    setIsUrlCheckLoading(false);
    setUrlCheckResult(null);
    setUrlCheckNetworkError(null);
    setUrlStructureResult(null);
    setUrlStructureError(null);
    setBrandComparisonResult(null);
  };

  const handleCheckUrl = async () => {
    const validation = validateHttpUrl(urlInput);
    if (!validation.valid || !validation.parsed) {
      setUrlValidationError(validation.error || 'Invalid URL.');
      return;
    }
    if (validation.parsed.username !== '' || validation.parsed.password !== '') {
      setUrlValidationError('URLs containing embedded usernames or passwords are not permitted.');
      return;
    }

    setUrlValidationError(null);
    const requestId = ++urlCheckRequestIdRef.current;
    setIsUrlCheckLoading(true);
    setUrlCheckResult(null);
    setUrlCheckNetworkError(null);

    try {
      const result = await checkUrlSafety(validation.parsed.href);
      if (urlCheckRequestIdRef.current !== requestId) return;

      setUrlCheckResult(result);
      onRecordCheck({
        id: `${Date.now()}-url-check`,
        featureName: 'Malicious URL Checking',
        section: 'url',
        outcome:
          result.status === 'not_configured'
            ? 'unconfigured'
            : result.status === 'error'
            ? 'failed'
            : 'completed',
        timestamp: result.checkedAt,
        message: result.message,
        detectorOrProvider: 'Google Safe Browsing v4 (/api/url/check)',
        inputSummary: validation.parsed.hostname,
        reportRecord:
          (await buildUrlCheckReportRecord({
            url: validation.parsed.href,
            result,
          })) || undefined,
      });
    } catch (err: unknown) {
      if (urlCheckRequestIdRef.current !== requestId) return;
      const msg =
        err instanceof Error ? err.message : 'Network error communicating with URL safety endpoint.';
      setUrlCheckNetworkError(msg);
      onRecordCheck({
        id: `${Date.now()}-url-check-err`,
        featureName: 'Malicious URL Checking',
        section: 'url',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Google Safe Browsing v4 (/api/url/check)',
        inputSummary: validation.parsed.hostname,
        reportRecord:
          (await buildUrlCheckReportRecord({
            url: validation.parsed.href,
            errorMessage: msg,
          })) || undefined,
      });
    } finally {
      if (urlCheckRequestIdRef.current === requestId) {
        setIsUrlCheckLoading(false);
      }
    }
  };

  const handleAnalyzeStructure = async () => {
    setUrlValidationError(null);
    const outcome = analyzeUrlStructureLocally(urlInput);
    if (outcome.status === 'error') {
      setUrlStructureResult(null);
      setUrlStructureError(outcome.message);
      setUrlValidationError(outcome.message);
      return;
    }

    setUrlStructureError(null);
    setUrlStructureResult(outcome);
    onRecordCheck({
      id: `${Date.now()}-url-struct`,
      featureName: 'Suspicious URL Structure Analysis',
      section: 'url',
      outcome: 'completed',
      timestamp: outcome.inspectedAt,
      message:
        outcome.triggeredCount === 0
          ? 'No monitored structural indicators triggered.'
          : `${outcome.triggeredCount} structural indicator(s) triggered for review.`,
      detectorOrProvider: 'Local URL Structure Analyzer (URL API + tldts)',
      inputSummary: outcome.asciiHostname,
      reportRecord: await buildUrlStructureReportRecord(urlInput, outcome),
    });
  };

  const handleCompareDomains = () => {
    const outcome = checkBrandImpersonationLocally(urlInput, officialDomainInput);
    if (outcome.status === 'error') {
      setBrandComparisonResult(null);
      setBrandValidationError(outcome.message);
      if (outcome.field === 'candidate') {
        setUrlValidationError(outcome.message);
      }
      return;
    }

    setUrlValidationError(null);
    setBrandValidationError(null);
    setBrandComparisonResult(outcome);

    onRecordCheck({
      id: `${Date.now()}-brand`,
      featureName: 'Brand Impersonation Check',
      section: 'url',
      outcome: 'completed',
      timestamp: outcome.checkedAt,
      message: outcome.relationshipLabel,
      detectorOrProvider: 'Local Domain Comparison (tldts + Levenshtein)',
      inputSummary: `${outcome.candidate.asciiHostname} vs ${outcome.official.asciiHostname}`,
      reportRecord: buildBrandCheckReportRecord(outcome),
    });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 py-2">
      {/* 1. Title & Back to Home */}
      <WorkspaceHeader
        title="URL Analysis"
        subtitle="Enter a URL once and switch between threat checking, structural indicators, and brand impersonation comparison."
        onBackHome={onBackHome}
      />

      {/* 2. Shared URL Input Area */}
      <section aria-label="Shared URL input" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-3">
        <label htmlFor="shared-url-workspace-input" className="block text-xs font-medium text-slate-300">
          URL to Analyze
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="shared-url-workspace-input"
            type="url"
            value={urlInput}
            onChange={(e) => {
              urlCheckRequestIdRef.current += 1;
              setUrlInput(e.target.value);
              setUrlCheckResult(null);
              setUrlCheckNetworkError(null);
              setIsUrlCheckLoading(false);
              setUrlStructureResult(null);
              setUrlStructureError(null);
              setBrandComparisonResult(null);
              if (urlValidationError) setUrlValidationError(null);
              if (brandValidationError) setBrandValidationError(null);
            }}
            placeholder="https://example.com/account/login"
            className="flex-1 rounded-xl bg-slate-950/90 border border-slate-700/80 px-4 py-2.5 text-sm font-mono text-slate-100 placeholder-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          />
          {urlInput && (
            <button
              type="button"
              onClick={handleClearUrl}
              className="px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-300 shrink-0"
            >
              Clear
            </button>
          )}
        </div>

        {urlValidationError && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/30 bg-red-950/20 p-3.5 text-xs text-red-200 flex items-center gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
            <span>{urlValidationError}</span>
          </div>
        )}
      </section>

      {/* 3. Compact Tool Selector */}
      <div
        role="tablist"
        aria-label="URL analysis tools"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-slate-900/90 border border-slate-800"
      >
        {tools.map((tool) => {
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onToolChange(tool.id)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                isActive
                  ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              {tool.icon}
              <span>{tool.label}</span>
            </button>
          );
        })}
      </div>

      {/* 4 & 5. Selected Tool Settings, Action & Results */}
      {activeTool === 'url-check' && (
        <section role="tabpanel" aria-label="Malicious URL Checking" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Malicious URL Checking</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Checks URL threat lists via Google Safe Browsing v4 and reports &quot;No known threat found. This does not guarantee that the URL is safe.&quot; when no match is returned.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleCheckUrl}
                disabled={!urlInput.trim() || isUrlCheckLoading}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
              >
                {isUrlCheckLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Checking URL...</span>
                  </>
                ) : (
                  <>
                    <GlobeLock className="w-4 h-4" aria-hidden="true" />
                    <span>Check URL</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-xs text-slate-400 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-teal-400 shrink-0" aria-hidden="true" />
              <span>Checking this URL submits it to Google Safe Browsing through the DeepGuard server without visiting the link.</span>
            </p>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            <UrlCheckResultPanel result={urlCheckResult} networkError={urlCheckNetworkError} />

            {!urlCheckResult && !urlCheckNetworkError && !isUrlCheckLoading && (
              <p className="text-xs text-slate-400">
                Click &quot;Check URL&quot; to query Google Safe Browsing threat lists for the URL entered above.
              </p>
            )}

            {(urlCheckResult || urlCheckNetworkError) && (
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-url-safety-check"
                  buildRecord={() =>
                    buildUrlCheckReportRecord({
                      url: urlInput.trim(),
                      result: urlCheckResult,
                      errorMessage: urlCheckNetworkError,
                    })
                  }
                />
              </div>
            )}
          </div>
        </section>
      )}

      {activeTool === 'url-structure' && (
        <section role="tabpanel" aria-label="Suspicious URL Structure Analysis" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Suspicious URL Structure Analysis</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Inspects URL structure locally using the browser URL API and <span className="font-mono">tldts</span> without visiting the link, resolving DNS, or following redirects.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Reports structural indicators for review, not proof of phishing. The absence of structural indicators does not guarantee that a URL is safe.
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={handleAnalyzeStructure}
              disabled={!urlInput.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              <GitBranch className="w-4 h-4" aria-hidden="true" />
              <span>Analyze URL Structure</span>
            </button>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            {urlStructureError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Unable to inspect URL structure</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{urlStructureError}</p>
                </div>
              </div>
            )}

            {!urlStructureResult && !urlStructureError && (
              <p className="text-xs text-slate-400">
                Click &quot;Analyze URL Structure&quot; to inspect hostname parsing, registrable domain extraction, and structural rule indicators locally.
              </p>
            )}

            {urlStructureResult && (
              <div role="status" aria-live="polite" className="space-y-5">
                <div
                  className={`rounded-xl border p-4 text-xs sm:text-sm flex items-start gap-2.5 ${
                    urlStructureResult.triggeredCount > 0
                      ? 'border-amber-500/40 bg-amber-950/20 text-amber-100'
                      : 'border-slate-700 bg-slate-900/80 text-slate-200'
                  }`}
                >
                  {urlStructureResult.triggeredCount > 0 ? (
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div>
                    <p className="font-semibold">
                      {urlStructureResult.triggeredCount === 0
                        ? 'No monitored structural indicators triggered.'
                        : `${urlStructureResult.triggeredCount} structural indicator(s) triggered for review.`}
                    </p>
                    <p className="text-xs text-slate-300 mt-0.5">
                      {urlStructureResult.triggeredCount === 0
                        ? 'No monitored structural heuristics matched; this does not guarantee the destination is safe.'
                        : 'Triggered rules are structural indicators only and do not prove phishing or malicious intent.'}
                    </p>
                  </div>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/60 space-y-1">
                    <dt className="text-slate-400">Hostname (ASCII)</dt>
                    <dd className="font-mono text-slate-100 break-all">
                      {urlStructureResult.asciiHostname}
                    </dd>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/60 space-y-1">
                    <dt className="text-slate-400">Registrable Domain (tldts)</dt>
                    <dd className="font-mono text-teal-300 break-all">
                      {urlStructureResult.registrableDomain || (urlStructureResult.isIpHost ? 'N/A (IP host)' : 'Unavailable')}
                    </dd>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/60 space-y-1">
                    <dt className="text-slate-400">Scheme &amp; Subdomain Depth</dt>
                    <dd className="font-mono tabular-nums text-slate-100">
                      {urlStructureResult.scheme} · {urlStructureResult.subdomainDepth} subdomain(s)
                    </dd>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/60 space-y-1">
                    <dt className="text-slate-400">URL Length</dt>
                    <dd className="font-mono tabular-nums text-slate-100">
                      {urlStructureResult.rawUrlLength.toLocaleString()} chars
                    </dd>
                  </div>
                </dl>

                {urlStructureResult.unicodeHostname !== urlStructureResult.asciiHostname && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs">
                    <span className="text-slate-400">Decoded Unicode Hostname: </span>
                    <span className="font-mono text-amber-200 break-all">
                      {urlStructureResult.unicodeHostname}
                    </span>
                  </div>
                )}

                <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-slate-900/70 text-slate-300">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Rule Indicator &amp; Threshold</th>
                        <th className="py-2.5 px-4 font-semibold">Observed &amp; Explanation</th>
                        <th className="py-2.5 px-4 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 text-slate-300">
                      {urlStructureResult.rules.map((rule) => (
                        <tr key={rule.id} className="align-top">
                          <td className="py-3 px-4 space-y-1">
                            <div className="font-medium text-slate-100">{rule.label}</div>
                            <div className="text-[11px] text-slate-400">
                              Threshold: {rule.threshold}
                            </div>
                          </td>
                          <td className="py-3 px-4 space-y-1">
                            <div className="font-mono text-[11px] text-slate-200 break-all">
                              {rule.observed}
                            </div>
                            <p className="text-slate-400 leading-relaxed">{rule.explanation}</p>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {rule.triggered ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40 font-medium">
                                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                <span>Triggered</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-700 font-medium">
                                <span>Not triggered</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {urlStructureResult && (
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-url-structure"
                  buildRecord={() =>
                    buildUrlStructureReportRecord(urlInput, urlStructureResult)
                  }
                />
              </div>
            )}
          </div>
        </section>
      )}

      {activeTool === 'brand-check' && (
        <section role="tabpanel" aria-label="Brand Impersonation Check" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Brand Impersonation Check</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Compares the candidate URL above against a user-supplied official domain locally using <span className="font-mono">tldts</span> and edit-distance matching without visiting either address.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              You must supply the correct official domain for comparison. DeepGuard does not assume which domain is official, does not generate probability scores, and does not perform comprehensive Unicode confusable/homoglyph detection beyond ASCII edit distance and Punycode/Unicode display.
            </p>
          </div>

          <div className="space-y-3">
            <label htmlFor="official-domain-workspace-input" className="block text-xs font-medium text-slate-300">
              Official Domain (user-supplied)
            </label>
            <input
              id="official-domain-workspace-input"
              type="text"
              value={officialDomainInput}
              onChange={(e) => {
                setOfficialDomainInput(e.target.value);
                setBrandComparisonResult(null);
                if (brandValidationError) setBrandValidationError(null);
              }}
              placeholder="university.edu or https://university.edu"
              className="w-full sm:max-w-md rounded-xl bg-slate-950/90 border border-slate-700/80 px-4 py-2.5 text-sm font-mono text-slate-100 placeholder-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            />

            {brandValidationError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-3.5 text-xs text-red-200 flex items-center gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
                <span>{brandValidationError}</span>
              </div>
            )}

            <div>
              <button
                type="button"
                onClick={handleCompareDomains}
                disabled={!urlInput.trim() || !officialDomainInput.trim()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
              >
                <Scale className="w-4 h-4" aria-hidden="true" />
                <span>Compare Domains</span>
              </button>
            </div>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            {!brandComparisonResult && (
              <p className="text-xs text-slate-400">
                Enter both a candidate URL above and an official domain here, then click &quot;Compare Domains&quot;.
              </p>
            )}

            {brandComparisonResult && (
              <div role="status" aria-live="polite" className="space-y-4">
                {/* Domain Relationship Summary */}
                <div
                  className={`rounded-xl border p-4 text-xs sm:text-sm flex items-start gap-2.5 ${
                    brandComparisonResult.relationship === 'different_domain'
                      ? 'border-amber-500/40 bg-amber-950/20 text-amber-100'
                      : 'border-emerald-500/40 bg-emerald-950/20 text-emerald-100'
                  }`}
                >
                  {brandComparisonResult.relationship === 'different_domain' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div>
                    <p className="font-semibold">{brandComparisonResult.relationshipLabel}</p>
                    <p className="text-xs text-slate-200 mt-0.5">
                      {brandComparisonResult.relationshipSummary}
                    </p>
                  </div>
                </div>

                {/* Candidate vs Official Side-by-Side (Unicode + ASCII/Punycode + Registrable Domain) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-2">
                    <div className="font-semibold text-slate-200 pb-1.5 border-b border-slate-800">
                      Candidate URL Host
                    </div>
                    <dl className="space-y-1.5">
                      <div>
                        <dt className="text-slate-400">ASCII / Punycode Hostname</dt>
                        <dd className="font-mono text-slate-100 break-all">
                          {brandComparisonResult.candidate.asciiHostname}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Unicode Hostname</dt>
                        <dd className="font-mono text-slate-200 break-all">
                          {brandComparisonResult.candidate.unicodeHostname}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Registrable Domain (tldts)</dt>
                        <dd className="font-mono text-teal-300 break-all">
                          {brandComparisonResult.candidate.registrableDomain ||
                            (brandComparisonResult.candidate.isIp ? 'N/A (IP address)' : 'Unavailable')}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-2">
                    <div className="font-semibold text-slate-200 pb-1.5 border-b border-slate-800">
                      Official Domain (User-Supplied)
                    </div>
                    <dl className="space-y-1.5">
                      <div>
                        <dt className="text-slate-400">ASCII / Punycode Hostname</dt>
                        <dd className="font-mono text-slate-100 break-all">
                          {brandComparisonResult.official.asciiHostname}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Unicode Hostname</dt>
                        <dd className="font-mono text-slate-200 break-all">
                          {brandComparisonResult.official.unicodeHostname}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-400">Registrable Domain (tldts)</dt>
                        <dd className="font-mono text-teal-300 break-all">
                          {brandComparisonResult.official.registrableDomain || 'Unavailable'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>

                {/* Edit Distance & Brand Mention Indicators */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">Spelling Similarity (Levenshtein)</span>
                      {brandComparisonResult.editDistance.similarSpelling ? (
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40 font-medium">
                          Similar Spelling
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-700 font-medium">
                          No close typo match
                        </span>
                      )}
                    </div>
                    <dl className="space-y-1 font-mono tabular-nums text-slate-300">
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-400 font-sans">Primary Label Edit Distance</dt>
                        <dd>
                          {brandComparisonResult.editDistance.primaryLabelDistance !== null
                            ? `${brandComparisonResult.editDistance.primaryLabelDistance} (${brandComparisonResult.editDistance.candidatePrimaryLabel} vs ${brandComparisonResult.editDistance.officialPrimaryLabel})`
                            : 'N/A'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-400 font-sans">Registrable Domain Distance</dt>
                        <dd>
                          {brandComparisonResult.editDistance.registrableDistance !== null
                            ? `${brandComparisonResult.editDistance.registrableDistance} edit(s)`
                            : 'N/A'}
                        </dd>
                      </div>
                    </dl>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      {brandComparisonResult.editDistance.thresholdDescription}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">Brand Text in Unrelated Host / Path</span>
                      {brandComparisonResult.brandTextInUnrelatedLocation.detected ? (
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40 font-medium">
                          Indicator Found
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-700 font-medium">
                          None found
                        </span>
                      )}
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      {brandComparisonResult.brandTextInUnrelatedLocation.note}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {brandComparisonResult && (
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-brand-impersonation"
                  buildRecord={() => buildBrandCheckReportRecord(brandComparisonResult)}
                />
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
