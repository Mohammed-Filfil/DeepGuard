import React from 'react';
import { ActiveRouteState } from '../types';
import { Image as ImageIcon, Video, FileText, Link2, FolderOpen, ArrowRight } from 'lucide-react';

interface DashboardProps {
  onSelectDataType: (route: ActiveRouteState) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ onSelectDataType }) => {
  const dataTypeCards: {
    id: 'image' | 'video' | 'text' | 'url' | 'documents';
    title: string;
    description: string;
    icon: React.ReactNode;
    route: ActiveRouteState;
  }[] = [
    {
      id: 'image',
      title: 'Image',
      description:
        'Upload an image once to check for AI generation, inspect EXIF metadata, decode QR codes, run screenshot phishing analysis, redact sensitive areas, verify Content Credentials, or review image quality.',
      icon: <ImageIcon className="w-6 h-6 text-teal-400" aria-hidden="true" />,
      route: { section: 'image', imageTool: 'detection' },
    },
    {
      id: 'video',
      title: 'Video',
      description:
        'Upload a short video clip to preview playback and run sampled-frame deepfake inspection.',
      icon: <Video className="w-6 h-6 text-teal-400" aria-hidden="true" />,
      route: { section: 'video' },
    },
    {
      id: 'text',
      title: 'Text',
      description:
        'Paste messages or copy to evaluate sentiment, detect toxic language, compare text revisions, check for phishing cues, and inspect hidden Unicode characters.',
      icon: <FileText className="w-6 h-6 text-teal-400" aria-hidden="true" />,
      route: { section: 'text', textTool: 'phishing-text' },
    },
    {
      id: 'url',
      title: 'URL',
      description:
        'Enter a link to check threat lists, examine suspicious URL structures, or compare against an official domain.',
      icon: <Link2 className="w-6 h-6 text-teal-400" aria-hidden="true" />,
      route: { section: 'url', urlTool: 'url-check' },
    },
    {
      id: 'documents',
      title: 'Documents',
      description:
        'Inspect .eml email files and text-based PDFs, review extracted content, and check phishing indicators and links.',
      icon: <FolderOpen className="w-6 h-6 text-teal-400" aria-hidden="true" />,
      route: { section: 'documents', documentTool: 'email' },
    },
  ];

  return (
    <div className="max-w-4xl mx-auto py-8 sm:py-12 space-y-10">
      <section className="text-center space-y-3 max-w-2xl mx-auto">
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white text-balance">
          What would you like to analyze?
        </h1>
        <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
          Choose an input type below to open its workspace and switch between analysis tools without re-entering your content.
        </p>
      </section>

      <section aria-label="Select input data type" className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        {dataTypeCards.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => onSelectDataType(card.route)}
            className="group text-left rounded-2xl border border-slate-800 bg-[#0c1328] p-6 sm:p-7 flex flex-col justify-between gap-6 hover:border-teal-500/50 hover:bg-[#0e1730] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center">
                {card.icon}
              </div>

              <div className="space-y-2">
                <h2 className="text-xl font-bold text-white group-hover:text-teal-300 transition-colors">
                  {card.title}
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {card.description}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-sm font-medium text-teal-400">
              <span>Open {card.title} Workspace</span>
              <ArrowRight
                className="w-4 h-4 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </div>
          </button>
        ))}
      </section>
    </div>
  );
};
