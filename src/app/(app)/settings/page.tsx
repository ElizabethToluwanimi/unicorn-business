import type { Metadata } from "next";
import Link from "next/link";
import { AlertPrefs } from "@/components/alerts-ui";
import { BusinessSettings, LogoForm } from "@/components/settings-form";
import { Card, Empty, Figures, PageHead, Section } from "@/components/ui/basics";
import { requireBusiness } from "@/lib/session";
export const metadata: Metadata = { title: "Settings" };
export default async function Page() {
  const c = await requireBusiness();
  return (
    <div className="max-w-2xl">
      <PageHead title="Settings" />
      {c.canManage ? (
        <div className="space-y-5">
          <BusinessSettings b={c.business} />
          <LogoForm has={!!c.business.logo_path} />
        </div>
      ) : (
        <Empty title="Only the owner or a manager can change business settings" />
      )}
      <Section title="Alerts">
        <AlertPrefs prefs={c.business.notification_prefs} canManage={c.canManage} />
      </Section>
      <Section title="Your account">
        <Card>
          <Figures
            currency={c.business.currency}
            rows={[
              { label: "Name", value: c.profile?.full_name ?? "" },
              { label: "Email", value: c.profile?.email ?? "" },
              { label: "Phone", value: c.profile?.phone ?? "" },
              { label: "Your role", value: c.role[0].toUpperCase() + c.role.slice(1) },
            ]}
          />
          <Link href="/reset-password" className="text-link mt-2 inline-flex min-h-11 items-center font-semibold">
            Change password
          </Link>
        </Card>
      </Section>
    </div>
  );
}
