import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
function loadTs(path) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(require, mod, mod.exports);
  return mod.exports;
}

const Prose = loadTs("../app/articles/GazetteProse.tsx").default;
const { articles } = loadTs("../lib/articles.ts");
const render = (text) => renderToStaticMarkup(React.createElement(Prose, { text }));

test("Gazette paragraphs, checklists and emphasis are rendered as structured markup", () => {
  const text = "**L’astuce.**\n\n- Premier\n- Deuxième\n\n3. Troisième\n4. Quatrième\n\n☐ Vérifier\n☐ Publier";
  const html = render(text);
  assert.match(html, /<p[^>]*><strong>L’astuce\.<\/strong><\/p>/u);
  assert.match(html, /<ul[^>]*><li>Premier<\/li><li>Deuxième<\/li><\/ul>/u);
  assert.match(html, /<ol[^>]*start="3"><li>Troisième<\/li><li>Quatrième<\/li><\/ol>/u);
  assert.match(html, /<ul[^>]*><li>☐ Vérifier<\/li><li>☐ Publier<\/li><\/ul>/u);
});

test("Editorial content is escaped and regular HTTPS sources are linked", () => {
  const html = render('### Source\n\nhttps://exemple.fr/reference. <script>alert(1)</script>');
  assert.match(html, /<h3[^>]*>Source<\/h3>/u);
  assert.match(html, /href="https:\/\/exemple\.fr\/reference"/u);
  assert.match(html, /&lt;script&gt;/u);
  assert.doesNotMatch(html, /<script>/u);
});

test("Existing confirmed validations become discreet metadata, not article conclusions", () => {
  const december = articles.filter((article) =>
    ["cadeaux-impossibles-formateur-independant", "cloture-annuelle-organisme-formation-2026"].includes(article.slug));
  assert.equal(december.length, 2);
  for (const article of december) {
    assert.match(article.editorialNote, /assistance IA ; validation humaine le (?:16|18) décembre 2026/u);
    assert.doesNotMatch(article.introduction, /^\*?Par Plum/iu);
    assert.doesNotMatch(article.conclusion, /validée par Lil|Transparence éditoriale/iu);
    assert.equal(article.conclusion, "");
    assert.match(render(article.introduction), /<\/p><p/u);
  }
  assert.ok(articles.some((article) => !article.editorialNote && article.conclusion));
  assert.ok(articles.some((article) => article.editorialNote && article.conclusion.includes("Les conseils pratiques")));
  const publicCopy = articles.flatMap(({ title, introduction, sections, conclusion, editorialNote }) =>
    [title, introduction, ...sections.flatMap((section) => [section.title, section.body]), conclusion, editorialNote]);
  assert.doesNotMatch(publicCopy.join(" "), /\bPlum['’‘]|validée par Lil/iu);
  const notes = articles.filter((article) => article.editorialNote).map(({ editorialNote }) => editorialNote);
  assert.ok(notes.length >= 11);
  for (const date of ["22", "29"]) {
    assert.ok(notes.some((note) => note.includes(`validation humaine le ${date} décembre 2026`)));
  }
  const template = readFileSync(new URL("../app/articles/ArticlePage.tsx", import.meta.url), "utf8");
  assert.match(template, /article\.editorialNote\s*\?\s*\(\s*<footer className="[^"]*text-xs[^"]*">\s*\{article\.editorialNote\}/u);
});

test("The shared site footer links to the requested Facebook page", () => {
  const footer = readFileSync(new URL("../components/Footer.tsx", import.meta.url), "utf8");
  assert.match(footer, /href="https:\/\/www\.facebook\.com\/profile\.php\?id=61597753920165"/u);
  assert.match(footer, /Selen Éditions sur Facebook/u);
});

test("The Christmas catalogue shows its table and quote as editorial blocks", () => {
  const article = articles.find(({ slug }) => slug === "cadeaux-impossibles-formateur-independant");
  const results = article.sections.map(({ body }) => render(body)).join("");
  assert.match(results, /<table[^>]*table-fixed[^>]*>/u);
  assert.match(results, /<th[^>]*scope="col"[^>]*>Niveau<\/th>/u);
  assert.match(results, /<td[^>]*>Indispensable<\/td>/u);
  assert.match(results, /<blockquote[^>]*><p[^>]*>Cette adaptation/u);
  assert.doesNotMatch(results, /\|---\|---\||&gt; Cette adaptation/u);
});

test("Wide tables get a keyboard-accessible scrolling region without widening the article", () => {
  const html = render("Avant\n| A | B | C |\n| --- | :---: | --- |\n| un | deux | trois |\nAprès");
  assert.match(html, /Avant<\/p><div role="region"[^>]*tabindex="0"[^>]*overflow-x-auto/u);
  assert.match(html, /<\/table><\/div><p[^>]*>Après<\/p>/u);
});
