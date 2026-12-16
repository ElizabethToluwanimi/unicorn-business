import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/cn";

export const buttonStyle = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-55",
  {
    variants: {
      variant: {
        primary: "bg-navy text-white hover:bg-navy-deep",
        outline: "border border-[#b9c3d1] bg-white text-navy hover:bg-navy-soft",
        quiet: "text-link hover:bg-navy-soft",
        danger: "bg-bad text-white hover:bg-[#8f1d17]",
      },
      size: { md: "min-h-12 px-5 text-base", sm: "min-h-11 px-3.5 text-sm", icon: "size-11" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);
type Props = React.ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonStyle> & { asChild?: boolean; busy?: boolean };
export function Button({ className, variant, size, asChild, busy, children, disabled, type, ...p }: Props) {
  const C = asChild ? Slot : "button";
  return (
    <C
      {...(asChild ? {} : { type: type ?? "button", disabled: disabled || busy, "aria-busy": busy || undefined })}
      className={cn(buttonStyle({ variant, size }), className)}
      {...p}
    >
      {asChild ? (
        children
      ) : (
        <>
          {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
          {children}
        </>
      )}
    </C>
  );
}
