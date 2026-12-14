/**
 * A side sheet — the detail panel's container.
 *
 * The design system has no sheet, so it is composed from its parts as "Extending the system"
 * directs: the popover surface (popover background, ring, soft shadow), a 14 px radius on the
 * inner edge, the dialog scrim and the 180 ms ease-out entrance. It floats with an 8 px inset
 * from the window edge on wide screens and goes edge-to-edge on phones.
 */
import * as SheetPrimitive from "@radix-ui/react-dialog";
import type * as React from "react";

import { Close } from "@/components/icons";
import { cn } from "@/lib/utils";

/** Root of a side sheet; controls whether it is open. */
function Sheet(props: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

/** The element that opens the sheet. */
function SheetTrigger(props: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

/** Any element that should close the sheet when pressed. */
function SheetClose(props: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

/** The sheet itself, sliding in from `side`, with an optional scrim and close button. */
function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  overlay = true,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "right" | "left" | "bottom";
  showCloseButton?: boolean;
  /** A dimmed scrim behind the sheet. Off for the reading panel, which sits beside the grid. */
  overlay?: boolean;
}) {
  return (
    <SheetPrimitive.Portal>
      {overlay ? <SheetPrimitive.Overlay data-slot="sheet-overlay" className="bs-sheet-scrim" /> : null}
      <SheetPrimitive.Content
        data-slot="sheet-content"
        data-side={side}
        className={cn("bs-sheet", className)}
        {...props}
      >
        {children}
        {showCloseButton ? (
          <SheetPrimitive.Close className="icon-btn bs-sheet-close" aria-label="Close">
            <Close />
          </SheetPrimitive.Close>
        ) : null}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

/** The title block at the top of a sheet. */
function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sheet-header" className={cn("bs-sheet-head", className)} {...props} />;
}

/** The sheet's heading, which Radix also uses as its accessible name. */
function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn("dialog-title", className)} {...props} />;
}

/** A quiet line under the title. */
function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description data-slot="sheet-description" className={cn("text-hint text-text-3", className)} {...props} />
  );
}

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetDescription };
