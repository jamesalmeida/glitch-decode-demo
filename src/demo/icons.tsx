export function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" className="icon" aria-hidden="true">
      <rect x="8.2" y="8.2" width="10.2" height="10.2" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M6.2 15.2v-8A2.2 2.2 0 0 1 8.4 5h8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" className="icon" aria-hidden="true">
      <path
        d="M19.2 12a7.2 7.2 0 1 1-2.1-5.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path d="M19.4 4.8v4.2h-4.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ThumbIcon({ down = false }: { down?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="icon" aria-hidden="true" style={down ? { transform: "rotate(180deg)" } : undefined}>
      <path
        d="M8 10.2v8.2H5.6A1.6 1.6 0 0 1 4 16.8v-5a1.6 1.6 0 0 1 1.6-1.6H8Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M8 10.4 11.2 4.6a1.8 1.8 0 0 1 1.7-1.1c.8 0 1.4.7 1.3 1.5l-.4 3.4h5.1a1.8 1.8 0 0 1 1.8 2.1l-.8 6.2a1.8 1.8 0 0 1-1.8 1.5H8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChevronIcon({ open = false }: { open?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="icon icon-sm" aria-hidden="true" style={open ? { transform: "rotate(180deg)" } : undefined}>
      <path d="m6.5 9.5 5.5 5.5 5.5-5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function FollowIcon() {
  return (
    <svg viewBox="0 0 24 24" className="icon" aria-hidden="true">
      <path d="M6 15.5v-3A3.5 3.5 0 0 1 9.5 9H18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="m14.2 5.2 4 3.8-4 3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" className="icon" aria-hidden="true">
      <path d="M12 18V6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="m6.8 11.2 5.2-5.2 5.2 5.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
