import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rf-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-rf-bg disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        default:
          "bg-rf-accent text-rf-accent-fg font-semibold hover:brightness-95 shadow-sm",
        secondary:
          "border border-rf-border bg-rf-elevated text-rf-text hover:border-[var(--rf-border-strong)] hover:bg-rf-surface",
        outline:
          "border border-rf-border bg-transparent text-rf-text hover:bg-rf-elevated hover:border-[var(--rf-border-strong)]",
        ghost: "text-rf-muted hover:bg-rf-elevated hover:text-rf-text",
        destructive:
          "bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-500/20 dark:text-rose-300 dark:border dark:border-rose-500/40 dark:hover:bg-rose-500/30",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 px-3 text-xs",
        lg: "h-11 px-6 text-sm",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
);
Button.displayName = "Button";
