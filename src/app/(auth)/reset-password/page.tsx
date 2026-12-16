import type { Metadata } from "next";
import { ResetForm } from "@/components/auth-forms";
export const metadata: Metadata = { title: "New password" };
export default function Page() {
  return (
    <>
      <h1 className="text-navy mb-5 text-2xl font-extrabold">Choose a new password</h1>
      <ResetForm />
    </>
  );
}
