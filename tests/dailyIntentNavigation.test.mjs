import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";

const nav = loadTypeScript("lib/dailyClientNavigation.ts", {});
const read = (file) => readFileSync(file, "utf8");

test("chaque raccourci pointe sur une vraie page Daily et les deux actions de session sont séparées", () => {
  for (const action of nav.dailyMainActions) {
    const route = new URL(action.href, "https://selen.test");
    assert.ok(existsSync(`app${route.pathname}/page.tsx`), action.title);
  }
  assert.equal(nav.dailyMainActions.find(action => action.title === "Créer une session").href, "/client/daily/sessions/new");
  assert.equal(nav.dailyMainActions.find(action => action.title === "Consulter mes sessions").href, "/client/daily/sessions?vue=liste");
  const sessions = read("components/daily/DailySessionsManager.tsx");
  assert.match(sessions, /\(!listOnly \|\| formOpen\)/);
  assert.match(sessions, /!\(listOnly && formOpen\)/);
  const creator = read("components/daily/DailyFirstSessionCreator.tsx");
  assert.match(creator, /formationId \? <DailySessionCreationIntro/);
  assert.match(creator, /Créer une session/);
});

test("l’arrivée sur un raccourci d’inscription n’affiche pas l’autre formulaire ni le répertoire", () => {
  for (const [view, expected] of [
    ["individuelle",[true,false,false]],
    ["entreprise",[false,true,false]],
    ["repertoire",[false,false,true]],
    [null,[true,true,true]],
    ["autre",[true,true,true]],
  ]) {
    const { individual, company, directory } = nav.dailyLearnerView(view);
    assert.deepEqual([individual,company,directory], expected);
  }
  const page = read("app/client/daily/apprenants/page.tsx");
  assert.match(page, /view\.company \? <form onSubmit=\{bulkEnrol\}/);
  assert.match(page, /view\.individual \? <form onSubmit=\{enrol\}/);
  assert.match(page, /view\.directory \? <section style=\{card\}><h2>Répertoire/);
});

test("la connexion ordinaire mène au choix, sans intercepter les liens de session ni les agents", () => {
  const page = read("app/client/login/page.tsx");
  assert.ok(page.indexOf('router.push("/agent/audits-blancs")') < page.indexOf("router.push(dailyChoicePath)"));
  assert.ok(page.indexOf("router.push(nextPath)") < page.indexOf("router.push(dailyChoicePath)"));
  assert.equal(nav.dailyChoicePath, "/client/daily/choisir");
  const chooser = read("app/client/daily/choisir/page.tsx");
  assert.match(chooser, /if \(organisation\.ok\) choices\.push\(\{ title: "Je gère mon organisme"/);
  assert.match(chooser, /if \(trainerData\?\.profile \|\| trainerData\?\.assistance\)/);
  assert.match(chooser, /"J’anime une formation"/);
});

test("le vrai écran de choix n’affiche que les accès confirmés et ne choisit pas à la place du titulaire", async () => {
  for (const [organisationOk, trainerOk, expected] of [
    [true, true, ["Je gère mon organisme", "J’anime une formation"]],
    [true, false, ["Je gère mon organisme"]],
    [false, true, ["J’anime une formation"]],
  ]) {
    const state = [], effects = [], redirects = [];
    let index = 0;
    const jsx = (type, props) => ({ type, props });
    const IntentLinks = () => null;
    const page = loadTypeScript("app/client/daily/choisir/page.tsx", {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      react: {
        useState(initial) { const i = index++; if (!(i in state)) state[i] = initial; return [state[i], value => state[i] = value]; },
        useEffect(effect) { effects.push(effect); },
      },
      "next/link": { default: () => null },
      "next/navigation": { useRouter: () => ({ replace: path => redirects.push(path) }) },
      "@/components/daily/DailyIntentLinks": { default: IntentLinks },
      "@/components/ui/LoadingMascot": { default: () => null },
      "@/components/AgentAssistanceBanner": {
        getStoredAssistanceToken: () => "",
        assistanceFetch: async (url) => new Response(
          JSON.stringify(url.endsWith("trainer-profile") && trainerOk ? { profile: { id: "fiction" } } : {}),
          { status: (url.endsWith("workspace") ? organisationOk : trainerOk) ? 200 : 403 },
        ),
      },
    }).default;
    page();
    effects[0]();
    await new Promise(resolve => setImmediate(resolve));
    index = 0;
    function flatten(node) {
      if (!node || typeof node !== "object") return [];
      if (Array.isArray(node)) return node.flatMap(flatten);
      return [node, ...flatten(node.props?.children)];
    }
    const actions = flatten(page()).find(node => node.type === IntentLinks).props.actions;
    assert.deepEqual(Array.from(actions, item => item.title), expected);
    assert.deepEqual(redirects, []);
  }
});
