import { PhishingAnalysisResponse } from '../types';
import {
  analyzeEnglishPhishingWithGroq,
  MAX_PHISHING_TEXT_LENGTH,
} from '../services/groqPhishingService';

export { MAX_PHISHING_TEXT_LENGTH };

export async function processPhishingAnalysis(
  rawText?: unknown
): Promise<PhishingAnalysisResponse & { httpStatus: number }> {
  return analyzeEnglishPhishingWithGroq(rawText);
}
