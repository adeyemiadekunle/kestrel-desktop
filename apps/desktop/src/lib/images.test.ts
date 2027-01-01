import { describe, expect, it } from "vitest";
import { filesPasted } from "./images";

describe("filesPasted", () => {
  const picture = { name: "image.png", type: "image/png" } as File;
  const pasted = (texts: Record<string, string>, files = [picture]) =>
    filesPasted({ files: files as unknown as FileList, getData: (type) => texts[type] ?? "" });

  it("leaves cells of Excel as text, although a picture of them comes along", () => {
    expect(pasted({ "text/plain": "a\tb\r\n1\t2", "text/html": "<table></table>" })).toEqual([]);
  });

  it("attaches screenshots, pictures of web pages and copied files", () => {
    expect(pasted({})).toEqual([picture]);
    expect(pasted({ "text/html": "<img src=x>" })).toEqual([picture]);
    // Some systems add the name of the file.
    expect(pasted({ "text/plain": "image.png" })).toEqual([picture]);
  });
});
