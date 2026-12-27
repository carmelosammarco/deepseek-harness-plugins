// src/executable.ts
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";
function resolveCodexExecutable(configuredPath) {
  if (configuredPath !== void 0) return codexAppServerArgv(configuredPath)[0];
  const executable = process.platform === "win32" ? "codex.exe" : "codex";
  const directories = [
    join(homedir(), ".local", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    ...(process.env.PATH ?? "").split(delimiter)
  ];
  for (const directory of new Set(directories)) {
    if (!isAbsolute(directory)) continue;
    try {
      return codexAppServerArgv(join(directory, executable))[0];
    } catch {
    }
  }
  throw new Error("subagent-codex: Codex CLI non trovata. Installa Codex o configura executablePath nel profilo Harness.");
}
function codexAppServerArgv(executablePath) {
  if (typeof executablePath !== "string" || executablePath.length === 0) {
    throw new Error("subagent-codex: executablePath is required; select your Codex CLI");
  }
  const executable = executablePath.startsWith("~/") ? resolve(homedir(), executablePath.slice(2)) : executablePath;
  if (!isAbsolute(executable)) {
    throw new Error("subagent-codex: executablePath must be absolute or start with ~/");
  }
  try {
    if (!statSync(executable).isFile()) throw new Error("not a file");
    accessSync(executable, constants.X_OK);
  } catch {
    throw new Error("subagent-codex: executablePath is not an accessible executable file");
  }
  return [executable, "app-server", "--stdio"];
}
export {
  codexAppServerArgv,
  resolveCodexExecutable
};
//# sourceMappingURL=executable.js.map
