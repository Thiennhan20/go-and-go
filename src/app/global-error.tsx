"use client";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="vi">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px 16px",
          backgroundColor: "#faf6ee",
          color: "#2b211a",
          fontFamily:
            'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: "420px",
            borderRadius: "16px",
            border: "1px solid #e5dbcc",
            backgroundColor: "#fffdf9",
            padding: "24px",
            textAlign: "center",
            boxSizing: "border-box",
          }}
        >
          <h1 style={{ margin: "0 0 8px", fontSize: "20px", fontWeight: 700 }}>
            Hệ thống gặp sự cố tạm thời
          </h1>
          <p style={{ margin: "0 0 20px", fontSize: "14px", lineHeight: 1.5, color: "#625347" }}>
            Không thể tải giao diện lúc này. Vui lòng thử tải lại trang hoặc quay về trang chủ.
          </p>
          <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                minHeight: "44px",
                padding: "0 20px",
                borderRadius: "12px",
                border: "none",
                backgroundColor: "#c4492d",
                color: "#ffffff",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Tải lại trang
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                minHeight: "44px",
                padding: "0 20px",
                borderRadius: "12px",
                border: "1px solid #cfc1ac",
                backgroundColor: "#faf6ee",
                color: "#2b211a",
                fontSize: "14px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Về trang chủ
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}

