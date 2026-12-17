import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";

const { getDailyFormationShareLink, readDailyAssessmentGuide } = loadTypeScript("lib/dailyFormationGuide.ts", {}, { URLSearchParams });
const token = "abcdef0123456789abcdef0123456789";

test("le seul lien proposé est le lien de candidature public déjà actif de la formation", () => {
  const active = { status: "draft", public_registration_enabled: true, public_registration_token: token };
  assert.equal(getDailyFormationShareLink(active), `https://www.selen-editions.fr/i/${token}`);
  assert.equal(getDailyFormationShareLink({ ...active, status: "archived" }), null);
  assert.equal(getDailyFormationShareLink({ ...active, public_registration_enabled: false }), null);
  assert.equal(getDailyFormationShareLink({ ...active, public_registration_token: "https://ailleurs.test/" }), null);
  assert.equal(getDailyFormationShareLink(), null);
});

test("l’orientation de l’évaluation est limitée aux deux modes existants", () => {
  const quiz = readDailyAssessmentGuide("?formation=formation-test&mode=selen_quiz");
  assert.equal(quiz.formationId, "formation-test");
  assert.equal(quiz.mode, "selen_quiz");
  assert.equal(readDailyAssessmentGuide("?mode=external").mode, "external");
  assert.equal(readDailyAssessmentGuide("?mode=auto").mode, null);
});

test("la confirmation explique le rôle du lien sans valider l’inscription à la place de l’organisme", () => {
  const intro = readFileSync("components/daily/DailySessionCreationIntro.tsx", "utf8");
  const session = readFileSync("components/daily/DailyFirstSessionCreator.tsx", "utf8");
  const creation = readFileSync("app/client/daily/formations/new/page.tsx", "utf8");
  const editor = readFileSync("app/client/daily/formations/evaluation/page.tsx", "utf8");
  assert.match(intro, /site de votre organisme.*transmettez-le/);
  assert.match(intro, /session ouverte.*sans date.*positionnement.*justificatifs de prérequis.*ne valide pas l’inscription/);
  assert.match(session, /formations\.find\(\(item\) => item\.id === formationId\)/);
  assert.match(creation, /corrigé.*séparé du questionnaire/);
  assert.match(creation, /corrigé du positionnement et celui de l’évaluation finale/);
  assert.match(intro, /corrigé du positionnement et celui de l’évaluation finale séparément/);
  assert.match(intro, /réservés aux personnes autorisées.*sans être envoyés/);

  assert.match(intro, /Saisir mon évaluation théorique/);
  assert.match(intro, /J’importerai mes documents en fin de session/);
  assert.match(editor, /guide\?\.formationId === selected\.id && guide\.mode/);
  assert.match(editor, /onClick=\{\(\) => void save\(\)\}/);
});
