import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Ritual Remembrance ErrorBoundary caught error:', error, info);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          style={{
            width: '100vw',
            height: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#141210',
            color: '#f4efe6',
            padding: 24,
            fontFamily: 'var(--font-sans, sans-serif)',
          }}
        >
          <div
            style={{
              maxWidth: 520,
              width: '100%',
              background: 'rgba(30, 27, 23, 0.96)',
              border: '1px solid rgba(215, 181, 109, 0.48)',
              borderRadius: 16,
              padding: '28px 32px',
              textAlign: 'center',
              boxShadow: '0 24px 64px rgba(0,0,0,0.65)',
            }}
          >
            <div
              style={{
                fontSize: 11,
                letterSpacing: '0.16em',
                color: '#d7b56d',
                marginBottom: 10,
                fontFamily: 'var(--font-mono, monospace)',
              }}
            >
              RITUAL REMEMBRANCE
            </div>
            <h2
              style={{
                fontFamily: 'var(--font-serif, Georgia, serif)',
                fontSize: 24,
                marginBottom: 12,
              }}
            >
              Something Went Wrong
            </h2>
            <p
              style={{
                fontSize: 13,
                color: 'rgba(244, 239, 230, 0.78)',
                lineHeight: 1.5,
                marginBottom: 20,
                wordBreak: 'break-word',
              }}
            >
              {this.state.message}
            </p>
            <button
              type="button"
              className="btn-primary-gold"
              onClick={() => window.location.reload()}
            >
              Reload Sanctuary
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
