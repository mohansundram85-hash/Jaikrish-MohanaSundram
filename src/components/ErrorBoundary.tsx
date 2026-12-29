import React from 'react';
import { toSafePlayerError } from '../utils/safeError';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: toSafePlayerError(error, 'Unexpected application error.', 'social'),
    };
  }

  public componentDidCatch(error: Error): void {
    console.error('Application ErrorBoundary caught:', error);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#132A2E] text-[#FAF8F3] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#FAF8F3] text-[#1C2326] rounded-xl p-8 shadow-2xl">
            <h1 className="font-display text-2xl font-semibold mb-2">Something went wrong</h1>
            <p className="text-sm text-[#566166] mb-6 leading-relaxed">
              The board encountered an unexpected issue. Your saved progress remains safe.
            </p>
            <p className="text-xs font-mono text-[#566166] bg-[#F2ECE1] rounded-md p-3 mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-2.5 px-4 rounded-lg bg-[#132A2E] text-[#FAF8F3] text-sm font-semibold hover:bg-[#1C3C42] transition-colors cursor-pointer"
            >
              Reload Game
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
