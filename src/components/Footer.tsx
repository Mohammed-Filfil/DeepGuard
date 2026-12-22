import React from 'react';
import { Shield } from 'lucide-react';

export const Footer: React.FC = () => {
  return (
    <footer className="mt-16 border-t border-slate-800/80 bg-[#070c18] py-7 text-slate-400 text-xs">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-teal-500/10 border border-teal-500/20 flex items-center justify-center text-teal-400">
            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
          </div>
          <span className="font-semibold text-white">
            Deep<span className="text-teal-400">Guard</span>
          </span>
          <span className="text-slate-500" aria-hidden="true">·</span>
          <span>University Prototype</span>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span>No files or submitted text are stored permanently.</span>
        </div>
      </div>
    </footer>
  );
};
