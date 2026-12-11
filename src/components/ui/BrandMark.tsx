export function BrandMark({
  className = "h-8 w-8 sm:h-9 sm:w-9",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="go-brand-bg" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E05D3B" />
          <stop offset="55%" stopColor="#C4492D" />
          <stop offset="100%" stopColor="#A2341C" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#go-brand-bg)" />
      <rect
        x="3"
        y="3"
        width="58"
        height="58"
        rx="17"
        stroke="#F6D48A"
        strokeOpacity="0.28"
        strokeWidth="1.5"
      />
      <path
        d="M47 13L48.3 16.2L51.5 17.5L48.3 18.8L47 22L45.7 18.8L42.5 17.5L45.7 16.2L47 13Z"
        fill="#F6D48A"
      />
      <path
        d="M23.5 24.5C22.2 22.5 24.8 20.5 23.5 18.2"
        stroke="#FAF6EE"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.92"
      />
      <path
        d="M31.5 22.5C30.2 20.3 32.8 18.3 31.5 15.8"
        stroke="#FAF6EE"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M39.5 24.5C38.2 22.5 40.8 20.5 39.5 18.2"
        stroke="#FAF6EE"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.92"
      />
      <path d="M35.5 28L50 19.5" stroke="#F6D48A" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M37 30.8L51.5 24.2" stroke="#F6D48A" strokeWidth="2.8" strokeLinecap="round" />
      <path
        d="M14.5 31C14.5 29.6 15.6 28.5 17 28.5H47C48.4 28.5 49.5 29.6 49.5 31C49.5 40.6 41.8 47.8 32 47.8C22.2 47.8 14.5 40.6 14.5 31Z"
        fill="#FAF6EE"
      />
      <rect x="24" y="47.2" width="16" height="4.2" rx="2.1" fill="#F2E4CE" />
    </svg>
  );
}

