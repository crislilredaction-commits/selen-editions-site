import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const page = await readFile(new URL("../app/client/daily/a-faire/page.tsx", import.meta.url), "utf8");
const route = await readFile(new URL("../app/api/client/daily/action-center/route.ts", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../components/daily/DailyDashboardOverviewV2.tsx", import.meta.url), "utf8");
const workspaceRoute = await readFile(new URL("../app/api/client/daily/workspace/route.ts", import.meta.url), "utf8");
const assignmentRls = await readFile(new URL("../supabase/migrations/20260830065500_harden_daily_organisation_assignment_rls.sql", import.meta.url), "utf8");
const checklistAssignmentRls = await readFile(new URL("../supabase/migrations/20260830064500_enforce_daily_checklist_assignment_rls.sql", import.meta.url), "utf8");

test("le centre À faire conserve les actions Qualité exposées par l'API", () => {
  assert.match(route, /kind:\"quality\"/);
  assert.match(route, /quality:actions\.filter\(x=>x\.kind===\"quality\"\)\.length/);
  assert.match(page, /\| \"quality\"/);
  assert.match(page, /quality\?: number/);
  assert.match(page, /quality: \"Suivi Qualité\"/);
  assert.match(page, /data\.counts\.quality \?\? 0/);
  assert.match(page, /setFilter\(\"quality\"\)/);
});

test("les actions Qualité ouvertes ou planifiées alimentent réellement À faire", () => {
  assert.match(route, /from\(\"daily_quality_actions\"\)/);
  assert.match(route, /\.in\(\"status\",\[\"open\",\"planned\"\]\)/);
  assert.match(route, /quality:action:\$\{item\.id\}/);
  assert.match(route, /\[\"incident\",\"complaint\"\]\.includes/);
  assert.match(route, /item\.status===\"open\"\?\"medium\":\"normal\"/);
  assert.match(route, /href:\"\/client\/daily\/qualite\"/);
});

test("les actions Qualité terminées ne sont pas demandées par le centre À faire", () => {
  assert.doesNotMatch(route, /\.in\(\"status\",\[[^\]]*\"implemented\"/);
  assert.doesNotMatch(route, /\.in\(\"status\",\[[^\]]*\"closed\"/);
});

test("les tâches actives excluent les parents métier terminaux et ne sont jamais mises en cache", () => {
  assert.match(route, /\.not\("status","in","\(archived,cancelled,canceled,deleted,removed,obsolete,abandoned,completed,done,closed\)"\)/);
  assert.match(route, /\.range\(from,from\+pageSize-1\)/);
  assert.match(route, /\.order\("start_date",\{ascending:true\}\)\.order\("id",\{ascending:true\}\)/);
  assert.match(route, /if\(page\.length<pageSize\)return\{data:rows,error:null\}/);
  assert.match(route, /isDailyTaskParentActive\(session\.status\)/);
  assert.match(route, /function loadClosedSessionDossiers/);
  assert.match(route, /from\("daily_session_dossiers"\)\.select\("session_id,status"\).*\.range\(from,from\+pageSize-1\)/);
  assert.match(route, /!closedSessionIds\.has\(session\.id\)/);
  assert.doesNotMatch(route, /isDailyTaskParentActive\(one\(session\.daily_formations\)\?\.status\)/);
  assert.match(route, /sessionsById\.has\(session\.id\?\?""\)/);
  assert.match(route, /const session=one\(enrolment\.daily_sessions\);if\(!session\|\|!sessionsById\.has\(session\.id\?\?""\)\|\|\(need\.planned_accommodations/);
  assert.match(route, /Cache-Control":"private, no-store, max-age=0"/);
});

test("un retour navigateur recharge immédiatement les compteurs depuis la source canonique", () => {
  for (const source of [page, dashboard]) {
    assert.match(source, /pageshow/);
    assert.match(source, /event\.persisted/);
    assert.match(source, /window\.location\.reload\(\)/);
  }
});

test("la veille métier crée une seule action mensuelle tant que le mois n'est pas renseigné", () => {
  assert.match(route, /function monthBounds\(\)/);
  assert.match(route, /from\(\"daily_business_watch_entries\"\)/);
  assert.match(route, /\.eq\(\"organisation_id\",context\.organisationId\)/);
  assert.match(route, /\.gte\(\"watch_date\",month\.start\)\.lt\(\"watch_date\",month\.end\)\.limit\(1\)/);
  assert.match(route, /qualityEnabled&&\(businessWatchR\.data\?\?\[\]\)\.length===0/);
  assert.match(route, /quality:business-watch:\$\{month\.start\}/);
  assert.match(route, /Complétez votre veille métier/);
  assert.match(route, /href:\"\/client\/daily\/qualite\"/);
});

test("une revue des actions correctives ou améliorations est rappelée une fois par trimestre", () => {
  assert.match(route, /function quarterBounds\(\)/);
  assert.match(route, /\.in\(\"category\",\[\"corrective_action\",\"improvement\"\]\)/);
  assert.match(route, /quarterlyQualityReviewed=qualityReviewRows\.some/);
  assert.match(route, /qualityEnabled&&!quarterlyQualityReviewed/);
  assert.match(route, /quality:quarterly-review:/);
  assert.match(route, /Faites votre revue trimestrielle des actions qualité/);
  assert.match(route, /href:\"\/client\/daily\/qualite\/pilotage\"/);
});

test("les bilans annuels formateur soumis et non complétés remontent au dirigeant", () => {
  assert.match(route, /!context\.assisted&&context\.capabilities\?\.trainers_all/);
  assert.match(route, /from\(\"daily_trainer_profiles\"\).*eq\(\"organisation_id\",context\.organisationId\)/s);
  assert.match(route, /from\(\"daily_trainer_annual_reviews\"\)/);
  assert.match(route, /\.eq\(\"review_year\",year\)\.eq\(\"status\",\"submitted\"\)\.is\(\"manager_completed_at\",null\)/);
  assert.match(route, /trainer:annual-review:\$\{review\.id\}/);
  assert.match(route, /Complétez le bilan annuel de/);
  assert.match(route, /href:\"\/client\/daily\/formateurs\/suivi-annuel\"/);
});

test("une inscription abandonnée ne remonte plus dans les actions apprenant", () => {
  assert.match(route, /\.not\(\"status\",\"in\",\"\(cancelled,declined,abandoned\)\"\)/);
  assert.match(route, /if\(enrolment\.status===\"completed\"\)continue/);
});

test("les mutations workspace sensibles vérifient les capacités avant le RPC ou l'écriture", () => {
  assert.match(workspaceRoute, /action === \"set_user_access\"[\s\S]*?!context\.workspace\.capabilities\.users[\s\S]*?daily_client_set_membership_access/);
  assert.match(workspaceRoute, /action === \"set_user_status\"[\s\S]*?!context\.workspace\.capabilities\.users[\s\S]*?daily_client_set_membership_status/);
  assert.match(workspaceRoute, /action === \"save_trainer\"[\s\S]*?!context\.workspace\.capabilities\.trainers[\s\S]*?daily_trainer_profiles/);
});

test("l'assignation organisme conserve la règle admin libre / agent auto-assignation uniquement", () => {
  assert.match(assignmentRls, /create policy daily_organisation_assignments_staff_insert/);
  assert.match(assignmentRls, /target\.role in \('agent', 'admin'\)/);
  assert.match(assignmentRls, /not exists \([\s\S]*?from public\.daily_organisation_assignments existing[\s\S]*?existing\.organisation_id = daily_organisation_assignments\.organisation_id[\s\S]*?\)/);
  assert.match(assignmentRls, /own\.id = daily_organisation_assignments\.agent_profile_id[\s\S]*?own\.role = 'agent'[\s\S]*?own\.user_id = \(select auth\.uid\(\)\)/);
  assert.match(assignmentRls, /create policy daily_organisation_assignments_admin_update[\s\S]*?for update[\s\S]*?ap\.role = 'admin'/);
  assert.doesNotMatch(assignmentRls, /daily_organisation_assignments_agent_update/);
});

test("l'ouverture après 72 h reste limitée aux tâches sans modifier l'assignation organisme", () => {
  assert.match(checklistAssignmentRls, /daily_organisation_checklist_items\.signaled_at <= now\(\) - interval '72 hours'/);
  assert.match(checklistAssignmentRls, /daily_session_checklist_items\.signaled_at <= now\(\) - interval '72 hours'/);
  assert.match(checklistAssignmentRls, /from public\.daily_organisation_assignments doa/);
  assert.doesNotMatch(checklistAssignmentRls, /update\s+public\.daily_organisation_assignments/i);
  assert.doesNotMatch(checklistAssignmentRls, /delete\s+from\s+public\.daily_organisation_assignments/i);
});

test("les signalements privés ne remontent ni dans les tâches ni dans leur revue", () => {
  const qualityQueries = route.split("\n").filter((line) => line.includes('from("daily_quality_actions")'));
  assert.equal(qualityQueries.length, 2);
  for (const query of qualityQueries) {
    assert.ok(query.includes('.or("source_type.is.null,source_type.neq.session_quality_report")'));
  }
});
