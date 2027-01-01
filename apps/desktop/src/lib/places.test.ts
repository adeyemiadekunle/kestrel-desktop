import { describe, expect, it } from "vitest";
import { describeStep } from "./desk";
import { ownPath, rootOf, systemOf } from "./places";
import { shortCwd } from "./terminal";

const PROJECT = "\\\\wsl.localhost\\Ubuntu-24.04\\home\\me\\my project";

describe("where projects are", () => {
  it("knows a folder in WSL by its path", () => {
    expect(systemOf(PROJECT)).toBe("Ubuntu-24.04");
    expect(ownPath(PROJECT)).toBe("/home/me/my project");
    expect(systemOf("\\\\wsl$\\Debian")).toBe("Debian");
    expect(ownPath("\\\\wsl$\\Debian")).toBe("/");
    expect(systemOf(rootOf("Ubuntu"))).toBe("Ubuntu");
  });

  it("leaves other folders as they are", () => {
    for (const path of ["C:\\work", "/home/me", "\\\\server\\share\\x", ""]) {
      expect(systemOf(path)).toBeNull();
      expect(ownPath(path)).toBe(path);
    }
    expect(systemOf(null)).toBeNull();
  });

  it("shows paths in steps and in the terminal as Linux has them", () => {
    const step = describeStep("read_file", { path: "/home/me/my project/src/a.rs" }, "ok", PROJECT);
    expect(step.target).toBe("src/a.rs");
    expect(shortCwd(PROJECT, `${PROJECT}\\src`)).toBe("src");
    expect(shortCwd(PROJECT, "\\\\wsl.localhost\\Ubuntu-24.04\\etc")).toBe("/etc");
  });
});
