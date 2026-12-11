/**
 * The building blocks every Settings section is made of: a labelled row with its hint, a
 * switch row, a section heading, a banner and a copyable line of code.
 */
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Check, Copy } from "@/components/icons";
import { Switch } from "@/components/ui/controls";
import { Badge } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export function Row({ label, hint, children, cost }: { label: ReactNode; hint?: ReactNode; children?: ReactNode; cost?: string }) {
  return (
    <div className="form-row">
      <div className="min-w-0">
        <div className="form-row-label flex flex-wrap items-center gap-1.5">
          {label}
          {cost ? <Badge variant="outline">{cost}</Badge> : null}
        </div>
        {hint ? <div className="form-row-hint bs-hint-wide">{hint}</div> : null}
      </div>
      {children ? <div className="form-row-control">{children}</div> : null}
    </div>
  );
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
  cost,
  disabled,
}: {
  label: string;
  hint: ReactNode;
  checked: boolean;
  onChange: (value: boolean) => void;
  cost?: string;
  disabled?: boolean;
}) {
  return (
    <Row label={label} hint={hint} cost={cost}>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} disabled={disabled} />
    </Row>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return <h3 className="bs-settings-heading">{children}</h3>;
}

export function Note({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "warning" | "success" | "danger" }) {
  return <div className={cn("bs-banner", `is-${tone}`)}>{children}</div>;
}

export function CodeLine({ code, block = false }: { code: string; block?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={cn("bs-code", block && "is-block")}>
      <code>{code}</code>
      <button
        type="button"
        className="icon-btn"
        aria-label="Copy"
        onClick={() => {
          void navigator.clipboard.writeText(code).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            },
            () => toast.error("Could not copy to the clipboard", { description: "Select the text and copy it by hand." }),
          );
        }}
      >
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </div>
  );
}
