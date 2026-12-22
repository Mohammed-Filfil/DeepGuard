import React, { useRef, useState } from 'react';
import { Upload, AlertCircle } from 'lucide-react';

interface FileUploadZoneProps {
  accept: string;
  title: string;
  formatsLabel: string;
  maxSizeLabel: string;
  helperNote?: string;
  icon?: React.ReactNode;
  onFileSelected: (file: File) => void;
  validationError?: string | null;
  inputId: string;
}

export const FileUploadZone: React.FC<FileUploadZoneProps> = ({
  accept,
  title,
  formatsLabel,
  maxSizeLabel,
  helperNote,
  icon,
  onFileSelected,
  validationError,
  inputId,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      onFileSelected(e.target.files[0]);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      onFileSelected(e.dataTransfer.files[0]);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      inputRef.current?.click();
    }
  };

  return (
    <div className="space-y-3">
      <div
        role="button"
        tabIndex={0}
        aria-label={title}
        onKeyDown={handleKeyDown}
        onDrop={handleDrop}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onClick={() => inputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-7 sm:p-10 text-center cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
          isDragging
            ? 'border-teal-400 bg-teal-950/20'
            : 'border-slate-700/80 hover:border-teal-500/60 hover:bg-slate-900/50'
        }`}
      >
        <input
          id={inputId}
          ref={inputRef}
          type="file"
          accept={accept}
          onChange={handleFileChange}
          className="hidden"
        />
        <div className="mx-auto w-12 h-12 rounded-xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center text-teal-400 mb-3">
          {icon || <Upload className="w-6 h-6" aria-hidden="true" />}
        </div>
        <h3 className="text-base font-semibold text-white">{title}</h3>
        <p className="mt-1.5 text-xs text-slate-300">
          Supported formats: <span className="font-medium text-white">{formatsLabel}</span>
          <span className="mx-2 text-slate-500" aria-hidden="true">·</span>
          Limit: <span className="font-medium text-teal-300 font-mono tabular-nums">{maxSizeLabel}</span>
        </p>
        {helperNote && (
          <p className="mt-2 text-xs text-slate-400">{helperNote}</p>
        )}
      </div>

      {validationError && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-950/20 p-3.5 text-xs text-red-200 flex items-center gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
          <span>{validationError}</span>
        </div>
      )}
    </div>
  );
};
