# Programação Funcional com Haskell

Livro em [Quarto](https://quarto.org), de Eliseu César Miguel e Luiz Eduardo da Silva, feito a partir dos slides em `../Material`. Segue a organização do livro de Prolog (`livro-pl`).

As decisões em aberto e as correções dos slides estão em `pendencias-prof-eliseu.txt`.

## Gerar o livro

```bash
quarto preview              # site com recarga automática
quarto render               # HTML e PDF em _book/
```

Os blocos executáveis precisam de um servidor (`quarto preview` ou o site publicado). Não funcionam com o HTML aberto direto do disco.

## Situação dos capítulos

| Capítulo | Slides | Situação |
|---|---|---|
| 1. Introdução | Aula 1 | **escrito** |
| 2. Avaliação de expressões | Aula 1 | **escrito** |
| 3. Inteiros e recursão | Aula 2 | **escrito** |
| 4. Booleanos e caracteres | Aula 4 | **escrito** |
| 5. Listas e tuplas | Aula 3 | **escrito como modelo** |
| 6. Funções de alta ordem | Aula 5 | **escrito** |
| 7. Funções anônimas | Aula 6 | **escrito** |
| 8. Classes de tipos | Aula 7 | **escrito** |
| 9. Tipos algébricos | Aulas 7 e 8 (parte) | **escrito** |
| 10. Árvores | Aula 8 | **escrito** |
| Apêndices A e B | novos | **escritos** |

## Blocos executáveis

````markdown
```{.haskell .executavel programa="listas" expressao="dobra [5, 3]"}
dobra :: [Int] -> [Int]
dobra []     = []
dobra (x:xs) = 2*x : dobra xs
```
````

- `.executavel` torna o bloco interativo; sem essa classe, é só código.
- `programa="nome"` (opcional): blocos com o mesmo nome se acumulam ao longo da página. Um nome só pode ser definido uma vez por programa.
- `expressao="..."` (opcional): expressão já preenchida. Aspas dentro dela são escritas `\"`.
- As linhas `import` podem ficar em qualquer bloco. Não é preciso escrever `module`.
- No PDF, o bloco aparece como código comum, seguido da expressão sugerida.

Arquivos: `haskell.lua` (filtro), `haskell/livro-haskell.js` e `.css` (interface), `haskell/mhs/` (motor MicroHs; origem, versão e licença em `LEIA-ME.txt`).

Limitações do motor: `Int` de 32 bits, sem `Data.Map`, pilha pequena para recursão muito funda, 10 segundos por execução e sem leitura do teclado. O botão "Rodar no GHC" usa o play.haskell.org; servidor e versão são definidos no `_quarto.yml`.
