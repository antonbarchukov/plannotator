import { powerShellEncoded } from "./inbox-run-shell";
import { windowsSystemPrograms } from "./windows-system-programs";

const TERMINAL_SCRIPT = ["on run argv", 'tell application "Terminal"', "activate", "do script (item 1 of argv)", "end tell", "end run"];
const HERDR_SCRIPT = [
  'out=$("$1" run --bg --no-parent --outlive-parent /bin/sh -c "$4" 2>/dev/null) || exit 1',
  'addr=$(printf \'%s\' "$out" | sed -n \'s/.*"address"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p\' | head -n 1)',
  '[ -n "$addr" ] || exit 1',
  'if [ -n "$2" ]; then "$2" do terminal.show --terminal "$addr" >/dev/null 2>&1 || { [ "$3" = "darwin" ] && open -a Herdr >/dev/null 2>&1 || true; }; fi',
].join("\n");

export function terminalWindowArgv(command: string, platform: NodeJS.Platform, which: (name: string) => string | null, env: NodeJS.ProcessEnv = process.env): string[] | null {
  if (platform !== "win32") {
    const hc = which("hc");
    if (hc) return ["/bin/sh", "-c", HERDR_SCRIPT, "plannotator-herdr", hc, which("herdr-app") ?? "", platform, command];
  }
  const osascript = which("osascript");
  if (osascript) return [osascript, ...TERMINAL_SCRIPT.flatMap((line) => ["-e", line]), command];
  if (platform !== "win32") return null;
  const system = windowsSystemPrograms(env);
  return [system.cmd, "/d", "/c", "start", "", which("pwsh") ?? system.powershell, "-NoLogo", "-NoExit", "-ExecutionPolicy", "Bypass", "-EncodedCommand", powerShellEncoded(command)];
}
