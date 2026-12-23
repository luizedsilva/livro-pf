-- =========================================================
-- Filtro: haskell.lua
-- Blocos de código Haskell executáveis no navegador (MicroHs em WebAssembly).
--
-- Uso no .qmd:
--
--   ```{.haskell .executavel programa="listas" expressao="dobra [5, 3]"}
--   dobra :: [Int] -> [Int]
--   dobra []     = []
--   dobra (x:xs) = 2*x : dobra xs
--   ```
--
-- Atributos (todos opcionais):
--   programa   nome do programa; blocos com o mesmo nome se acumulam na ordem
--              do capítulo (o bloco executa o seu código e o dos anteriores)
--   expressao  expressão sugerida, mostrada já preenchida; aspas dentro dela
--              são escritas com \"
--
-- HTML: o bloco ganha editor, campo de expressão e área de resultados.
-- Demais formatos: código comum, seguido da expressão sugerida.
-- =========================================================

local options = {}
local dependency_added = false

local function read_meta(meta)
  for _, name in ipairs({ "haskell-ghc", "haskell-playground" }) do
    if meta[name] then options[name] = pandoc.utils.stringify(meta[name]) end
  end
end

local function add_dependency()
  if dependency_added then return end
  dependency_added = true
  quarto.doc.add_html_dependency({
    name = "livro-haskell",
    version = "1.0.0",
    scripts = { "haskell/livro-haskell.js" },
    stylesheets = { "haskell/livro-haskell.css" },
    meta = options
  })
end

local function code_block(el)
  if not (el.classes:includes("haskell") and el.classes:includes("executavel")) then
    return nil
  end
  local programa = el.attributes["programa"] or ""
  local expressao = el.attributes["expressao"] or ""
  local classes = el.classes:filter(function(c) return c ~= "executavel" end)
  local clean = pandoc.CodeBlock(el.text, pandoc.Attr("", classes, {}))

  if quarto.doc.is_format("html:js") then
    add_dependency()
    local attrs = {}
    if programa ~= "" then attrs["programa"] = programa end
    if expressao ~= "" then attrs["expressao"] = expressao end
    return pandoc.Div({ clean }, pandoc.Attr(el.identifier or "", { "hs-bloco" }, attrs))
  end

  local blocks = { clean }
  if expressao ~= "" then
    table.insert(blocks, pandoc.Para({
      pandoc.Emph({ pandoc.Str("Expressão:") }), pandoc.Space(), pandoc.Code("ghci> " .. expressao)
    }))
  end
  return blocks
end

return {
  { Meta = read_meta },
  { CodeBlock = code_block }
}
