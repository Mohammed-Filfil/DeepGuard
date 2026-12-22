/**
 * Shared File, Hash & URL Validation Utilities
 */

export async function computeFileSha256(file: File): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    return 'SHA-256 unavailable in this browser context';
  }
  const buffer = await file.arrayBuffer();
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateHttpUrl(raw: string): { valid: boolean; parsed?: URL; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a URL to inspect.' };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        error: `Unsupported protocol "${parsed.protocol}". Only http:// and https:// URLs are accepted.`,
      };
    }
    if (!parsed.hostname) {
      return { valid: false, error: 'The URL must include a valid hostname.' };
    }
    return { valid: true, parsed };
  } catch {
    return {
      valid: false,
      error: 'Invalid URL format. Include the scheme, such as https://example.com/path.',
    };
  }
}

export function validateDomainOrUrl(raw: string): { valid: boolean; host?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter an official domain (e.g., university.edu).' };
  }
  try {
    const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { valid: false, error: 'Enter a valid domain name such as example.com.' };
    }
    return { valid: true, host: parsed.hostname.toLowerCase() };
  } catch {
    return { valid: false, error: 'Enter a valid domain name such as example.com.' };
  }
}
