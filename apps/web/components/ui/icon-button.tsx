import Link from "next/link";
import type { LucideIcon } from "lucide-react";

type Props = {
  label: string;
  icon: LucideIcon;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  tone?: "default" | "primary";
};

/** Icon-only control. The label is both the accessible name and the hover/focus tooltip. */
export function IconButton({ label, icon: Icon, onClick, href, disabled, tone = "default" }: Props) {
  const className = `icon-btn focus-ring${tone === "primary" ? " icon-btn-primary" : ""}`;
  const glyph = <Icon size={17} aria-hidden="true" />;
  if (href) return <Link href={href} className={className} aria-label={label} data-tip={label}>{glyph}</Link>;
  return <button type="button" className={className} aria-label={label} data-tip={label} disabled={disabled} onClick={onClick}>{glyph}</button>;
}
