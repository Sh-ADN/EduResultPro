import React from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Download,
  RotateCcw,
} from 'lucide-react';
import { downloadBackupJson } from '../utils/backup';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scope?: 'app' | 'view';
  viewName?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
  showDetails: boolean;
  copied: boolean;
  backupStatus: 'idle' | 'downloading' | 'done' | 'error';
  backupMessage: string | null;
}

export default class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: null,
      showDetails: false,
      copied: false,
      backupStatus: 'idle',
      backupMessage: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    this.setState({
      error,
      componentStack: errorInfo.componentStack ?? null,
    });
  }

  private getFormattedErrorText(): string {
    const { error, componentStack } = this.state;
    const parts: string[] = [];
    if (error) {
      parts.push(`${error.name || 'Error'}: ${error.message || 'Unknown error'}`);
      if (error.stack) {
        parts.push(`\nStack:\n${error.stack}`);
      }
    }
    if (componentStack) {
      parts.push(`\nComponent Stack:${componentStack}`);
    }
    return parts.join('\n') || 'No error details available.';
  }

  private handleDownloadBackup = async () => {
    if (this.state.backupStatus === 'downloading') return;
    this.setState({ backupStatus: 'downloading', backupMessage: null });
    try {
      const { fileName } = await downloadBackupJson();
      this.setState({
        backupStatus: 'done',
        backupMessage: `ব্যাকআপ ডাউনলোড হয়েছে: ${fileName}`,
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'ব্যাকআপ তৈরি করতে সমস্যা হয়েছে।';
      this.setState({
        backupStatus: 'error',
        backupMessage: msg,
      });
    }
  };

  private handleRestart = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleCopyError = async () => {
    const text = this.getFormattedErrorText();
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else if (typeof document !== 'undefined') {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      this.setState({ copied: true });
      setTimeout(() => {
        this.setState({ copied: false });
      }, 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isAppScope = this.props.scope !== 'view';
    const errorText = this.getFormattedErrorText();

    return (
      <div
        role="alert"
        className={
          isAppScope
            ? 'min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-950 dark:text-slate-50 flex items-center justify-center p-4'
            : 'max-w-2xl mx-auto my-6 p-4'
        }
      >
        <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border-2 border-rose-300 dark:border-rose-700 shadow-lg p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-rose-100 dark:bg-rose-950 border border-rose-300 dark:border-rose-700 flex items-center justify-center text-rose-700 dark:text-rose-300 shrink-0">
              <AlertTriangle size={22} />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="text-base sm:text-lg font-black text-slate-950 dark:text-white leading-snug">
                {isAppScope
                  ? 'অ্যাপটিতে একটি অপ্রত্যাশিত ত্রুটি দেখা দিয়েছে'
                  : `${this.props.viewName ? `${this.props.viewName} অংশে ` : 'এই অংশে '}একটি অপ্রত্যাশিত ত্রুটি দেখা দিয়েছে`}
              </h2>
              <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
                আপনার সংরক্ষিত ফলাফল ও ডেটা ডিভাইসে নিরাপদ আছে। প্রয়োজনে আগে ব্যাকআপ ডাউনলোড করে নিন, তারপর অ্যাপটি পুনরায় চালু করুন।
              </p>
            </div>
          </div>

          {this.state.backupMessage && (
            <div
              className={
                this.state.backupStatus === 'error'
                  ? 'px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-xs font-bold text-rose-900 dark:text-rose-100'
                  : 'px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-emerald-900 dark:text-emerald-100'
              }
            >
              {this.state.backupMessage}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={this.handleDownloadBackup}
              disabled={this.state.backupStatus === 'downloading'}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Download size={16} className="shrink-0" />
              <span>ব্যাকআপ ডাউনলোড করুন</span>
            </button>

            <button
              type="button"
              onClick={this.handleRestart}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw size={16} className="shrink-0" />
              <span>পুনরায় চালু করুন</span>
            </button>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
            <button
              type="button"
              onClick={() =>
                this.setState((prev) => ({ showDetails: !prev.showDetails }))
              }
              className="w-full min-h-[40px] flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white py-1.5 cursor-pointer"
              aria-expanded={this.state.showDetails}
            >
              <span>ত্রুটির বিস্তারিত দেখুন</span>
              {this.state.showDetails ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>

            {this.state.showDetails && (
              <div className="mt-2 space-y-2">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={this.handleCopyError}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 cursor-pointer"
                  >
                    {this.state.copied ? (
                      <>
                        <Check size={13} className="text-emerald-600" />
                        <span>কপি হয়েছে</span>
                      </>
                    ) : (
                      <>
                        <Copy size={13} />
                        <span>কপি করুন</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs leading-relaxed font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-56 select-all whitespace-pre-wrap break-words">
                  {errorText}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
}
