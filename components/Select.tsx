"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { clsx } from "clsx";

import { Modal } from "@/components/Modal";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  group?: string;
  disabled?: boolean;
}

interface SelectProps {
  id?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  emptyText?: string;
}

/**
 * App-styled replacement for native <select>. The trigger stays a real button
 * (accessible, keyboard focusable) and the options open in a modal sheet that
 * also participates in the Android back-gesture stack.
 */
export function Select({
  id,
  value,
  options,
  onChange,
  ariaLabel,
  title,
  placeholder = "请选择",
  disabled,
  className,
  emptyText = "暂无可选项",
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);

  const groups = useMemo(() => {
    const out: Array<{ name: string; options: SelectOption[] }> = [];
    for (const option of options) {
      const name = option.group ?? "";
      const last = out[out.length - 1];
      if (last && last.name === name) last.options.push(option);
      else out.push({ name, options: [option] });
    }
    return out;
  }, [options]);

  return (
    <>
      <button
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={clsx(
          "flex w-full min-w-0 items-center justify-between gap-1.5 rounded-xl border border-line bg-canvas px-2.5 text-left text-ink outline-none transition focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/25 disabled:cursor-not-allowed disabled:opacity-50",
          !selected && "text-faint",
          className,
        )}
      >
        <span className="min-w-0 truncate">{selected ? selected.label : placeholder}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
      </button>
      <Modal
        open={open}
        title={title ?? ariaLabel ?? "请选择"}
        onClose={() => setOpen(false)}
      >
        <div className="p-2" role="listbox" aria-label={ariaLabel ?? title}>
          {options.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-faint">{emptyText}</p>
          ) : (
            groups.map((group, groupIndex) => (
              <div key={`${group.name}-${groupIndex}`}>
                {group.name ? (
                  <p className="px-3 pb-1.5 pt-3 text-[11px] font-semibold uppercase tracking-wide text-faint">
                    {group.name}
                  </p>
                ) : null}
                {group.options.map((option) => {
                  const active = option.value === value;
                  return (
                    <button
                      key={`${option.group ?? ""}:${option.value}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      disabled={option.disabled}
                      onClick={() => {
                        onChange(option.value);
                        setOpen(false);
                      }}
                      className={clsx(
                        "flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40",
                        active ? "bg-accent-soft" : "hover:bg-black/5 dark:hover:bg-white/[0.06]",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span
                          className={clsx(
                            "block text-sm",
                            active ? "font-semibold text-accent" : "text-ink",
                          )}
                        >
                          {option.label}
                        </span>
                        {option.description ? (
                          <span className="mt-0.5 block text-[11px] leading-5 text-muted">
                            {option.description}
                          </span>
                        ) : null}
                      </span>
                      {active ? (
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </Modal>
    </>
  );
}
