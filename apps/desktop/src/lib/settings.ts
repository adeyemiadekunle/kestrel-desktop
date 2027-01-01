export const SANDBOXES = [
  { value: "auto", label: "On" },
  { value: "os-enforced", label: "Required" },
  { value: "env-scrub", label: "Only hide keys" },
  { value: "none", label: "Off" },
];

/** Reads `NAME=value OTHER="with spaces"`. */
export function fromVariables(text: string): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const [, name, double, single, plain] of text.matchAll(
    /([A-Za-z_]\w*)=(?:"([^"]*)"|'([^']*)'|(\S*))/g,
  )) {
    variables[name] = double ?? single ?? plain ?? "";
  }
  return variables;
}
