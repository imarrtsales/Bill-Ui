'use client';

/**
 * Last-resort fallback when the root layout itself fails. It replaces the whole
 * document, so it cannot rely on the app's stylesheets and uses inline styles.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#f8fafc', color: '#000' }}>
        <main
          style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
        >
          <div
            style={{
              maxWidth: 420,
              textAlign: 'center',
              background: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: 24,
            }}
          >
            <h1 style={{ fontSize: 18, margin: '0 0 8px' }}>iMarrt Billing could not start</h1>
            <p style={{ fontSize: 14, lineHeight: 1.6, margin: '0 0 16px' }}>
              Something went wrong while loading the app. No data was changed.
            </p>
            <button
              type="button"
              onClick={reset}
              style={{
                background: '#2348c8',
                color: '#fff',
                border: 0,
                borderRadius: 8,
                padding: '8px 16px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
