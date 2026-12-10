import type { HTMLAttributes } from "react";
import { cx } from "../../lib/format";

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("rounded-card border border-line bg-surface", className)} {...rest} />;
}
