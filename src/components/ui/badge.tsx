import { cn } from "@/lib/utils/cn";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap max-w-full [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-line bg-surface-muted text-ink-soft",
        outline: "border-line-strong bg-transparent text-ink-soft",
        clay: "border-clay-100 bg-clay-50 text-clay-800",
        olive: "border-olive-100 bg-olive-50 text-olive-800",
        ink: "border-transparent bg-ink text-canvas",
        rating: "border-transparent bg-star/15 text-ink",
      },
      size: {
        sm: "px-2 py-0.5 text-[11px]",
        md: "px-2.5 py-1 text-xs",
      },
    },
    defaultVariants: { variant: "default", size: "md" },
  },
);

/** Text beyond the width available is cut with an ellipsis; a badge never widens the page. */
export function Badge({
  className,
  variant,
  size,
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return (
    <span className={cn(badgeVariants({ variant, size }), className)} {...props}>
      {joinText(children)}
    </span>
  );
}

/** Neighbouring pieces of text become one truncating span, so they read as one phrase. */
function joinText(children: React.ReactNode): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let text = "";
  const flush = () => {
    if (text) parts.push(<span key={`text-${parts.length}`} className="truncate">{text}</span>);
    text = "";
  };
  for (const child of React.Children.toArray(children)) {
    if (typeof child === "string" || typeof child === "number") {
      text += child;
    } else {
      flush();
      parts.push(child);
    }
  }
  flush();
  return parts;
}
