import { cn } from "@/lib/utils";

/** RegPilot mark: a navy shield with a gold check, the product's core promise. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8", className)}>
      <rect width="32" height="32" rx="8" className="fill-navy" />
      <path
        d="M16 6.5 24 9.6v6.1c0 5-3.4 8.6-8 9.8-4.6-1.2-8-4.8-8-9.8V9.6L16 6.5Z"
        fill="none"
        stroke="white"
        strokeOpacity="0.9"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="m12.2 16 2.7 2.7 5-5.3"
        fill="none"
        className="stroke-gold"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
