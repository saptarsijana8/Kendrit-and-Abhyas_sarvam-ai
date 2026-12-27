import Link from "next/link";
import { signOutAction } from "@/app/auth/actions";
import { BottomNav, MobileHeader, SidebarNav, type NavItem } from "@/components/navigation/app-nav";
import { Icon } from "@/components/ui/icon";
import { SubmitButton } from "@/components/ui/submit-button";
import { isTeacher, requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const t = translatorFor(session.profile.preferred_language);

  const items: NavItem[] = [
    { href: "/home", label: t("nav_home"), icon: "home" },
    { href: "/ask", label: t("nav_ask"), icon: "ask" },
    { href: "/recall", label: t("nav_recall"), icon: "recall" },
    { href: "/practice", label: t("nav_practice"), icon: "practice" },
    { href: "/journey", label: t("nav_journey"), icon: "journey" },
    { href: "/settings", label: t("nav_settings"), icon: "settings" },
  ];

  if (isTeacher(session.profile.role)) {
    items.push({ href: "/teacher", label: t("nav_teacher"), icon: "teacher" });
  }

  const displayName = session.profile.display_name.trim() || "Learner";
  const initial = displayName.charAt(0).toUpperCase();

  const footer = (
    <div className="space-y-1 border-t border-line px-2 pt-4">
      <Link
        href="/playground"
        prefetch={false}
        className="flex items-center gap-4 rounded-2xl px-3 py-2.5 text-sm text-slate transition-colors hover:bg-surface/70 hover:text-ink"
      >
        <Icon name="spark" width={20} height={20} className="shrink-0 text-slate/80" />
        <span className="truncate">Sarvam Playground</span>
      </Link>

      <div className="flex items-center gap-1 px-3 py-2">
        <span
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-teal-soft text-xs font-semibold text-teal-ink"
          aria-hidden="true"
        >
          {initial}
        </span>
        <span className="truncate text-sm font-medium text-ink">{displayName}</span>
      </div>

      <form action={signOutAction}>
        <SubmitButton variant="ghost" size="sm" className="w-full justify-start gap-4 px-3">
          <Icon name="signout" width={20} height={20} className="shrink-0 text-slate/80" />
          {t("sign_out")}
        </SubmitButton>
      </form>
    </div>
  );

  return (
    <div className="min-h-screen bg-ivory" lang={session.profile.preferred_language}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-teal focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to content
      </a>
      <div className="mx-auto flex w-full max-w-6xl">
        <SidebarNav items={items} footer={footer} />
        <div className="min-w-0 flex-1">
          <MobileHeader />
          <main id="main" className="px-5 pb-28 pt-5 md:px-8 md:pb-16 md:pt-10">
            {children}
          </main>
        </div>
      </div>
      <BottomNav items={items.slice(0, 5)} />
    </div>
  );
}
