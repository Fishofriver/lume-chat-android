import { clsx } from "clsx";

type LogoSize = "xs" | "sm" | "md" | "lg";

const SIZE_CLASS: Record<LogoSize, string> = {
  xs: "h-6 w-6 rounded-lg",
  sm: "h-8 w-8 rounded-[10px]",
  md: "h-9 w-9 rounded-xl",
  lg: "h-14 w-14 rounded-2xl",
};

export function LogoMark({
  size = "md",
  className,
}: {
  size?: LogoSize;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={clsx(
        "inline-grid shrink-0 place-items-center bg-gradient-to-br from-violet-500 via-fuchsia-500 to-amber-400 text-white shadow-sm ring-1 ring-inset ring-white/25",
        SIZE_CLASS[size],
        className,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        className={size === "xs" ? "h-[62%] w-[62%]" : "h-[58%] w-[58%]"}
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M12 2.2c.8 5.3 3.5 8 8.8 8.8-5.3.8-8 3.5-8.8 8.8-.8-5.3-3.5-8-8.8-8.8C8.5 10.2 11.2 7.5 12 2.2Z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
        Lume
      </span>
    </span>
  );
}
