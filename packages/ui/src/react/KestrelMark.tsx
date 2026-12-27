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

export interface KestrelLogoProps {
  /** The width of the bird. The name follows it. */
  size?: number;
  className?: string;
}

/** The bird with its name, where it says which app this is. */
export function KestrelLogo({ size = 20, className }: KestrelLogoProps) {
  return (
    <span className={clsx("k-logo", className)} style={{ fontSize: size * 0.75 }}>
      <KestrelMark size={size} />
      Kestrel
    </span>
  );
}
