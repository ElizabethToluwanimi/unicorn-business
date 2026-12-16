"use client";
import { useState } from "react";
import { Copy, MessageCircle, Share2 } from "lucide-react";
import { toast } from "./toast";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { TextArea } from "./ui/field";
/** The owner reads and edits the message first. BizMind never sends anything by itself. */
export function MessageButton({
  text,
  phone,
  label = "Remind",
  variant = "outline",
}: {
  text: string;
  phone: string | null;
  label?: string;
  variant?: "outline" | "primary";
}) {
  const [open, setOpen] = useState(false),
    [t, setT] = useState(text);
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ text: t });
      else {
        await navigator.clipboard.writeText(t);
        toast("Message copied");
      }
    } catch {
      /* the person closed the share sheet */
    }
  };
  return (
    <>
      <Button
        size="sm"
        variant={variant}
        onClick={() => {
          setT(text);
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Check your message"
        description="Change anything you like. Nothing is sent until you send it."
      >
        <TextArea label="Message" rows={6} value={t} onChange={(e) => setT(e.target.value)} />
        <div className="mt-4 grid gap-2">
          {phone ? (
            <Button asChild>
              <a href={`https://wa.me/${phone}?text=${encodeURIComponent(t)}`} target="_blank" rel="noreferrer">
                <MessageCircle className="size-5" aria-hidden />
                Open in WhatsApp
              </a>
            </Button>
          ) : (
            <p className="text-muted text-sm">Add a phone number to this customer to open WhatsApp directly.</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(t);
                  toast("Message copied");
                } catch {
                  toast("Press and hold the message to copy it");
                }
              }}
            >
              <Copy className="size-4" aria-hidden />
              Copy
            </Button>
            <Button variant="outline" onClick={share}>
              <Share2 className="size-4" aria-hidden />
              Share
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
