import { clsx } from "clsx";
import React from "react";

export interface KestrelMarkProps {
  size?: number;
  working?: boolean;
  className?: string;
}

export function KestrelMark({ size = 18, working = false, className }: KestrelMarkProps) {
  return (
    <svg
      className={clsx("k-bird", working && "k-bird-working", className)}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <path className="k-wing-left" d="M1 4l7 3-2 3z" />
      <path className="k-wing-right" d="M15 4l-7 3 2 3z" />
      <path d="M6 7h4l-2 7z" />
    </svg>
  );
}
