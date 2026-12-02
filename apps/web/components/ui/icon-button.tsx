import Link from "next/link";
import type { LucideIcon } from "lucide-react";

type Props = {
  label: string;
  icon: LucideIcon;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  tone?: "default" | "primary";
  /** Show the label as visible text (use for a screen's primary action). */
  showLabel?: boolean;
};

/**
 * Icon control. By default it is icon-only and the label is both the accessible name and the
 * hover/focus tooltip; with `showLabel` the label is rendered as visible text instead.
 */
export function IconButton({ label, icon: Icon, onClick, href, disabled, tone = "default", showLabel = false }: Props) {
  const className = `icon-btn focus-ring${tone === "primary" ? " icon-btn-primary" : ""}${showLabel ? " icon-btn-labeled" : ""}`;
  const glyph = <Icon size={17} aria-hidden="true" />;
  const content = showLabel ? <>{glyph}<span>{label}</span></> : glyph;
  const a11y = showLabel ? {} : { "aria-label": label, "data-tip": label };
  if (href) return <Link href={href} className={className} {...a11y}>{content}</Link>;
  return <button type="button" className={className} {...a11y} disabled={disabled} onClick={onClick}>{content}</button>;
}
