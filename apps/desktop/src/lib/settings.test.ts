import { describe, expect, it } from "vitest";
import { fromLines, fromVariables } from "./settings";

describe("settings", () => {
  it("reads lists that are written by line", () => {
    expect(fromLines(" docs.rs \n\n*.python.org\n")).toEqual(["docs.rs", "*.python.org"]);
  });

  it("reads variables, with spaces inside of quotes", () => {
    expect(fromVariables(`A=1 B_2="two words" C='x=y' D=`)).toEqual({
      A: "1",
      B_2: "two words",
      C: "x=y",
      D: "",
    });
    expect(fromVariables("nothing here")).toEqual({});
  });
});
