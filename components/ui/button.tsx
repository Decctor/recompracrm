import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";

import { cn } from "@/lib/utils";
import { withKeyedSlotChildren } from "./slot-children";

const buttonVariants = cva(
	"group/button inline-flex shrink-0 items-center justify-center rounded-4xl border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	{
		variants: {
			variant: {
				default: "bg-primary text-primary-foreground hover:bg-primary/80",
				brand: "bg-brand text-brand-foreground shadow-sm hover:bg-brand/90",
				"brand-secondary": "bg-brand-secondary text-brand-secondary-foreground shadow-sm hover:bg-brand-secondary/90",
				success: "bg-green-500 text-white shadow-sm hover:bg-green-600/90",
				warning: "bg-yellow-500 text-white shadow-sm hover:bg-yellow-600/90",
				destructive:
					"bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90 focus-visible:border-destructive/40 focus-visible:ring-destructive/25 dark:focus-visible:ring-destructive/30",
				"success-light": "bg-green-200 text-green-600 shadow-sm hover:bg-green-200/90",
				"warning-light": "bg-yellow-200 text-yellow-600 shadow-sm hover:bg-yellow-200/90",
				"destructive-light": "bg-destructive-200 text-destructive-600 shadow-sm hover:bg-destructive-200/90",
				outline: "border-border bg-input/30 hover:bg-input/50 hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
				secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
				ghost: "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
				"ghost-default": "hover:bg-primary hover:text-primary-foreground",
				"ghost-brand": "hover:bg-brand hover:text-brand-foreground",
				"ghost-destructive": "hover:bg-destructive hover:text-destructive-foreground",
				link: "text-primary underline-offset-4 hover:underline",
				none: "",
			},
			size: {
				default: "h-9 gap-1.5 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
				xs: "h-6 gap-1 px-2.5 text-xs has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3",
				sm: "h-8 gap-1 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
				lg: "h-10 gap-1.5 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
				icon: "size-9",
				"icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
				"icon-sm": "size-8",
				"icon-lg": "size-10",
				fit: "h-fit w-fit",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	},
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
	asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
	({ className, variant = "default", size = "default", asChild = false, children, ...props }, ref) => {
		const Comp = asChild ? Slot.Root : "button";

		return (
			<Comp
				ref={ref}
				data-slot="button"
				data-variant={variant}
				data-size={size}
				className={cn(buttonVariants({ variant, size, className }))}
				{...props}
			>
				{asChild ? withKeyedSlotChildren(children) : children}
			</Comp>
		);
	},
);
Button.displayName = "Button";

export { Button, buttonVariants };
