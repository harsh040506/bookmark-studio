/**
 * Tooltips (`.tooltip` in styles/ui.css): ink pill, 12.5 px / 500, with the shortcut as
 * `<kbd>` chips. Appear after 450 ms; instantly when another tooltip was shown in the last
 * 400 ms (Radix's skip delay). Every icon-only control in the app has one.
 */
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type * as React from "react";

import { cn, shortcutParts } from "@/lib/utils";

/** Shares the tooltip timing across the app. Mount once near the root. */
function TooltipProvider({
  delayDuration = 450,
  skipDelayDuration = 400,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      skipDelayDuration={skipDelayDuration}
      {...props}
    />
  );
}

/** Root of one tooltip. */
function Tooltip(props: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
}

/*
  Whether the last thing the person did was press a key or use the pointer.

  Menus and dialogs hand focus back to the button that opened them when they close, and Radix
  opens a tooltip on focus. After a menu item was clicked, that left the button's tooltip
  standing over the page until something else was clicked, and every menu choice brought it
  back. Focus that follows a key press still shows the tooltip, which is what a keyboard user
  needs to know where they are.
*/
let lastInput: "keyboard" | "pointer" = "keyboard";
if (typeof window !== "undefined") {
  window.addEventListener("keydown", () => (lastInput = "keyboard"), { capture: true, passive: true });
  window.addEventListener("pointerdown", () => (lastInput = "pointer"), { capture: true, passive: true });
}

/**
 * The element the tooltip describes. Ignores focus that follows a pointer press, so a menu
 * closing does not leave its button's tooltip standing.
 */
function TooltipTrigger({ onFocus, ...props }: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      onFocus={(event) => {
        onFocus?.(event);
        // Radix skips its own focus handler when the event was default-prevented.
        if (lastInput === "pointer") event.preventDefault();
      }}
      {...props}
    />
  );
}

/** The tooltip bubble, kept 8 px clear of the window edge. */
function TooltipContent({
  className,
  sideOffset = 6,
  collisionPadding = 8,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn("tooltip bs-tooltip", className)}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

/** Shortcut chips for a tooltip or menu: "mod+K" → [Ctrl][K] or [⌘][K]. */
function KeyChips({ keys, className = "tooltip-kbd" }: { keys: string; className?: string }) {
  const parts = shortcutParts(keys);
  if (!parts.length) return null;
  return (
    <span className={className}>
      {parts.map((part, index) => (
        <kbd key={index}>{part}</kbd>
      ))}
    </span>
  );
}

/**
 * Wraps a control in a tooltip with an optional shortcut, in one line at the call site. Pass
 * `disabled` to render the child alone.
 */
function Hint({
  label,
  children,
  side = "bottom",
  keys,
  disabled,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  keys?: string;
  disabled?: boolean;
}) {
  if (disabled) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {keys ? <KeyChips keys={keys} /> : null}
      </TooltipContent>
    </Tooltip>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, Hint, KeyChips };
