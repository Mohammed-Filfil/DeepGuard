/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
  ActiveRouteState,
  DocumentToolId,
  ImageToolId,
  NavSection,
  SessionCheckEntry,
  TextToolId,
  UrlToolId,
} from './types';
import { Header } from './components/Header';
import { Dashboard } from './components/Dashboard';
import { ImageAnalysis } from './components/ImageAnalysis';
import { VideoAnalysis } from './components/VideoAnalysis';
import { TextAnalysis } from './components/TextAnalysis';
import { UrlAnalysis } from './components/UrlAnalysis';
import { DocumentAnalysis } from './components/DocumentAnalysis';
import { Reports } from './components/Reports';
import { Footer } from './components/Footer';

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [imageTool, setImageTool] = useState<ImageToolId>('detection');
  const [textTool, setTextTool] = useState<TextToolId>('phishing-text');
  const [urlTool, setUrlTool] = useState<UrlToolId>('url-check');
  const [documentTool, setDocumentTool] = useState<DocumentToolId>('email');
  const [prefillUrl, setPrefillUrl] = useState<string | undefined>(undefined);
  const [prefillNonce, setPrefillNonce] = useState<number>(0);
  const [sessionEntries, setSessionEntries] = useState<SessionCheckEntry[]>([]);

  const handleSelectDataType = (route: ActiveRouteState) => {
    setActiveSection(route.section);
    if (route.imageTool) setImageTool(route.imageTool);
    if (route.textTool) setTextTool(route.textTool);
    if (route.urlTool) setUrlTool(route.urlTool);
    if (route.documentTool) setDocumentTool(route.documentTool);
    if (route.prefillUrl !== undefined) {
      setPrefillUrl(route.prefillUrl);
      setPrefillNonce((n) => n + 1);
    } else {
      setPrefillUrl(undefined);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateSection = (section: NavSection) => {
    setPrefillUrl(undefined);
    setActiveSection(section);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBackHome = () => {
    setPrefillUrl(undefined);
    setActiveSection('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCheckDecodedUrl = (url: string) => {
    setPrefillUrl(url);
    setPrefillNonce((n) => n + 1);
    setUrlTool('url-check');
    setActiveSection('url');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRecordCheck = (entry: SessionCheckEntry) => {
    setSessionEntries((prev) => [entry, ...prev]);
  };

  return (
    <div className="min-h-screen bg-[#080d1a] text-slate-100 flex flex-col selection:bg-teal-500 selection:text-white">
      <Header
        activeSection={activeSection}
        onNavigate={handleNavigateSection}
        sessionCheckCount={sessionEntries.length}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {activeSection === 'dashboard' && (
          <Dashboard onSelectDataType={handleSelectDataType} />
        )}
        {activeSection === 'image' && (
          <ImageAnalysis
            activeTool={imageTool}
            onToolChange={setImageTool}
            onBackHome={handleBackHome}
            onCheckDecodedUrl={handleCheckDecodedUrl}
            onRecordCheck={handleRecordCheck}
          />
        )}
        {activeSection === 'video' && (
          <VideoAnalysis
            onBackHome={handleBackHome}
            onRecordCheck={handleRecordCheck}
          />
        )}
        {activeSection === 'text' && (
          <TextAnalysis
            activeTool={textTool}
            onToolChange={setTextTool}
            onBackHome={handleBackHome}
            onRecordCheck={handleRecordCheck}
          />
        )}
        {activeSection === 'url' && (
          <UrlAnalysis
            activeTool={urlTool}
            onToolChange={setUrlTool}
            prefillUrl={prefillUrl}
            prefillNonce={prefillNonce}
            onConsumePrefill={() => setPrefillUrl(undefined)}
            onBackHome={handleBackHome}
            onRecordCheck={handleRecordCheck}
          />
        )}
        {activeSection === 'documents' && (
          <DocumentAnalysis
            activeTool={documentTool}
            onToolChange={setDocumentTool}
            onBackHome={handleBackHome}
            onRecordCheck={handleRecordCheck}
          />
        )}
        {activeSection === 'reports' && (
          <Reports
            entries={sessionEntries}
            onClearEntries={() => setSessionEntries([])}
            onBackHome={handleBackHome}
          />
        )}
      </main>

      <Footer />
    </div>
  );
}
