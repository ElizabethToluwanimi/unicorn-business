import type { Metadata } from "next";
import { BusinessForm } from "@/components/auth-forms";
import { getContext } from "@/lib/session";
export const metadata: Metadata = { title: "Set up your business" };
export default async function Page() {
  const c = await getContext();
  const first = c?.profile?.full_name?.split(" ")[0];
  return (
    <>
      <h1 className="text-navy text-2xl font-extrabold">
        {c?.business ? "Add another business" : `Welcome${first ? `, ${first}` : ""}. Tell us about your business`}
      </h1>
      <p className="text-muted mt-1 mb-6">You can change all of this later.</p>
      <div className="border-line rounded-xl border bg-white p-5">
        <BusinessForm />
      </div>
    </>
  );
}
