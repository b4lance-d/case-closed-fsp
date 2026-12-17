import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col border-2 border-foreground bg-well p-4 text-well-foreground">
      <h2 className="mb-3 font-display text-base tracking-wider">{title}</h2>
      {children}
    </section>
  );
}

export function RadioRow({
  name,
  label,
  checked,
  disabled,
  onSelect,
}: {
  name: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap text-[13px]">
      <input
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
        className="size-4 shrink-0 accent-well-accent"
      />
      <span className="min-w-0">{label}</span>
    </label>
  );
}

/** A labelled progress bar for the encrypt / upload / download / decrypt steps. */
export function ProgressBar({ label, value }: { label: string; value: number }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="w-full" role="status">
      <div className="flex justify-between text-xs">
        <span>{label}</span>
        <span>{pct}%</span>
      </div>
      <div className="mt-1 h-2 w-full border border-border bg-well">
        <div className={cn("h-full bg-primary transition-[width]")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export const primaryButton =
  "w-full bg-primary px-6 py-3 font-display text-lg tracking-[0.15em] text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto";
