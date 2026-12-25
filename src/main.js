import "./style.css";

import { EditorView, basicSetup } from "codemirror";
import { EditorState, Compartment } from "@codemirror/state";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { python } from "@codemirror/lang-python";
import { cpp } from "@codemirror/lang-cpp";
import { StreamLanguage } from "@codemirror/language";
import { lua } from "@codemirror/legacy-modes/mode/lua";

const $ = selector => document.querySelector(selector);

// Mesmo endereço local do backend.
const API = "http://127.0.0.1:4174";

const languages = {
  javascript: javascript(),
  html: html(),
  css: css(),
  python: python(),
  lua: StreamLanguage.define(lua),
  c: cpp(),
  cpp: cpp(),
  java: cpp()
};

const extensions = new Compartment();

const files = {
  "main.js": {
    language: "javascript",
    content: 'console.log("Olá, ZasperIDE!");'
  },
  "index.html": {
    language: "html",
    content: '<h1>Olá, ZasperIDE!</h1>\n<p>Meu primeiro projeto.</p>'
  },
  "style.css": {
    language: "css",
    content: 'body { font-family: sans-serif; padding: 24px; }'
  },
  "main.py": {
    language: "python",
    content: 'print("Olá do Python!")'
  },
  "main.lua": {
    language: "lua",
    content: 'print("Olá do Lua!")'
  },
  "main.c": {
    language: "c",
    content: '#include <stdio.h>\n\nint main() {\n    printf("Olá do C!\\n");\n    return 0;\n}'
  },
  "main.cpp": {
    language: "cpp",
    content: '#include <iostream>\n\nint main() {\n    std::cout << "Olá do C++!" << std::endl;\n    return 0;\n}'
  },
  "Main.java": {
    language: "java",
    content: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Olá do Java!");\n    }\n}'
  }
};

let currentFile = "main.js";
let currentLanguage = "javascript";

const editor = new EditorView({
  state: EditorState.create({
    doc: files[currentFile].content,
    extensions: [
      basicSetup,
      extensions.of(languages.javascript),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          files[currentFile].content = update.state.doc.toString();
        }
      })
    ]
  }),
  parent: $("#editor")
});

function output(message) {
  $("#consoleOutput").textContent = message;
}

function detectLanguage(name) {
  const ext = name.split(".").pop().toLowerCase();

  const map = {
    js: "javascript",
    html: "html",
    css: "css",
    py: "python",
    lua: "lua",
    c: "c",
    h: "c",
    cpp: "cpp",
    cc: "cpp",
    java: "java"
  };

  return map[ext] || "javascript";
}

function changeLanguage(language) {
  if (!languages[language]) return;

  currentLanguage = language;

  editor.dispatch({
    effects: extensions.reconfigure(languages[language])
  });

  $("#language").value = language;
}

function openFile(name) {
  if (!files[name]) return;

  currentFile = name;
  currentLanguage = files[name].language;

  $("#currentFile").textContent = name;
  $("#language").value = currentLanguage;

  editor.dispatch({
    changes: {
      from: 0,
      to: editor.state.doc.length,
      insert: files[name].content
    },
    effects: extensions.reconfigure(languages[currentLanguage])
  });

  renderFiles();
}

function renderFiles() {
  const list = $("#fileList");
  list.innerHTML = "";

  for (const name of Object.keys(files)) {
    const button = document.createElement("button");

    button.textContent = name;

    if (name === currentFile) {
      button.classList.add("active");
    }

    button.addEventListener("click", () => {
      openFile(name);
      showPage("editorPage");
    });

    list.appendChild(button);
  }
}

function createFile() {
  const name = prompt("Nome do arquivo, incluindo extensão:");

  if (!name) return;

  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) {
    alert("Nome de arquivo inválido.");
    return;
  }

  if (files[name]) {
    alert("Esse arquivo já existe.");
    return;
  }

  files[name] = {
    language: detectLanguage(name),
    content: ""
  };

  openFile(name);
  showPage("editorPage");
}

async function checkBackend() {
  const status = $("#connectionStatus");

  try {
    const response = await fetch(API + "/api/health", {
      method: "GET",
      cache: "no-store"
    });

    if (!response.ok) {
      throw new Error("HTTP " + response.status);
    }

    const data = await response.json();

    status.textContent = data.success
      ? "Backend conectado"
      : "Backend com problemas";

    status.dataset.status = data.success ? "connected" : "error";

  } catch (error) {
    status.textContent = "Backend desconectado";
    status.dataset.status = "disconnected";
  }
}

async function runCode() {
  const code = editor.state.doc.toString();
  const language = currentLanguage;

  if (language === "html" || language === "css") {
    updatePreview();
    showPage("previewPage");
    output("Preview atualizado.");
    return;
  }

  const button = $("#runBtn");

  button.disabled = true;
  button.textContent = "Executando...";

  output("Executando " + language + "...");

  try {
    const response = await fetch(API + "/api/run", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        language,
        code
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Falha na execução.");
    }

    const messages = [
      result.stdout || "",
      result.stderr || "",
      result.timedOut ? "Tempo limite excedido." : "",
      result.exitCode !== undefined
        ? "Código de saída: " + result.exitCode
        : ""
    ].filter(Boolean);

    output(
      messages.join("\n") ||
      (result.success ? "Execução concluída." : "Execução falhou.")
    );

  } catch (error) {
    output(
      "Falha na comunicação com o backend.\n" +
      error.message +
      "\nVerifique se o servidor continua ativo na porta 4174."
    );
  } finally {
    button.disabled = false;
    button.textContent = "▶ Executar";
  }

  showPage("consolePage");
}

function updatePreview() {
  const htmlCode = files["index.html"]?.content || "";
  const cssCode = files["style.css"]?.content || "";

  const safeCss = cssCode.replace(/<\/style/gi, "<\\/style");

  $("#preview").srcdoc =
    htmlCode + "<style>" + safeCss + "</style>";
}

function saveFile() {
  const blob = new Blob(
    [editor.state.doc.toString()],
    { type: "text/plain;charset=utf-8" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = currentFile;
  link.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showPage(pageId) {
  document.querySelectorAll(".page").forEach(page => {
    page.classList.toggle("active", page.id === pageId);
  });

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === pageId
    );
  });

  if (pageId === "previewPage") {
    updatePreview();
  }
}

$("#language").addEventListener("change", event => {
  changeLanguage(event.target.value);
});

$("#runBtn").addEventListener("click", runCode);
$("#saveBtn").addEventListener("click", saveFile);
$("#newFile").addEventListener("click", createFile);
$("#newFile2").addEventListener("click", createFile);
$("#refreshPreview").addEventListener("click", updatePreview);
$("#clearConsole").addEventListener("click", () => {
  output("Console limpa.");
});

document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

renderFiles();
checkBackend();
setInterval(checkBackend, 5000);

console.log("ZasperIDE carregada.");
