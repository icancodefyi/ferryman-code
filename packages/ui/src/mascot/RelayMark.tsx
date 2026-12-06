// Ferryman's mark: two hand-off arrows on a quiet tile. Replaces Ferryman's pixel mascot everywhere it appeared
// (Ferryman's art and identity are not part of Ferryman). Flat, token-coloured, crisp at any integer scale.
import { cn } from "../lib/cn";

export function RelayMark({ size = 24, label, className }: { size?: number | undefined; label?: string | undefined; className?: string | undefined }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("shrink-0 select-none", className)}
    >
      <rect x="1" y="1" width="22" height="22" rx="6" fill="hsl(var(--card))" stroke="hsl(var(--border))" strokeWidth="1" />
      <path d="M6.5 9.25h9.5m0 0-2.75-2.75M16 9.25 13.25 12" stroke="hsl(var(--foreground))" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M17.5 14.75H8m0 0 2.75 2.75M8 14.75 10.75 12" stroke="hsl(var(--muted-foreground))" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
