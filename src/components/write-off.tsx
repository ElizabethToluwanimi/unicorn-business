"use client";
import { recordTransaction } from "@/app/actions/records";
import { toast } from "./toast";
import { ConfirmButton } from "./ui/dialog";
export function WriteOff({ saleId, name, amount }: { saleId: string; name: string; amount: string }) {
  return (
    <ConfirmButton
      variant="quiet"
      danger
      needsReason
      label="Write off"
      title={`Write off ${amount} from ${name}?`}
      description="Do this only if you are sure the money is not coming. It is recorded as a loss, with your reason, and can be voided later."
      confirmLabel="Write off debt"
      action={(reason) =>
        recordTransaction("debt_writeoff", { sale_id: saleId, reason, idempotency_key: crypto.randomUUID() })
      }
      onDone={() => toast("Debt written off")}
    />
  );
}
