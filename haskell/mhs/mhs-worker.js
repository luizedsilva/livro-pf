/*
 * mhs-worker.js
 * Roda o interpretador MicroHs em um Web Worker, fora da página: um programa em
 * laço infinito não trava o livro, basta encerrar o worker.
 *
 * Recebe:  { files: {nome: texto}, commands: [linha, ...] }
 * Envia:   { type: "ready" }                 interpretador pronto
 *          { type: "out", index, text }      trecho da saída do comando index
 *          { type: "done", index }           comando index terminou
 *          { type: "fatal", text }           o interpretador parou
 *
 * O prompt é trocado por um caractere de controle (PROMPT). Assim se sabe onde
 * termina o eco da linha digitada e onde termina a saída de cada comando.
 */
"use strict";

const PROMPT = 2;
const FLUSH = 1000;

let started = false;        // o primeiro prompt já apareceu
let commands = [];
let index = -1;
let echo = true;            // lendo o eco da linha digitada
let bytes = [];
let stderrText = "";
const decoder = new TextDecoder();

function flush() {
  if (!bytes.length) return;
  const text = decoder.decode(new Uint8Array(bytes), { stream: true });
  bytes = [];
  if (text) postMessage({ type: "out", index, text });
}

function send(line) {
  for (const b of new TextEncoder().encode(line + "\n")) Module._set_input_char(b);
}

function nextCommand() {
  index++;
  echo = true;
  if (index < commands.length) send(commands[index]);
}

function output(code) {
  if (code === null) return;
  const c = code < 0 ? code + 256 : code;
  if (!started) {
    if (c === PROMPT) { started = true; postMessage({ type: "ready" }); }
    return;
  }
  if (index < 0 || index >= commands.length) return;
  if (echo) {
    if (c === 10) echo = false;
    return;
  }
  if (c === PROMPT) {
    flush();
    postMessage({ type: "done", index });
    setTimeout(nextCommand, 0);
    echo = true;
    return;
  }
  bytes.push(c);
  if (c === 10 || bytes.length >= FLUSH) flush();
}

function errorOutput(code) {
  if (code === null) return;
  if (started) { output(code); }
  stderrText = (stderrText + String.fromCharCode(code < 0 ? code + 256 : code)).slice(-2000);
}

function fatal(what) {
  flush();
  postMessage({ type: "fatal", text: String(what || "") + "\n" + stderrText });
}

self.Module = {
  arguments: [],
  locateFile: file => new URL(file, self.location.href).href,
  preRun: [() => {
    Module.FS.init(() => null, output, errorOutput);
    Module.FS.writeFile(".mhsi_rc", ":set prompt=" + String.fromCharCode(PROMPT) + "\n");
  }],
  onAbort: fatal,
  onExit: code => fatal("fim: " + code)
};

self.addEventListener("message", e => {
  for (const [name, text] of Object.entries(e.data.files || {})) Module.FS.writeFile(name, text);
  commands = e.data.commands;
  index = -1;
  nextCommand();
});

importScripts("mhs-embed.js");
