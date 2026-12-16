"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { archiveRecord, saveProduct } from "@/app/actions/records";
import { symbol } from "@/lib/format";
import type { Product } from "@/lib/types";
import type { PickPerson } from "./record/sale-form";
import { toast } from "./toast";
import { Card, Notice } from "./ui/basics";
import { Button } from "./ui/button";
import { Combo } from "./ui/combo";
import { ConfirmButton } from "./ui/dialog";
import { AmountField, TextArea, TextField } from "./ui/field";
export function ProductForm({
  product: p,
  categories,
  suppliers,
  currency,
}: {
  product?: Product;
  categories: string[];
  suppliers: PickPerson[];
  currency: string;
}) {
  const router = useRouter();
  const init = () => ({
    name: p?.name ?? "",
    sku: p?.sku ?? "",
    category: p?.category ?? "",
    supplier: { text: p?.supplier ?? "", id: p?.supplier_id ?? (null as string | null) },
    description: p?.description ?? "",
    is_service: p?.is_service ?? false,
    cost: p?.cost_price ?? (null as number | null),
    price: p?.selling_price ?? (null as number | null),
    stock: null as number | null,
    low: p?.low_stock_threshold || (null as number | null),
  });
  const [v, setV] = useState(init),
    [busy, setBusy] = useState<"" | "save" | "more">(""),
    [err, setErr] = useState<string | null>(null),
    [tried, setTried] = useState(false),
    set = (x: Partial<typeof v>) => setV((a) => ({ ...a, ...x })),
    sym = symbol(currency);
  const profit = v.price !== null && v.cost !== null ? v.price - v.cost : null;
  const save = async (more: boolean) => {
    setTried(true);
    if (!v.name.trim()) return;
    setBusy(more ? "more" : "save");
    setErr(null);
    try {
      const r = await saveProduct({
        id: p?.id,
        name: v.name,
        sku: v.sku,
        category: v.category,
        supplier_id: v.supplier.id,
        supplier_name: v.supplier.text,
        description: v.description,
        is_service: v.is_service,
        cost_price: v.cost,
        selling_price: v.price,
        opening_stock: v.stock,
        low_stock_threshold: v.low,
      });
      if (!r.ok) setErr(r.error);
      else {
        toast(p ? "Changes saved" : `${v.name} added`);
        if (more) {
          setV({ ...init(), category: v.category, is_service: v.is_service });
          setTried(false);
        } else router.push(`/inventory/${r.data}`);
      }
    } catch {
      setErr("We could not reach BizMind. Check your connection and try again.");
    }
    setBusy("");
  };
  return (
    <>
      <form
        noValidate
        className="max-w-xl"
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        <Card className="space-y-4">
          <div role="radiogroup" aria-label="Product or service" className="grid grid-cols-2 gap-2">
            {[
              [false, "Product", "Something you keep in stock"],
              [true, "Service", "Work you do for people"],
            ].map(([s, t, d]) => (
              <label
                key={String(t)}
                className={`cursor-pointer rounded-lg border p-3 has-focus-visible:outline-3 has-focus-visible:outline-[#6f9be0] ${v.is_service === s ? "border-navy bg-navy-soft" : "border-line"}`}
              >
                <input
                  type="radio"
                  name="kind"
                  className="sr-only"
                  checked={v.is_service === s}
                  onChange={() => set({ is_service: s as boolean })}
                />
                <span className="block font-bold">{t as string}</span>
                <span className="text-muted block text-sm">{d as string}</span>
              </label>
            ))}
          </div>
          <TextField
            label="Name"
            value={v.name}
            onChange={(e) => set({ name: e.target.value })}
            error={tried && !v.name.trim() ? "Enter a name." : null}
            maxLength={120}
          />
          <div className="grid grid-cols-2 gap-3">
            <AmountField label="Selling price" prefix={sym} value={v.price} onValue={(price) => set({ price })} />
            <AmountField
              label={v.is_service ? "Cost to you" : "Cost price"}
              optional={v.is_service}
              prefix={sym}
              value={v.cost}
              onValue={(cost) => set({ cost })}
            />
          </div>
          <p className="text-muted text-sm">
            {profit !== null
              ? profit >= 0
                ? `You make ${sym}${profit.toLocaleString("en-NG")} on each one.`
                : `You lose ${sym}${Math.abs(profit).toLocaleString("en-NG")} on each one.`
              : v.is_service
                ? "Add materials cost if you want profit to include it."
                : "The cost price is what you paid for one. BizMind needs it to work out profit."}
            {p &&
              v.cost !== p.cost_price &&
              " Changing the cost revalues your current stock. Past sales keep their old cost."}
          </p>
          {!v.is_service && (
            <div className="grid grid-cols-2 gap-3">
              {!p && (
                <AmountField
                  label="In stock now"
                  prefix={null}
                  value={v.stock}
                  onValue={(stock) => set({ stock })}
                  hint="Count what you have today."
                />
              )}
              <AmountField
                label="Warn me when I have"
                prefix={null}
                value={v.low}
                onValue={(low) => set({ low })}
                hint="or fewer left"
              />
            </div>
          )}
          <Combo
            label="Category"
            optional
            value={v.category}
            id={null}
            options={categories.map((c) => ({ id: c, label: c }))}
            onChange={(category) => set({ category })}
          />
          {!v.is_service && (
            <Combo
              label="Supplier"
              optional
              value={v.supplier.text}
              id={v.supplier.id}
              options={suppliers.map((s) => ({ id: s.id, label: s.name }))}
              onChange={(text, id) => set({ supplier: { text, id } })}
              createHint="A new supplier will be added."
            />
          )}
          <TextField
            label="Product code"
            optional
            value={v.sku}
            onChange={(e) => set({ sku: e.target.value })}
            maxLength={60}
          />
          <TextArea
            label="Description"
            optional
            value={v.description}
            onChange={(e) => set({ description: e.target.value })}
            rows={2}
            maxLength={1000}
          />
          {err && <Notice tone="bad">{err}</Notice>}
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="submit" busy={busy === "save"} disabled={!!busy} className={p ? "sm:col-span-2" : ""}>
              {p ? "Save changes" : v.is_service ? "Add service" : "Add product"}
            </Button>
            {!p && (
              <Button variant="outline" busy={busy === "more"} disabled={!!busy} onClick={() => void save(true)}>
                Save and add another
              </Button>
            )}
          </div>
        </Card>
      </form>
      {p && (
        <div className="mt-5">
          {p.archived_at ? (
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                const r = await archiveRecord("products", p.id, false);
                toast(r.ok ? "Restored" : r.error);
              }}
            >
              Restore product
            </Button>
          ) : (
            <ConfirmButton
              variant="quiet"
              danger
              label="Archive product"
              title={`Archive ${p.name}?`}
              description="It will no longer appear when you record sales, and its stock will not count in your stock value. Past records stay as they are, and you can restore it later."
              confirmLabel="Archive"
              action={() => archiveRecord("products", p.id, true)}
              onDone={() => {
                toast("Archived");
                router.push("/inventory");
              }}
            />
          )}
        </div>
      )}
    </>
  );
}
