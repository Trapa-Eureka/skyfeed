import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../../../scripts/stack-up.sh", import.meta.url));

// Stands in for Docker: records each call with the CMS address it was given, and answers `ps` as told.
const fakeDocker = `#!/usr/bin/env bash
echo "$*|\${CMS_URL-unset}" >> "$CALLS"
case "$*" in
  *" ps "*) echo "\${FAKE_CMS_ID-}"; exit "\${FAKE_PS_EXIT:-0}" ;;
esac
`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "stack-up-"));
  writeFileSync(join(dir, "docker"), fakeDocker);
  chmodSync(join(dir, "docker"), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function stackUp(env: Record<string, string> = {}) {
  const calls = join(dir, "calls");
  let failed = false;
  try {
    const { CMS_URL: _, ...inherited } = process.env;
    execFileSync("bash", [script], { env: { ...inherited, PATH: `${dir}${delimiter}${process.env.PATH}`, CALLS: calls, ...env }, stdio: "pipe" });
  } catch {
    failed = true;
  }
  const lines = readFileSync(calls, "utf8").split("\n");
  return { failed, asked: lines.filter((line) => line.includes(" ps ")), up: lines.filter((line) => line.startsWith("compose up ")) };
}

// Only the CMS counts, and only while it runs: any other question would also find other containers.
const asked = ["compose --profile cms ps -q --status running cms|unset"];

describe("pnpm stack:up", () => {
  it("R-CMS-03 keeps the console connected to a CMS that is running", () => {
    expect(stackUp({ FAKE_CMS_ID: "3f9c" })).toEqual({ failed: false, asked, up: ["compose up -d --build --wait|http://cms:1337"] });
  });

  it("R-CMS-02 gives the console no CMS address when the CMS is not running", () => {
    expect(stackUp()).toEqual({ failed: false, asked, up: ["compose up -d --build --wait|unset"] });
  });

  it("R-CMS-03 starts nothing when it cannot tell whether the CMS is running", () => {
    expect(stackUp({ FAKE_PS_EXIT: "1" })).toEqual({ failed: true, asked, up: [] });
  });
});
