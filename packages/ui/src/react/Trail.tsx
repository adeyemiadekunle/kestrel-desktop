import React from "react";
import { KestrelMark } from "./KestrelMark.js";

export interface TrailProps {
  children: React.ReactNode;
  /** What Kestrel does now. The bird hovers at the end of the line for as long as this is set. */
  working?: React.ReactNode;
}

/** The line that the steps of a reply hang on, in the order in which they happened. */
export function Trail({ children, working }: TrailProps) {
  return (
    <div className="k-trail">
      {children}
      {working && (
        <div className="k-trail-end">
          <KestrelMark size={20} working />
          {working}
        </div>
      )}
    </div>
  );
}
