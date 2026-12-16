import type { Metadata } from "next";
import { PersonForm } from "@/components/person-form";
import { PageHead } from "@/components/ui/basics";
export const metadata: Metadata = { title: "Add customer" };
export default function Page() {
  return (
    <>
      <PageHead title="Add a customer" back={{ href: "/customers", label: "Customers" }} />
      <PersonForm kind="customers" />
    </>
  );
}
