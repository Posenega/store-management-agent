import type { ButtonHTMLAttributes } from "react";
import { Link, type LinkProps } from "react-router";
import { cx } from "../../lib/format";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "md" | "sm";

const base =
  "inline-flex items-center justify-center gap-2 rounded-control font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";

const variants: Record<Variant, string> = {
  primary: "bg-brand-600 text-white hover:bg-brand-700",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-canvas",
  ghost: "text-ink hover:bg-canvas",
  danger: "bg-bad-700 text-white hover:opacity-90",
};

const sizes: Record<Size, string> = {
  md: "h-10 px-4 text-[15px]",
  sm: "h-8 px-3 text-sm",
};

interface StyleProps {
  variant?: Variant;
  size?: Size;
}

const classes = ({ variant = "primary", size = "md" }: StyleProps, extra?: string) =>
  cx(base, variants[variant], sizes[size], extra);

export function Button({
  variant,
  size,
  className,
  type = "button",
  ...rest
}: StyleProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={classes({ variant, size }, className)} {...rest} />;
}

/** A link that looks like a button, for actions that go to another screen. */
export function ButtonLink({ variant, size, className, ...rest }: StyleProps & LinkProps) {
  return <Link className={classes({ variant, size }, className)} {...rest} />;
}
