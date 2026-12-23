/*
 * livro-haskell.js
 * Transforma os blocos .hs-bloco (gerados pelo filtro haskell.lua) em editores
 * executáveis com o MicroHs compilado para WebAssembly.
 *
 * - O motor é carregado só no primeiro uso (cerca de 1,5 MB, depois em cache).
 * - Blocos com o mesmo "programa" se acumulam na ordem da página. As linhas
 *   import de todos eles vão para o início do programa.
 * - Cada execução usa um interpretador novo, em um Web Worker: nada fica de uma
 *   execução para outra, e laços infinitos são encerrados sem travar a página.
 * - "Rodar no GHC" envia o programa ao play.haskell.org (GHC de verdade).
 */
(function () {
  "use strict";

  const TIME_LIMIT = 10;            // segundos por execução
  const MAX_OUTPUT = 5000;          // caracteres de saída
  const MODULE = "Programa";
  const DEFAULT_PLAYGROUND = "https://play.haskell.org";
  const DEFAULT_GHC = "9.8.4";

  const scriptUrl = document.currentScript ? document.currentScript.src : "";

  function metaContent(name, fallback) {
    const meta = document.querySelector('meta[name="' + name + '"]');
    return (meta && meta.content) || fallback;
  }

  /** O filtro é incluído em site_libs/; a pasta haskell/mhs fica na raiz do site. */
  function workerUrl() {
    const i = scriptUrl.indexOf("site_libs/");
    const root = i >= 0 ? scriptUrl.slice(0, i) : new URL("..", scriptUrl).href;
    return root + "haskell/mhs/mhs-worker.js";
  }

  // ---------- Motor ----------

  let spare = null;                 // interpretador já carregado, à espera de uso
  let current = null;               // { block, stop } da execução em andamento
  let loadedOnce = false;

  function startEngine() {
    const worker = new Worker(workerUrl());
    const ready = new Promise((resolve, reject) => {
      worker.onmessage = e => {
        if (e.data.type === "ready") { loadedOnce = true; resolve(); }
        else if (e.data.type === "fatal") reject(new Error(e.data.text.trim()));
      };
      worker.onerror = e => { e.preventDefault(); reject(new Error(e.message || "não foi possível carregar " + workerUrl())); };
    });
    ready.catch(() => {});
    return { worker, ready };
  }

  function takeEngine() {
    const engine = spare || startEngine();
    spare = null;
    return engine;
  }

  // ---------- Utilidades ----------

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") node.className = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of children) node.append(c);
    return node;
  }

  function cleanExpression(text) {
    return text.replace(/\s+/g, " ").trim().replace(/^(ghci>|λ>)\s*/, "");
  }

  /** Traduz as mensagens mais comuns do MicroHs. */
  function translate(text) {
    return text
      .replace(/^no location: error: /gm, "Erro: ")
      .replace(/: error: /g, ": erro: ")
      .replace(/type mismatch/g, "tipos incompatíveis")
      .replace(/^( +)found: .*\n +expected: \{.*\n?/gm, "")       // lista longa dos símbolos aceitos
      .replace(/^( +)expected: +/gm, "$1esperado:   ")
      .replace(/^( +)actual: +/gm, "$1encontrado: ")
      .replace(/undefined value: /g, "nome não definido: ")
      .replace(/undefined type: /g, "tipo não definido: ")
      .replace(/no instance for \(IsString ([A-Z]\w*)\)/g, "tipos incompatíveis: um texto entre aspas não é do tipo $1")
      .replace(/no instance for \(IsString [a-z]\w*\)/g, "tipos incompatíveis: há um texto entre aspas onde se espera outro tipo")
      .replace(/no instance for \(Num ([A-Z]\w*)\)/g, "tipos incompatíveis: um número não é do tipo $1")
      .replace(/no instance for (\(Num \(.*->.*\)\))/g, "não há instância para $1\n    (falta algum argumento ou algum parêntese?)")
      .replace(/no instance for /g, "não há instância para ")
      .replace(/erro: syntax/g, "erro de sintaxe")
      .replace(/Erro: syntax/g, "Erro de sintaxe")
      .replace(/Module not found: /g, "módulo não encontrado: ")
      .replace(/\*\*\* Exception: error?: "\.\/Data\/[^"]*",\d+:\d+: /g, "*** Exceção: ")
      .replace(/\*\*\* Exception: (error?: )?/g, "*** Exceção: ")
      .replace(/toEnum: out of range/g, "não há valor antes do primeiro nem depois do último da enumeração")
      .replace(/divide by zero/g, "divisão por zero")
      .replace(/ambiguous operator expression/g, "expressão ambígua: faltam parênteses entre os operadores")
      .replace(/Non-exhaustive patterns "",\d+:\d+/g, "nenhum padrão casa com o valor (padrões não exaustivos)")
      .replace(/Non-exhaustive patterns/g, "nenhuma equação se aplica (padrões não exaustivos) em");
  }

  // ---------- Blocos ----------

  const blocks = [];

  class Bloco {
    constructor(div, index) {
      this.div = div;
      this.programa = div.dataset.programa || "";
      this.pre = div.querySelector("pre");
      const code = div.querySelector("pre code") || this.pre;
      this.original = code.textContent.replace(/\n$/, "");
      this.source = this.original;
      this.originalCode = code.cloneNode(true);   // com destaque de sintaxe
      this.editing = false;
      this.index = index;
      this.build();
    }

    build() {
      this.textarea = el("textarea", { class: "hs-editor", spellcheck: "false", autocapitalize: "off", "aria-label": "Código Haskell" });
      this.textarea.hidden = true;
      this.textarea.addEventListener("input", () => {
        this.source = this.textarea.value;
        this.autosize();
        this.refreshReset();
      });
      this.textarea.addEventListener("keydown", e => {
        if (e.key === "Tab" && !e.shiftKey) {
          e.preventDefault();
          const { selectionStart: a, selectionEnd: b, value } = this.textarea;
          this.textarea.value = value.slice(0, a) + "  " + value.slice(b);
          this.textarea.selectionStart = this.textarea.selectionEnd = a + 2;
          this.source = this.textarea.value;
          this.refreshReset();
        } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          this.run();
        }
      });
      this.pre.after(this.textarea);

      this.btnEdit = el("button", { type: "button", class: "hs-btn", onclick: () => this.toggleEdit() }, "✎ Editar");
      this.btnReset = el("button", { type: "button", class: "hs-btn", onclick: () => this.reset(), title: "Voltar ao código original" }, "↺ Restaurar");
      this.btnReset.hidden = true;
      const label = this.programa
        ? el("span", { class: "hs-tag", title: "Blocos com este nome são executados juntos" }, "programa: " + this.programa)
        : el("span", { class: "hs-tag" }, "Haskell");
      this.div.prepend(el("div", { class: "hs-toolbar" }, label, el("span", { class: "hs-spacer" }), this.btnEdit, this.btnReset));

      this.input = el("input", {
        class: "hs-query", type: "text", spellcheck: "false", autocapitalize: "off", autocomplete: "off",
        placeholder: "digite uma expressão, ex.: 2 + 3", "aria-label": "Expressão Haskell"
      });
      this.input.value = cleanExpression(this.div.dataset.expressao || "");
      this.input.addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); this.run(); }
      });
      this.btnRun = el("button", { type: "button", class: "hs-btn hs-primary", onclick: () => this.running ? this.stop() : this.run() }, "▶ Executar");
      this.btnGhc = el("button", {
        type: "button", class: "hs-btn", onclick: () => this.runGhc(),
        title: "Envia este programa ao play.haskell.org e o executa no GHC (precisa de internet)"
      }, "Rodar no GHC ↗");
      this.output = el("pre", { class: "hs-output", "aria-live": "polite" });
      this.output.hidden = true;
      this.div.append(
        el("div", { class: "hs-queryrow" }, el("span", { class: "hs-prompt" }, "ghci>"), this.input, this.btnRun, this.btnGhc),
        this.output
      );
    }

    // ----- Edição -----

    autosize() {
      this.textarea.style.height = "auto";
      this.textarea.style.height = this.textarea.scrollHeight + 4 + "px";
    }

    toggleEdit() {
      this.editing = !this.editing;
      if (this.editing) {
        this.textarea.value = this.source;
        this.textarea.style.minHeight = this.pre.offsetHeight + "px";
      }
      this.pre.hidden = this.editing;
      this.textarea.hidden = !this.editing;
      this.btnEdit.textContent = this.editing ? "✓ Concluir" : "✎ Editar";
      if (this.editing) { this.autosize(); this.textarea.focus(); }
      this.refreshReset();
    }

    reset() {
      this.source = this.original;
      this.textarea.value = this.original;
      if (this.editing) this.toggleEdit();
      this.refreshReset();
    }

    refreshReset() {
      this.btnReset.hidden = this.source === this.original;
      this.div.classList.toggle("hs-modificado", this.source !== this.original);
      if (this.editing) return;
      const code = this.pre.querySelector("code") || this.pre;
      if (this.source === this.original) code.replaceWith(this.originalCode.cloneNode(true));
      else code.textContent = this.source;
    }

    // ----- Programa -----

    /** Blocos que formam o programa: os anteriores de mesmo nome e este. */
    parts() {
      if (!this.programa) return [this];
      return blocks.filter(b => b.programa === this.programa && b.index <= this.index);
    }

    /**
     * Junta os blocos em um módulo. Devolve as linhas, os imports e a origem de
     * cada linha (bloco e linha dentro dele), usada nas mensagens de erro.
     */
    assemble(moduleName) {
      const imports = [], body = [];
      for (const part of this.parts()) {
        part.source.replace(/\t/g, "        ").split("\n").forEach((text, i) => {
          const line = { text, part, number: i + 1 };
          if (/^import\s/.test(text)) imports.push(line);
          else if (/^module\s.*\bwhere\s*$/.test(text)) return;   // o módulo é definido aqui
          else body.push(line);
        });
        body.push({ text: "" });
      }
      const lines = [{ text: "module " + moduleName + " where" }, ...imports, ...body];
      return { lines, imports: [...new Set(imports.map(l => l.text.trim()))], text: lines.map(l => l.text).join("\n") + "\n" };
    }

    where(program, line, col) {
      let origin = program.lines[line - 1];
      // Um erro no fim do arquivo é atribuído à última linha escrita pelo leitor.
      for (let i = Math.min(line, program.lines.length) - 1; i >= 0 && (!origin || !origin.part); i--) origin = program.lines[i];
      if (!origin || !origin.part) return "linha " + line + ", coluna " + col;
      const place = origin.part === this ? "deste bloco"
        : "do " + (program.parts.indexOf(origin.part) + 1) + "º bloco do programa \"" + this.programa + "\"";
      return "linha " + origin.number + ", coluna " + col + " " + place;
    }

    explain(program, text) {
      return translate(text)
        .replace(/\.\/Programa\.hs:(\d+):(\d+)/g, (_, l, c) => this.where(program, +l, +c))
        .replace(/"\.\/Programa\.hs",(\d+):(\d+)/g, (_, l, c) => this.where(program, +l, +c));
    }

    // ----- Saída -----

    clear() {
      this.output.hidden = false;
      this.output.replaceChildren();
    }

    write(text, kind) {
      const last = this.output.lastChild;
      if (last && last.dataset && last.dataset.kind === kind) last.textContent += text;
      else this.output.append(el("span", { class: "hs-" + kind, "data-kind": kind }, text));
      this.output.scrollTop = this.output.scrollHeight;
    }

    newline() {
      const text = this.output.textContent;
      if (text && !text.endsWith("\n")) this.write("\n", "out");
    }

    // ----- Execução no navegador -----

    setRunning(on) {
      this.running = on;
      this.btnRun.textContent = on ? "■ Parar" : "▶ Executar";
      this.btnGhc.disabled = on;
    }

    stop() {
      if (current && current.block === this) current.stop("Execução interrompida.\n");
    }

    async run() {
      if (current) current.stop("Execução interrompida: outro bloco foi executado.\n");
      const expression = cleanExpression(this.input.value);
      const program = this.assemble(MODULE);
      program.parts = this.parts();
      const hasProgram = program.lines.some(l => l.text.replace(/--.*$/, "").trim() && l.part);

      this.clear();
      if (!loadedOnce) this.write("Carregando o Haskell (só na primeira vez)...\n", "info");
      this.setRunning(true);

      const engine = takeEngine();
      let timer = null, finished = false;
      const finish = message => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        engine.worker.terminate();
        if (current && current.stop === finish) current = null;
        if (message) { this.newline(); this.write(message, "err"); }
        this.setRunning(false);
        if (loadedOnce && !spare) spare = startEngine();   // deixa pronto para a próxima vez
      };
      current = { block: this, stop: finish };

      try {
        await engine.ready;
      } catch (err) {
        const tip = location.protocol === "file:"
          ? "Abra o livro pelo endereço do site ou com \"quarto preview\": os exemplos não rodam em arquivos abertos direto do disco.\n"
          : "Verifique a conexão com a internet e recarregue a página.\n";
        if (!finished) this.clear();
        finish("Não foi possível carregar o Haskell.\n" + tip);
        return;
      }
      if (finished) return;
      this.clear();

      const setup = hasProgram ? ["import " + MODULE, ...program.imports] : [];
      // "nome :: Tipo" sem parênteses seria lido como declaração, não como expressão.
      const line = /^[a-z_][\w']*\s*::/.test(expression) ? "(" + expression + ")" : expression;
      const commands = expression ? [...setup, line] : setup;
      if (!commands.length) { finish(); this.write("Digite uma expressão após ghci>\n", "info"); return; }

      let load = "", result = "", printed = 0;
      engine.worker.onerror = e => { e.preventDefault(); finish("O interpretador parou: " + e.message + "\n"); };
      engine.worker.onmessage = e => {
        if (finished) return;
        const m = e.data;
        if (m.type === "fatal") { finish("O interpretador parou inesperadamente.\n"); return; }
        if (m.type === "out") {
          if (/ERR: stack overflow/.test(m.text)) {
            finish("Pilha esgotada: a recursão foi fundo demais para o interpretador do navegador.\n" +
              "Tente com dados menores ou use \"Rodar no GHC\".\n");
          } else if (/ERR: heap exhausted/.test(m.text)) {
            finish("Memória esgotada: o cálculo cresceu demais (recursão que não termina?).\n");
          } else if (m.index === 0 && hasProgram) {
            load += m.text;
          } else if (m.index >= setup.length) {
            result += m.text;
            // Erros são reescritos no fim; a saída normal aparece aos poucos.
            const room = MAX_OUTPUT - printed;
            this.write(m.text.slice(0, room), "out");
            printed += m.text.length;
            if (printed > MAX_OUTPUT) finish("Execução interrompida: a saída passou de " +
              MAX_OUTPUT.toLocaleString("pt-BR") + " caracteres (lista infinita?).\n");
          }
          return;
        }
        if (m.type !== "done") return;
        if (m.index === 0 && hasProgram) {
          if (!/^loaded /m.test(load)) { this.clear(); finish(this.explain(program, load)); return; }
          if (!expression) { this.write("Programa carregado. Digite uma expressão após ghci>\n", "info"); finish(); return; }
        }
        if (m.index === setup.length - 1 && expression) this.write("ghci> " + expression + "\n", "echo");
        if (m.index === commands.length - 1) {
          const at = result.search(/^(no location: error|\*\*\* Exception|.*?: error: )/m);
          if (at >= 0) {
            this.clear();
            this.write("ghci> " + expression + "\n", "echo");
            if (at) this.write(result.slice(0, at), "out");
            this.write(this.explain(program, result.slice(at)), "err");
          }
          finish();
        }
      };
      if (!setup.length) this.write("ghci> " + expression + "\n", "echo");
      timer = setTimeout(() => finish("Execução interrompida após " + TIME_LIMIT + " segundos (laço infinito?).\n"), TIME_LIMIT * 1000);
      engine.worker.postMessage({ files: { [MODULE + ".hs"]: program.text }, commands });
    }

    // ----- Execução no GHC (play.haskell.org) -----

    async runGhc() {
      const expression = cleanExpression(this.input.value);
      const program = this.assemble("Main");
      program.parts = this.parts();
      const definesMain = program.lines.some(l => /^main\b/.test(l.text));
      this.clear();
      if (!expression && !definesMain) { this.write("Digite uma expressão após ghci>\n", "info"); return; }
      if (/^:/.test(expression)) {
        this.write("Comandos como " + expression.split(" ")[0] + " só funcionam no botão Executar.\n", "info");
        return;
      }
      let code = program.text;
      if (expression && expression !== "main") {
        if (definesMain) { this.write("Este programa já tem um main: digite main no campo para rodá-lo no GHC.\n", "info"); return; }
        const action = /^(putStr|putStrLn|print|mapM_|sequence_|forM_|interact|do)\b/.test(expression);
        code += "main :: IO ()\nmain = " + (action ? expression : "print (" + expression + ")") + "\n";
      }

      this.write("Enviando ao play.haskell.org...\n", "info");
      this.btnRun.disabled = this.btnGhc.disabled = true;
      const base = metaContent("haskell-playground", DEFAULT_PLAYGROUND);
      try {
        const response = await fetch(base + "/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "omit",
          body: JSON.stringify({ code, version: metaContent("haskell-ghc", DEFAULT_GHC), opt: "O0", output: "run" })
        });
        this.clear();
        if (response.status === 429) throw new Error("muitos pedidos seguidos; espere um pouco");
        if (!response.ok) throw new Error("o servidor respondeu " + response.status);
        const r = await response.json();
        if (r.err) throw new Error(r.err);
        this.write("GHC> " + (expression || "main") + "\n", "echo");
        if (r.sout) this.write(r.sout.length > MAX_OUTPUT ? r.sout.slice(0, MAX_OUTPUT) + "\n[...]\n" : r.sout, "out");
        this.newline();
        const problems = (r.ec !== 0 && r.ghcout ? r.ghcout : "") + (r.serr || "");
        if (problems.trim()) {
          this.write(problems.trim()
            .replace(/Main\.hs:\((\d+),(\d+)\)-\(\d+,\d+\)/g, (_, l, c) => this.where(program, +l, +c))
            .replace(/Main\.hs:(\d+):(\d+)(-\d+)?/g, (all, l, c) =>
            program.lines[l - 1] && program.lines[l - 1].part ? this.where(program, +l, +c) : all) + "\n", "err");
        } else if (r.ec !== 0) {
          this.write("O programa terminou com o código " + r.ec + ".\n", "err");
        }
      } catch (err) {
        this.clear();
        this.write("Não foi possível usar o GHC remoto: " + err.message + ".\n", "err");
      } finally {
        this.btnRun.disabled = this.btnGhc.disabled = false;
      }
    }
  }

  function init() {
    document.querySelectorAll(".hs-bloco").forEach((div, i) => blocks.push(new Bloco(div, i)));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
