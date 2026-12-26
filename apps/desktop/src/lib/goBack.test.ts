import { describe, expect, it } from "vitest";
import type { ChatItem } from "./desk";
import { messageNumber } from "./goBack";

const image = { mediaType: "image/png", dataBase64: "" };
const said = (id: number, text: string, images = 0): ChatItem => ({
  id,
  kind: "user",
  text,
  images: Array(images).fill(image),
});
/** As Kestrel lists them, from the first to the last. */
const known = (...texts: string[]) =>
  texts.map((text) => ({ text, imageCount: 0 })).reverse();

describe("messageNumber", () => {
  it("counts from the last message", () => {
    const items: ChatItem[] = [
      said(1, "a"),
      { id: 2, kind: "text", text: "b", open: false },
      said(3, "b"),
      said(4, "c"),
    ];
    const numbers = [1, 3, 4].map((id) => messageNumber(items, id, known("a", "b", "c")));
    expect(numbers).toEqual([3, 2, 1]);
  });

  it("passes over what Kestrel does not have", () => {
    const items = [said(1, "in a summary"), said(2, "a"), said(3, "never arrived"), said(4, "b")];
    const numbers = [1, 2, 3, 4].map((id) => messageNumber(items, id, known("a", "b")));
    expect(numbers).toEqual([null, 2, null, 1]);
  });

  it("tells the same words apart, or says that it cannot", () => {
    const same = [said(1, "go on"), said(2, "go on"), said(3, "go on")];
    expect(messageNumber(same, 2, known("go on", "go on", "go on"))).toBe(2);
    for (const id of [1, 2, 3]) expect(messageNumber(same, id, known("go on", "go on"))).toBeNull();
  });

  it("tells messages apart by their images", () => {
    const items = [said(1, "look", 1), said(2, "look")];
    const earlier = [{ text: "look", imageCount: 1 }];
    expect(messageNumber(items, 1, earlier)).toBe(1);
    expect(messageNumber(items, 2, earlier)).toBeNull();
  });

  it("leaves out what was added while Kestrel worked", () => {
    const added: ChatItem = { id: 2, kind: "user", text: "b", images: [], steer: "seen" };
    const items = [said(1, "a"), added, said(3, "b")];
    expect(messageNumber(items, 2, known("a", "b"))).toBeNull();
    expect(messageNumber(items, 3, known("a", "b"))).toBe(1);
  });

  it("knows nothing if Kestrel has a message that is not shown", () => {
    expect(messageNumber([said(1, "a")], 1, known("a", "b"))).toBeNull();
    expect(messageNumber([said(1, "a")], 1, [])).toBeNull();
  });
});
