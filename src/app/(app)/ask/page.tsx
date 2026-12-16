import type { Metadata } from "next";
import { Ask } from "@/components/ask-ui";
import { PageHead } from "@/components/ui/basics";
export const metadata: Metadata = { title: "Ask My Business" };
export default function Page() {
  return (
    <div className="max-w-2xl">
      <PageHead title="Ask My Business" sub="Answers come only from what you have recorded." />
      <Ask />
    </div>
  );
}
