import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadTypeScript } from "./helpers/loadTypeScript.mjs";

const { nextAssignedTrainerSessions, parisCivilDate, trainerSessionTitle, formatTrainerSessionDate } = loadTypeScript("lib/dailyTrainerDashboard.ts", {});
const home = readFileSync("app/client/daily/formateur/page.tsx", "utf8");
const profile = readFileSync("app/client/daily/formateur/profil/page.tsx", "utf8");
const layout = readFileSync("app/client/daily/layout.tsx", "utf8");

test("le tableau de bord présente prochaines sessions et présences, avec le profil dans les actions rapides", () => {
  assert.match(home, /Tableau de bord formateur/);
  assert.match(home, /Mes prochaines sessions/);
  assert.match(home, /Actions rapides[\s\S]*href="\/client\/daily\/formateur\/profil" title="Mon profil"/);
  assert.doesNotMatch(home, /<form|method: "PATCH"/);
  assert.match(profile, /<form onSubmit=\{save\}/);
  assert.match(profile, /method: "PATCH"/);
  assert.match(profile, /if \(body\.assistance\) throw/);
  assert.match(layout, /dashboardPath = isTrainer \? "\/client\/daily\/formateur" : "\/client\/daily"/);
});

test("l’accueil ne lit que les sessions affectées via la liste existante, hors assistance", () => {
  assert.match(home, /if \(body\.assistance\) \{[\s\S]*?return;[\s\S]*?fetch\("\/api\/client\/daily\/trainer-followup", options\)/);
  assert.doesNotMatch(home, /trainer-followup\?|trainer-session-workspace/);
  assert.match(home, /trainer-attendance-progress\?session_id=/);
  assert.match(home, /encodeURIComponent\(session\.id\)/);
  assert.match(home, /sessionsError \? <p role="alert"/);
});

test("sessions par dates de Paris, en cours incluses et dates absentes distinguées", () => {
  assert.equal(parisCivilDate(new Date("2026-07-14T22:30:00Z")), "2026-07-15");
  const create = (id, start_date, end_date, status = "ready") => ({ id, start_date, end_date, status });
  const result = nextAssignedTrainerSessions([
    create("future", "2026-07-18", null), create("today", "2026-07-15", null),
    create("active", "2026-07-14", "2026-07-15"), create("old", "2026-07-14", "2026-07-14"),
    create("undated", null, null), create("invalid", "2026-07-32", null),
    create("cancelled", "2026-07-16", null, "cancelled"), create("closed", "2026-07-18", null, "closed"),
  ], "2026-07-15");
  assert.deepEqual(Array.from(result, x => x.id), ["active", "today", "future"]);
  assert.equal(trainerSessionTitle({ daily_formations: [{ title: "Formation test" }] }), "Formation test");
  assert.equal(formatTrainerSessionDate("2026-07-15", "2026-07-16"), "Du 15 juillet 2026 au 16 juillet 2026");
});

test("le vrai composant charge les sessions personnelles sans détails apprenants, jamais en assistance", async () => {
  const mockHelpers = loadTypeScript("lib/dailyTrainerDashboard.ts", {});
  const jsx = (type, props) => ({ type, props });
  for (const assisted of [false, true]) {
    const requests = [], effects = [], state = [];
    let index = 0;
    const run = loadTypeScript("app/client/daily/formateur/page.tsx", {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      react: {
        useEffect(effect) { effects.push(effect); },
        useState(initial) { const i = index++; if (!(i in state)) state[i] = initial; return [state[i], value => state[i] = value]; },
      },
      "next/link": { default: () => null },
      "@/components/daily/DailySessionQualityReport": { DailySessionQualityReport: () => null },
      "@/components/ui/LoadingMascot": { default: () => null },
      "@/components/AgentAssistanceBanner": {
        withAssistanceToken: path => path,
        assistanceFetch: async url => {
          requests.push(url);
          return new Response(JSON.stringify(assisted ? { assistance: true, trainers: [] } : { profile: { display_name: "Test" } }));
        },
      },
      "@/lib/dailyTrainerDashboard": mockHelpers,
    }, {
      AbortController,
      fetch: async url => {
        requests.push(url);
        return new Response(JSON.stringify({ sessions: [{ id: "session-demo", start_date: "2080-08-20", daily_formations: { title: "Exemple" } }] }));
      },
    }).default;
    run();
    effects[0]();
    await new Promise(resolve => setImmediate(resolve));
    index = 0;
    const rendered = JSON.stringify(run());
    assert.match(rendered, assisted ? /aucun formateur|Espace formateur de cet organisme/i : /Tableau de bord formateur/);
    if (!assisted) {
      assert.match(rendered, /Exemple/);
      assert.match(rendered, /suivi-sessions\?session=session-demo/);
    } else assert.doesNotMatch(rendered, /Mon profil|Signer ma présence/);
    assert.deepEqual(requests, assisted ? ["/api/client/daily/trainer-profile"] : ["/api/client/daily/trainer-profile", "/api/client/daily/trainer-followup"]);
  }
});
