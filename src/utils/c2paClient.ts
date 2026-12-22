import { C2paVerificationResponse } from '../types';

export async function verifyImageC2pa(file: File): Promise<{
  ok: boolean;
  data: C2paVerificationResponse;
}> {
  const formData = new FormData();
  formData.append('image', file);

  const response = await fetch('/api/analyze/image/c2pa', {
    method: 'POST',
    body: formData,
  });

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const preview = await response.text();
    throw new Error(
      `Server returned unexpected response (status ${response.status}): ${preview.slice(0, 120)}...`
    );
  }

  const data = (await response.json()) as C2paVerificationResponse;
  return { ok: response.ok, data };
}
