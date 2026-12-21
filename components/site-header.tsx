"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenCheck, FileClock, Gauge, MessageSquareText } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Ask", icon: MessageSquareText },
  { href: "/obligations", label: "Obligations", icon: BookOpenCheck },
  { href: "/updates", label: "Updates", icon: FileClock },
  { href: "/accuracy", label: "Accuracy", icon: Gauge },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5" aria-label="RegPilot home">
          <LogoMark className="size-8" />
          <span className="hidden leading-tight min-[480px]:block">
            <span className="block font-serif text-lg font-semibold tracking-tight text-navy">
              RegPilot
            </span>
            <span className="hidden text-[11px] text-muted-foreground sm:block">
              Compliance copilot for GIFT IFSC
            </span>
          </span>
        </Link>
        <nav
          aria-label="Main"
          className="flex gap-0.5 rounded-full border bg-card p-1 text-sm shadow-xs"
        >
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13px] transition-colors sm:px-3.5 sm:text-sm",
                  active
                    ? "bg-primary font-medium text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <Icon className="hidden size-3.5 sm:block" aria-hidden />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
