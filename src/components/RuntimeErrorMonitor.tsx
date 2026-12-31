import React from 'react';

type RuntimeIssue = {
  id: number;
  type: string;
  message: string;
  details: string;
  time: string;
};

type Props = { children: React.ReactNode };
type State = { issues: RuntimeIssue[]; fatal: boolean; copied: boolean };

function describeError(value: unknown): string {
  if (value instanceof Error) {
    return value.stack || value.message || value.name;
  }
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2) || String(value);
  } catch {
    return String(value);
  }
}

export class RuntimeErrorMonitor extends React.Component<Props, State> {
  private nextId = 1;
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  state: State = { issues: [], fatal: false, copied: false };

  componentDidMount() {
    window.addEventListener('error', this.handleWindowError);
    window.addEventListener('unhandledrejection', this.handleRejection);
    (['log', 'info', 'warn', 'error', 'debug'] as const).forEach((level) => {
      const original = console[level].bind(console);
      (this as any)[`originalConsole_${level}`] = original;
      console[level] = ((...args: unknown[]) => {
        original(...args);
        const message = args.map((value) => describeError(value)).join(' ');
        const entry = { id: Date.now() + Math.random(), level, message, time: new Date().toLocaleTimeString() };
        const entries = [...(((window as any).__zeliyaConsoleEntries as any[]) || []), entry].slice(-150);
        (window as any).__zeliyaConsoleEntries = entries;
        window.dispatchEvent(new CustomEvent('zeliya-console-entry', { detail: entry }));
      }) as typeof console[typeof level];
    });
  }

  componentWillUnmount() {
    window.removeEventListener('error', this.handleWindowError);
    window.removeEventListener('unhandledrejection', this.handleRejection);
    (['log', 'info', 'warn', 'error', 'debug'] as const).forEach((level) => {
      const original = (this as any)[`originalConsole_${level}`];
      if (original) (console as any)[level] = original;
    });
    if (this.copyTimer) clearTimeout(this.copyTimer);
  }

  static getDerivedStateFromError(): Partial<State> {
    return { fatal: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    this.addIssue('React render error', error.message, [
      describeError(error),
      info.componentStack ? 'Component stack:\n' + info.componentStack : '',
    ].filter(Boolean).join('\n\n'));
  }

  private addIssue = (type: string, message: string, details: string) => {
    const issue: RuntimeIssue = {
      id: this.nextId++,
      type,
      message: message || 'Unknown runtime error',
      details,
      time: new Date().toISOString(),
    };
    const consoleEntry = {
      id: issue.id,
      level: 'error',
      message: `${type}: ${issue.message}${details ? '\n' + details : ''}`,
      time: new Date().toLocaleTimeString(),
    };
    const entries = [...(((window as any).__zeliyaConsoleEntries as any[]) || []), consoleEntry].slice(-150);
    (window as any).__zeliyaConsoleEntries = entries;
    window.dispatchEvent(new CustomEvent('zeliya-console-entry', { detail: consoleEntry }));
    this.setState((previous) => ({
      issues: [...previous.issues, issue].slice(-8),
      copied: false,
    }));
  };

  private handleWindowError = (event: ErrorEvent) => {
    const message = event.message || event.error?.message || 'Unknown JavaScript error';
    const location = event.filename
      ? `Location: ${event.filename}:${event.lineno || 0}:${event.colno || 0}`
      : '';
    this.addIssue('JavaScript error', message, [
      describeError(event.error || message),
      location,
    ].filter(Boolean).join('\n'));
  };

  private handleRejection = (event: PromiseRejectionEvent) => {
    const details = describeError(event.reason);
    this.addIssue('Unhandled promise rejection', details.split('\n')[0], details);
  };

  private buildReport = () => {
    const environment = [
      '3D Editor — Runtime Error Report',
      `Page: ${window.location.href}`,
      `Time: ${new Date().toISOString()}`,
      `User agent: ${navigator.userAgent}`,
      '',
    ].join('\n');
    return environment + this.state.issues.map((issue, index) => [
      `[${index + 1}] ${issue.type}`,
      `Time: ${issue.time}`,
      `Message: ${issue.message}`,
      issue.details,
    ].join('\n')).join('\n\n------------------------------\n\n');
  };

  private copyReport = async () => {
    const report = this.buildReport();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(report);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      this.setState({ copied: true });
    } catch {
      const field = document.createElement('textarea');
      field.value = report;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      const successful = document.execCommand('copy');
      document.body.removeChild(field);
      this.setState({ copied: successful });
    }
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(() => this.setState({ copied: false }), 2200);
  };

  private dismiss = () => {
    this.setState({ issues: [], fatal: false, copied: false });
  };

  render() {
    const { issues, fatal, copied } = this.state;
    return (
      <>
        {!fatal && this.props.children}
        {issues.length > 0 && (
          <section
            role="alert"
            aria-live="assertive"
            style={{
              position: 'fixed',
              zIndex: 100000,
              left: 'max(12px, env(safe-area-inset-left))',
              right: 'max(12px, env(safe-area-inset-right))',
              bottom: 'max(12px, env(safe-area-inset-bottom))',
              maxHeight: 'min(72vh, 560px)',
              overflowY: 'auto',
              background: '#21171a',
              color: '#fff1f2',
              border: '1px solid #be5264',
              borderRadius: 14,
              boxShadow: '0 14px 48px rgba(0,0,0,.55)',
              padding: 14,
              fontFamily: 'ui-sans-serif, system-ui, sans-serif',
              fontSize: 13,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 800 }}>Runtime error terdeteksi</div>
                <div style={{ color: '#fda4af', marginTop: 3 }}>
                  {issues.length} laporan tersimpan · detail teknis siap disalin
                </div>
              </div>
              <button type="button" onClick={this.dismiss} aria-label="Tutup laporan error"
                style={{ minWidth: 40, minHeight: 40, border: 0, borderRadius: 9, background: '#3b252b', color: 'white', fontSize: 20 }}>
                ×
              </button>
            </div>
            <div style={{ marginTop: 12, padding: 10, borderRadius: 9, background: '#120f12', maxHeight: 190, overflow: 'auto' }}>
              {issues.slice(-3).map((issue) => (
                <div key={issue.id} style={{ marginBottom: 10 }}>
                  <div style={{ color: '#fda4af', fontWeight: 700 }}>{issue.type}</div>
                  <div style={{ marginTop: 3, overflowWrap: 'anywhere' }}>{issue.message}</div>
                  <pre style={{ margin: '6px 0 0', color: '#cbd5e1', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11 }}>{issue.details}</pre>
                </div>
              ))}
            </div>
            <button type="button" onClick={this.copyReport}
              style={{ width: '100%', minHeight: 46, marginTop: 12, border: 0, borderRadius: 10, background: '#e87986', color: '#241115', fontWeight: 800, fontSize: 14 }}>
              {copied ? 'Laporan berhasil disalin ✓' : 'Salin Laporan Error'}
            </button>
            <div style={{ marginTop: 8, color: '#d6aab1', fontSize: 11, lineHeight: 1.45 }}>
              Kirimkan laporan ini di chat agar error bisa dianalisis. Laporan hanya disalin saat tombol ditekan; tidak dikirim otomatis.
            </div>
          </section>
        )}
      </>
    );
  }
}
