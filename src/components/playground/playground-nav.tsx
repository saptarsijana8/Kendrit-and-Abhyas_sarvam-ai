"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PLAYGROUND_MODULES } from "@/components/playground/modules";
import { cn } from "@/lib/utils/cn";

const LINKS = [{ href: "/playground", title: "Overview" }, ...PLAYGROUND_MODULES.map((m) => ({ href: m.href, title: m.title }))];

export function PlaygroundNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Sarvam Playground" className="flex flex-wrap gap-1.5 pb-1">
      {LINKS.map((link) => {
        const active = pathname === link.href;
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
              active ? "bg-teal-soft text-teal-ink" : "text-slate hover:bg-white hover:text-ink",
            )}
          >
            {link.title}
          </Link>
        );
      })}
    </nav>
  );
}
