/**
 * Right-click menus. They share the dropdown menu's surface and row classes (`menuSurface`,
 * `menuItem`), so a context menu and the button menu beside it can never drift apart.
 */
import * as ContextMenuPrimitive from "@radix-ui/react-context-menu";
import { CheckIcon, ChevronRightIcon } from "@/components/icons";
import type * as React from "react";

import { cn } from "@/lib/utils";
import { menuItem, menuSurface } from "./dropdown-menu";

/** Root of a context menu. */
function ContextMenu(props: React.ComponentProps<typeof ContextMenuPrimitive.Root>) {
  return <ContextMenuPrimitive.Root data-slot="context-menu" {...props} />;
}

/** The region that opens the menu on right-click or long-press. */
function ContextMenuTrigger(props: React.ComponentProps<typeof ContextMenuPrimitive.Trigger>) {
  return <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" {...props} />;
}

/** The floating menu, capped to the space available so long menus scroll instead of overflowing. */
function ContextMenuContent({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        data-slot="context-menu-content"
        className={cn(
          menuSurface,
          "max-h-(--radix-context-menu-content-available-height) overflow-y-auto",
          className,
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

/**
 * One menu row; `variant="destructive"` colours actions that delete, `inset` aligns it with
 * rows that carry a check mark.
 */
function ContextMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Item> & {
  inset?: boolean;
  variant?: "default" | "destructive";
}) {
  return (
    <ContextMenuPrimitive.Item
      data-slot="context-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(menuItem, inset && "pl-8", className)}
      {...props}
    />
  );
}

/** A row that toggles a setting, with the accent tick on the right when on. */
function ContextMenuCheckboxItem({
  className,
  children,
  checked,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.CheckboxItem>) {
  return (
    <ContextMenuPrimitive.CheckboxItem
      data-slot="context-menu-checkbox-item"
      checked={checked}
      className={cn(menuItem, className)}
      {...props}
    >
      <span className="menu-label">{children}</span>
      <ContextMenuPrimitive.ItemIndicator className="menu-check">
        <CheckIcon size={16} />
      </ContextMenuPrimitive.ItemIndicator>
    </ContextMenuPrimitive.CheckboxItem>
  );
}

/** A small heading above a group of rows. */
function ContextMenuLabel({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Label>) {
  return (
    <ContextMenuPrimitive.Label
      data-slot="context-menu-label"
      className={cn("menu-header", className)}
      {...props}
    />
  );
}

/** A hairline between groups of rows. */
function ContextMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn("menu-sep", className)}
      {...props}
    />
  );
}

/** The keyboard shortcut for a row, pushed to its right edge. */
function ContextMenuShortcut({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      className={cn("menu-kbd ml-auto", className)}
      {...props}
    />
  );
}

/** Root of a nested submenu. */
function ContextMenuSub(props: React.ComponentProps<typeof ContextMenuPrimitive.Sub>) {
  return <ContextMenuPrimitive.Sub data-slot="context-menu-sub" {...props} />;
}

/** The row that opens a submenu, with a chevron on the right. */
function ContextMenuSubTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.SubTrigger>) {
  return (
    <ContextMenuPrimitive.SubTrigger
      data-slot="context-menu-sub-trigger"
      className={cn(menuItem, className)}
      {...props}
    >
      {children}
      <span className="menu-sub ml-auto">
        <ChevronRightIcon size={14} />
      </span>
    </ContextMenuPrimitive.SubTrigger>
  );
}

/** The submenu's own floating surface. */
function ContextMenuSubContent({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.SubContent>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.SubContent
        data-slot="context-menu-sub-content"
        className={cn(
          menuSurface,
          "max-h-(--radix-context-menu-content-available-height) overflow-y-auto",
          className,
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

export {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuCheckboxItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
};
