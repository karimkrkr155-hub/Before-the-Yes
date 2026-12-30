import React from 'react';
import { Heart, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected error' };
  }

  componentDidCatch(error: Error) {
    console.error('App ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    let display = this.state.message;
    try {
      const parsed = JSON.parse(this.state.message);
      if (parsed?.error) display = `${parsed.error} (${parsed.operationType} ${parsed.path || ''})`;
    } catch {
      // plain string
    }
    return (
      <div className="min-h-screen bg-[#0E0818] text-[#F7F1FC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#180F28] border border-[#352352] rounded-2xl p-8 text-center space-y-5">
          <Heart className="w-10 h-10 text-[#E11D74] mx-auto" />
          <h1 className="text-xl font-bold">حدث خطأ غير متوقع / Something went wrong</h1>
          <p className="text-sm text-[#B8A5CC] break-words">{display}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.reload();
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#E11D74] hover:bg-[#BE185D] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>إعادة التحميل / Reload</span>
          </button>
        </div>
      </div>
    );
  }
}
