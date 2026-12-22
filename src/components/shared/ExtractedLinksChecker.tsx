import React, { useEffect, useRef, useState } from 'react';
import { GlobeLock, Info, Loader2, AlertTriangle } from 'lucide-react';
import { MAX_SAFE_BROWSING_BATCH_URLS } from '../../utils/phishingClient';
import { checkUrlSafety, UrlCheckApiResponse } from '../../utils/urlCheckClient';
import { UrlCheckResultPanel } from './UrlCheckResultPanel';

export interface ReviewableExtractedLink {
  url: string;
  label?: string | null;
  meta?: string;
  labelHostMismatch?: boolean;
}

interface ExtractedLinksCheckerProps {
  links: ReviewableExtractedLink[];
  totalFound?: number;
  linksTruncated?: boolean;
  sourceName: string;
  onUrlChecked?: (url: string, result: UrlCheckApiResponse) => void;
  emptyMessage?: string;
}

interface UrlLookupState {
  result?: UrlCheckApiResponse;
  error?: string;
}

export const ExtractedLinksChecker: React.FC<ExtractedLinksCheckerProps> = ({
  links,
  totalFound,
  linksTruncated = false,
  sourceName,
  onUrlChecked,
  emptyMessage = 'No HTTP or HTTPS links were extracted.',
}) => {
  const [selectedUrls, setSelectedUrls] = useState<string[]>([]);
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [resultsByUrl, setResultsByUrl] = useState<Record<string, UrlLookupState>>({});
  const checkBatchIdRef = useRef<number>(0);

  const linksKey = links.map((l) => l.url).join('\n');

  useEffect(() => {
    checkBatchIdRef.current += 1;
    setIsChecking(false);
    setResultsByUrl({});
    setSelectedUrls(links.slice(0, MAX_SAFE_BROWSING_BATCH_URLS).map((l) => l.url));
  }, [linksKey]);

  useEffect(() => {
    return () => {
      checkBatchIdRef.current += 1;
    };
  }, []);

  const toggleUrl = (url: string) => {
    setSelectedUrls((prev) => {
      if (prev.includes(url)) {
        return prev.filter((item) => item !== url);
      }
      if (prev.length >= MAX_SAFE_BROWSING_BATCH_URLS) {
        return prev;
      }
      return [...prev, url];
    });
  };

  const handleCheckSelected = async () => {
    if (isChecking || selectedUrls.length === 0) return;

    const batchId = ++checkBatchIdRef.current;
    const targets = selectedUrls.slice(0, MAX_SAFE_BROWSING_BATCH_URLS);
    setIsChecking(true);

    try {
      for (const targetUrl of targets) {
        if (checkBatchIdRef.current !== batchId) return;
        try {
          const response = await checkUrlSafety(targetUrl);
          if (checkBatchIdRef.current !== batchId) return;
          setResultsByUrl((prev) => ({
            ...prev,
            [targetUrl]: { result: response },
          }));
          onUrlChecked?.(targetUrl, response);
        } catch (err: unknown) {
          if (checkBatchIdRef.current !== batchId) return;
          const msg =
            err instanceof Error ? err.message : 'Network error checking URL safety.';
          setResultsByUrl((prev) => ({
            ...prev,
            [targetUrl]: { error: msg },
          }));
        }
      }
    } finally {
      if (checkBatchIdRef.current === batchId) {
        setIsChecking(false);
      }
    }
  };

  if (links.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          Links from {sourceName} are displayed strictly as escaped plain text and are never visited or opened automatically. Select up to {MAX_SAFE_BROWSING_BATCH_URLS} URLs and click &quot;Check Selected URLs&quot; to send only those URLs to Google Safe Browsing via the DeepGuard server.
        </p>
      </div>

      {linksTruncated && (
        <p className="text-xs text-amber-300">
          Showing the first {links.length} extracted links
          {typeof totalFound === 'number' ? ` out of ${totalFound}` : ''}.
        </p>
      )}

      <div className="space-y-2.5">
        {links.map((link, idx) => {
          const checked = selectedUrls.includes(link.url);
          const disabledToAdd =
            !checked && selectedUrls.length >= MAX_SAFE_BROWSING_BATCH_URLS;
          const lookup = resultsByUrl[link.url];

          return (
            <div
              key={`${link.url}-${idx}`}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-3"
            >
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={isChecking || disabledToAdd}
                  onChange={() => toggleUrl(link.url)}
                  className="mt-1 h-4 w-4 rounded border-slate-600 bg-slate-900 text-teal-400 focus:ring-teal-400"
                />
                <div className="min-w-0 flex-1 space-y-1 text-xs">
                  {link.label && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-slate-400">Visible Label:</span>
                      <span className="text-slate-100 break-all">{link.label}</span>
                      {link.labelHostMismatch && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40 text-[11px] font-medium">
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          <span>Label domain differs from target URL</span>
                        </span>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-slate-400">Target URL:</span>
                    <span className="font-mono text-teal-300 break-all">{link.url}</span>
                  </div>
                  {link.meta && (
                    <div className="text-[11px] text-slate-400">{link.meta}</div>
                  )}
                </div>
              </label>

              {lookup && (
                <div className="pl-7">
                  <UrlCheckResultPanel
                    result={lookup.result ?? null}
                    networkError={lookup.error ?? null}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleCheckSelected}
          disabled={isChecking || selectedUrls.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
        >
          {isChecking ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Checking Selected URLs...</span>
            </>
          ) : (
            <>
              <GlobeLock className="w-4 h-4" aria-hidden="true" />
              <span>
                Check Selected URLs ({selectedUrls.length}/{MAX_SAFE_BROWSING_BATCH_URLS})
              </span>
            </>
          )}
        </button>

        <span className="text-xs text-slate-400 font-mono tabular-nums">
          {selectedUrls.length} of max {MAX_SAFE_BROWSING_BATCH_URLS} selected
        </span>
      </div>
    </div>
  );
};
