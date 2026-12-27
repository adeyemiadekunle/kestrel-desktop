import React from "react";

/** The name of a file, and then its folder, which matters less and can be cut off. */
export function FilePath({ path }: { path: string }) {
  const at = path.lastIndexOf("/") + 1;
  return (
    <span className="k-file-path">
      {path.slice(at)}
      {at > 0 && <span className="k-file-folder"> {path.slice(0, at - 1)}</span>}
    </span>
  );
}
