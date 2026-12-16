"use client";
import { useActionState } from "react";
import { cancelPlan, checkout } from "@/app/actions/billing";
import { toast } from "./toast";
import { Notice } from "./ui/basics";
import { ConfirmButton } from "./ui/dialog";
import { Submit } from "./ui/submit";
export function ChoosePlan({ plan, name }: { plan: string; name: string }) {
  const [s, a] = useActionState(checkout, null);
  return (
    <form action={a} className="space-y-3">
      <input type="hidden" name="plan" value={plan} />
      {s?.error && <Notice tone="bad">{s.error}</Notice>}
      <Submit className="w-full">Pay for {name}</Submit>
    </form>
  );
}
export function CancelPlan({ until }: { until: string }) {
  return (
    <ConfirmButton
      variant="quiet"
      danger
      label="Cancel renewal"
      title="Stop renewing your plan?"
      description={`You keep your plan until ${until}. After that you move to the Free plan, and all your records stay.`}
      confirmLabel="Stop renewing"
      action={() => cancelPlan()}
      onDone={() => toast("Renewal cancelled. This page will update shortly")}
    />
  );
}
