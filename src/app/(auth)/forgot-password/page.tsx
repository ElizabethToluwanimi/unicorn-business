import type { Metadata } from "next";
import { ForgotForm } from "@/components/auth-forms";
export const metadata: Metadata = { title: "Reset password" };
export default function Page() {
  return (
    <>
      <h1 className="text-navy text-2xl font-extrabold">Reset your password</h1>
      <p className="text-muted mt-1 mb-5">We will email you a link to choose a new one.</p>
      <ForgotForm />
    </>
  );
}
