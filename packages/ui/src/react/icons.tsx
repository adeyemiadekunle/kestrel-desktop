import React from "react";

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      {children}
    </svg>
  );
}

export const CloseIcon = () => (
  <Icon>
    <path d="M3 3l8 8M11 3l-8 8" />
  </Icon>
);

export const ChevronIcon = ({ open }: { open: boolean }) => (
  <Icon>
    <path d={open ? "M3.5 5.5L7 9l3.5-3.5" : "M5.5 3.5L9 7l-3.5 3.5"} />
  </Icon>
);

export const CheckIcon = () => (
  <Icon>
    <path d="M2.5 7.5l3 3 6-7" />
  </Icon>
);

export const OpenIcon = () => (
  <Icon>
    <path d="M5.5 3H3v8h8V8.5M8 3h3v3M11 3L6.5 7.5" />
  </Icon>
);

export const UndoIcon = () => (
  <Icon>
    <path d="M4.5 5.5H2V3M2.2 5.4A5 5 0 1 1 3.5 10.5" />
  </Icon>
);

/** Any step that has no icon of its own. */
export const StepIcon = () => (
  <Icon>
    <circle cx="7" cy="7" r="2.5" />
  </Icon>
);

export const ThoughtIcon = () => (
  <Icon>
    <path d="M7 2v2M7 10v2M2 7h2M10 7h2M3.5 3.5l1.3 1.3M9.2 9.2l1.3 1.3M10.5 3.5L9.2 4.8M4.8 9.2l-1.3 1.3" />
  </Icon>
);
