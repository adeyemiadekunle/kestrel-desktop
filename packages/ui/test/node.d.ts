/** The one thing that the tests need of Node, in place of all its types. */
declare module "node:fs" {
  export function readFileSync(path: URL, encoding: "utf8"): string;
}
