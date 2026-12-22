import React, { useState } from 'react';
import { NavSection } from '../types';
import {
  Shield,
  Home,
  Image as ImageIcon,
  Video,
  FileText,
  Link2,
  FolderOpen,
  FileSpreadsheet,
  Menu,
  X,
} from 'lucide-react';

interface HeaderProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  sessionCheckCount: number;
}

export const Header: React.FC<HeaderProps> = ({
  activeSection,
  onNavigate,
  sessionCheckCount,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: { id: NavSection; label: string; icon: React.ReactNode }[] = [
    { id: 'dashboard', label: 'Home', icon: <Home className="w-4 h-4 shrink-0" aria-hidden="true" /> },
    { id: 'image', label: 'Image', icon: <ImageIcon className="w-4 h-4 shrink-0" aria-hidden="true" /> },
    { id: 'video', label: 'Video', icon: <Video className="w-4 h-4 shrink-0" aria-hidden="true" /> },
    { id: 'text', label: 'Text', icon: <FileText className="w-4 h-4 shrink-0" aria-hidden="true" /> },
    { id: 'url', label: 'URL', icon: <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" /> },
    { id: 'documents', label: 'Documents', icon: <FolderOpen className="w-4 h-4 shrink-0" aria-hidden="true" /> },
    { id: 'reports', label: 'Reports', icon: <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" /> },
  ];

  const handleNavClick = (id: NavSection) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-50 bg-[#091024]/95 backdrop-blur-md border-b border-slate-800/90">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-4 h-16">
          {/* Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleNavClick('dashboard')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 rounded-lg py-1 pr-2"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center">
              <Shield className="w-4 h-4 text-white" aria-hidden="true" />
            </div>
            <span className="text-lg font-bold tracking-tight text-white">
              Deep<span className="text-teal-400">Guard</span>
            </span>
          </button>

          {/* Unified Desktop Navigation */}
          <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-1">
            {navItems.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                    isActive
                      ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  <span className={isActive ? 'text-teal-400' : 'text-slate-400'}>{item.icon}</span>
                  <span>{item.label}</span>
                  {item.id === 'reports' && sessionCheckCount > 0 && (
                    <span className="font-mono tabular-nums text-xs text-teal-300">
                      ({sessionCheckCount})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Mobile Menu Toggle */}
          <div className="flex lg:hidden">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle navigation menu"
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile Navigation"
          className="lg:hidden border-b border-slate-800 bg-[#0b1328] px-4 pt-2 pb-4 shadow-2xl"
        >
          <div className="space-y-1">
            {navItems.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                    isActive
                      ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <span className={isActive ? 'text-teal-400' : 'text-slate-400'}>{item.icon}</span>
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'reports' && sessionCheckCount > 0 && (
                    <span className="font-mono tabular-nums text-xs text-teal-300">
                      ({sessionCheckCount})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
};
