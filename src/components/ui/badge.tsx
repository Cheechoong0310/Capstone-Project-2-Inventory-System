import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/src/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 whitespace-nowrap",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-slate-900 text-slate-50 hover:bg-slate-900/80",
        secondary:
          "border-transparent bg-slate-100 text-slate-900 hover:bg-slate-100/80",
        destructive:
          "border-transparent bg-red-600 text-white",
        outline: "text-slate-950",
        success: "border-transparent bg-green-100 text-green-800",
        warning: "border-transparent bg-yellow-100 text-yellow-800",
        info: "border-transparent bg-red-100 text-red-800",
        pending_dispatch: "border-red-200 bg-red-50 text-red-700",
        delivery_in_progress: "border-orange-200 bg-orange-50 text-orange-700",
        pending_delivery: "border-amber-200 bg-amber-50 text-amber-900",
        pending_installation: "border-yellow-200 bg-yellow-50 text-yellow-700",
        ready_stock: "border-emerald-200 bg-emerald-50 text-emerald-700",
        sold_out: "border-slate-200 bg-slate-50 text-slate-500",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
