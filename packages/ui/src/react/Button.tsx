import { clsx } from "clsx";
import React from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** `primary` is for the one thing to do next, so there is one at most. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({ variant = "secondary", size = "md", className, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={clsx("k-btn", `k-btn-${variant}`, `k-btn-${size}`, className)}
      {...rest}
    />
  );
}

export interface IconButtonProps extends Omit<ButtonProps, "title" | "aria-label"> {
  /** What it does. An icon alone does not say it, so this is shown on hover, and read aloud. */
  label: string;
}

export function IconButton({ label, variant = "ghost", size = "sm", className, ...rest }: IconButtonProps) {
  return (
    <Button
      variant={variant}
      size={size}
      className={clsx("k-btn-icon", className)}
      aria-label={label}
      title={label}
      {...rest}
    />
  );
}
