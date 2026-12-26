"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/ui/icon";
import { cn } from "@/lib/utils/cn";

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
}

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + "/");
}

/**
 * Nav links render with `prefetch={false}`. Next would otherwise fetch every
 * link in view as soon as the dashboard paints; each of those prefetches
 * re-runs the proxy's session check and the app layout's session check
 * (a Supabase Auth round trip each) while the learner is still waiting for
 * their own page. The pages are dynamic, so there is nothing to cache anyway.
 */
export function SidebarNav({ items, footer }: { items: NavItem[]; footer?: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col py-8 pl-6 pr-4 md:flex">
      <Link href="/home" prefetch={false} className="mb-8 flex items-center gap-2.5 px-2 text-ink">
        <span className="grid h-9 w-9 place-items-center rounded-2xl bg-teal text-white" aria-hidden="true">
          <Icon name="spark" width={18} height={18} />
        </span>
        <span className="text-[15px] font-semibold tracking-tight">Kendrit &amp; Abhyas</span>
      </Link>

      <nav aria-label="Main" className="flex flex-col gap-1">
        {items.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm transition-colors",
                active ? "bg-surface text-ink shadow-[0_1px_2px_rgba(23,43,58,0.05)]" : "text-slate hover:bg-surface/70 hover:text-ink",
              )}
            >
              <Icon name={item.icon} className={active ? "text-teal-ink" : "text-slate/80"} />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto pt-6">{footer}</div>
    </aside>
  );
}

export function BottomNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="flex items-stretch justify-around">
        {items.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                prefetch={false}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-1 px-1 py-2.5 text-[11px] transition-colors",
                  active ? "text-teal-ink" : "text-slate",
                )}
              >
                <Icon name={item.icon} width={21} height={21} />
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function MobileHeader() {
  return (
    <header className="flex items-center gap-2 px-5 pt-5 md:hidden">
      <span className="grid h-8 w-8 place-items-center rounded-xl bg-teal text-white" aria-hidden="true">
        <Icon name="spark" width={16} height={16} />
      </span>
      <span className="text-sm font-semibold tracking-tight">Kendrit &amp; Abhyas</span>
    </header>
  );
}
