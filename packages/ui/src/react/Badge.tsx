import { clsx } from "clsx";
import React from "react";

export type BadgeTone = "neutral" | "accent" | "slate" | "signal" | "good" | "warn" | "bad";

export interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}

export function Badge({ tone = "neutral", className, children }: BadgeProps) {
  return (
    <span className={clsx("k-badge", tone !== "neutral" && `k-badge-${tone}`, className)}>
      {children}
    </span>
  );
}
