import express from "express";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

const app = express();
const PORT = 4174;
const HOST = "127.0.0.1";

app.use(express.json({ limit: "256kb" }));

const runtimes = {
  javascript: { command: "node", file: "main.js" },
  python: { command: "python", file: "main.py" },
  lua: { command: "lua", file: "main.lua" },
  c: { command: "gcc", file: "main.c", output: "program" },
  cpp: { command: "g++", file: "main.cpp", output: "program" },
  java: { command: "javac", file: "Main.java", output: "Main" }
};

function execute(command, args, cwd, timeout = 8000) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let finished = false;
    let timedOut = false;

    const child = spawn(command, args, {
      cwd,
      shell: false,
      env: {
        PATH: process.env.PATH || "",
        HOME: process.env.HOME || "",
        TMPDIR: os.tmpdir()
      },
      stdio: ["ignore", "pipe", "pipe"]
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeout);

    function collect(target, chunk) {
      if (target === "stdout") stdout += chunk.toString();
      else stderr += chunk.toString();

      if (stdout.length + stderr.length > 1024 * 1024) {
        child.kill("SIGKILL");
      }
    }

    child.stdout.on("data", chunk => collect("stdout", chunk));
    child.stderr.on("data", chunk => collect("stderr", chunk));

    child.on("error", error => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({
        success: false,
        stdout,
        stderr: error.message,
        timedOut
      });
    });

    child.on("close", code => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({
        success: code === 0 && !timedOut,
        stdout,
        stderr,
        exitCode: code,
        timedOut
      });
    });
  });
}

app.get("/api/health", async (_req, res) => {
  const available = {};

  for (const [language, config] of Object.entries(runtimes)) {
    const paths = (process.env.PATH || "").split(path.delimiter);
    let found = false;

    for (const directory of paths) {
      try {
        await fs.access(path.join(directory, config.command));
        found = true;
        break;
      } catch {}
    }

    available[language] = found;
  }

  res.json({ success: true, runtimes: available });
});

app.post("/api/run", async (req, res) => {
  const { language, code } = req.body || {};

  if (typeof code !== "string" || code.length > 200000) {
    return res.status(400).json({
      success: false,
      error: "Código inválido ou muito grande."
    });
  }

  if (language === "json") {
    try {
      const parsed = JSON.parse(code);
      return res.json({
        success: true,
        stdout: JSON.stringify(parsed, null, 2),
        stderr: ""
      });
    } catch (error) {
      return res.json({
        success: false,
        stdout: "",
        stderr: error.message
      });
    }
  }

  const config = runtimes[language];

  if (!config) {
    return res.status(400).json({
      success: false,
      error: "Linguagem não suportada."
    });
  }

  const directory = path.join(os.tmpdir(), "zasper-" + randomUUID());

  try {
    await fs.mkdir(directory, { recursive: true });

    const sourceFile = path.join(directory, config.file);
    await fs.writeFile(sourceFile, code, "utf8");

    let result;

    if (language === "c" || language === "cpp") {
      result = await execute(
        config.command,
        [config.file, "-o", config.output],
        directory
      );

      if (result.success) {
        result = await execute("./" + config.output, [], directory);
      }
    } else if (language === "java") {
      result = await execute("javac", ["Main.java"], directory);

      if (result.success) {
        result = await execute("java", ["Main"], directory);
      }
    } else {
      result = await execute(config.command, [config.file], directory);
    }

    res.json(result);
  } catch (error) {
    res.status(500).json({
      success: false,
      stdout: "",
      stderr: error.message
    });
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

app.listen(PORT, HOST, () => {
  console.log("ZasperIDE Backend iniciado em http://" + HOST + ":" + PORT);
});
