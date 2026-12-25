import { JoinClassForm } from "@/app/(app)/settings/join-class-form";
import { SettingsForm } from "@/app/(app)/settings/settings-form";
import { Card, CardHint, CardTitle, SectionHeading } from "@/components/ui/card";
import { requireSession } from "@/lib/auth/session";
import { translatorFor } from "@/lib/i18n/dictionary";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const session = await requireSession();
  const t = translatorFor(session.profile.preferred_language);
  const { profile } = session;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <SectionHeading>{t("settings_title")}</SectionHeading>
        <p className="mt-1.5 text-base text-slate">Your name, language and daily intention.</p>
      </header>

      <Card>
        <CardTitle>{t("settings_name")}</CardTitle>
        <div className="mt-4">
          <SettingsForm
            displayName={profile.display_name}
            language={profile.preferred_language}
            intention={profile.daily_intention}
          />
        </div>
      </Card>

      <Card>
        <CardTitle>Join a class</CardTitle>
        <CardHint className="mt-1">If a teacher has given you a code, add it here.</CardHint>
        <div className="mt-4">
          <JoinClassForm />
        </div>
      </Card>

      <p className="text-xs leading-relaxed text-slate">
        Your conversations are private. A teacher can see class-level topics and the answers you report, never your full
        conversations.
      </p>
    </div>
  );
}
