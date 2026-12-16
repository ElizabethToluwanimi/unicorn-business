import type { Metadata } from "next";
import { PersonForm } from "@/components/person-form";
import { PageHead } from "@/components/ui/basics";
export const metadata: Metadata = { title: "Add supplier" };
export default function Page() {
  return (
    <>
      <PageHead title="Add a supplier" back={{ href: "/suppliers", label: "Suppliers" }} />
      <PersonForm kind="suppliers" />
    </>
  );
}
