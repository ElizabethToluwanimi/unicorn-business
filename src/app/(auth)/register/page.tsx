import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth-forms";
export const metadata: Metadata = { title: "Create account" };
export default function Page() {
  return (
    <>
      <h1 className="text-navy mb-5 text-2xl font-extrabold">Create your account</h1>
      <RegisterForm />
    </>
  );
}
