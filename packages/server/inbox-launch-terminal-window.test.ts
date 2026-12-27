import { expect, test } from "bun:test";
import { terminalWindowArgv } from "./inbox-launch-terminal-window";

const none = () => null;
const command = `Set-Location -LiteralPath 'C:\\Users\\Zoë & co\\it''s "here"'; claude attach abc`;

test("Windows: cmd.exe and start never see the command's own characters, and PowerShell gets it whole", () => {
  const argv = terminalWindowArgv(command, "win32", none, { SystemRoot: "C:\\Windows" })!;
  expect(argv[0]).toBe("C:\\Windows\\System32\\cmd.exe");
  expect(argv.at(-1)).toMatch(/^[A-Za-z0-9+/=]+$/);
  expect(Buffer.from(argv.at(-1)!, "base64").toString("utf16le")).toBe(command);
});

test("macOS: the command is an argument of the script, never part of its text", () => {
  const argv = terminalWindowArgv(command, "darwin", (name) => (name === "osascript" ? "/usr/bin/osascript" : null))!;
  expect(argv.at(-1)).toBe(command);
  expect(argv.slice(0, -1).join("\n")).not.toContain("attach");
});

test("macOS and Linux prefer hc + herdr-app when hc is installed", () => {
  const which = (name: string) => (name === "hc" || name === "herdr-app" ? `/usr/local/bin/${name}` : null);
  const mac = terminalWindowArgv(command, "darwin", which)!;
  expect(mac[0]).toBe("/bin/sh");
  expect(mac[3]).toBe("plannotator-herdr");
  expect(mac[4]).toBe("/usr/local/bin/hc");
  expect(mac[5]).toBe("/usr/local/bin/herdr-app");
  expect(mac[6]).toBe("darwin");
  expect(mac.at(-1)).toBe(command);
  const linux = terminalWindowArgv(command, "linux", which)!;
  expect(linux[6]).toBe("linux");
  expect(linux.at(-1)).toBe(command);
});

test("Linux has none", () => {
  expect(terminalWindowArgv(command, "linux", none)).toBeNull();
});
