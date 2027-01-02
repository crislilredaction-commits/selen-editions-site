import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const read=path=>readFileSync(path,"utf8");
test("on ne propose de partager qu’après succès de la création et avec l’identifiant retourné",()=>{
  const page=read("components/daily/DailyFirstSessionCreator.tsx");
  assert.match(page,/if \(!response.ok\) throw[\s\S]*!data.assistanceMode[\s\S]*setSavedSession\(\{ id: data.session.id/);
  assert.match(page,/if \(savedSession\) return[\s\S]*sessionId=\{savedSession.id\}/);
});
test("la confirmation de session permet de régler l’échéance sans ouverture de la diffusion globale",()=>{
  const panel=read("components/daily/DailyFirstSessionResources.tsx");
  assert.match(panel,/body.set\("session_id", sessionId\)/);
  assert.match(panel,/body.set\("scope", "session"\)/);
  assert.match(panel,/body.set\("audience", "learner"\)/);
  assert.match(panel,/<DailyResourceReleaseFields sessionOptions/);
  assert.match(panel,/Terminer et voir mes sessions/);
});
