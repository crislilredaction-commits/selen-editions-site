import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("Studio's server-only approval RPC: exact scope and digest, no browser writes, expiration and withdrawal", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table daily_sessions(id uuid primary key, organisation_id uuid, status text, trainer_ids uuid[]);
      create table daily_attendance_slots(id uuid primary key, session_id uuid, organisation_id uuid, status text);
      create table daily_session_enrolments(id uuid, session_id uuid, organisation_id uuid, status text);
      create table fixture_claims(recipient uuid primary key);
      create function public.reserve_daily_attendance_reminder(uuid,uuid,uuid,text,uuid)
        returns boolean language plpgsql as $fixture$
        begin
          insert into public.fixture_claims values ($5) on conflict do nothing;
          return found;
        end;
        $fixture$;

    `);
    await db.exec(await readFile(new URL("../supabase/migrations/20261216173000_daily_attendance_reminder_approvals.sql", import.meta.url), "utf8"));
    const [org, session, slot, learner, trainer, owner, other] = [1,2,3,4,5,6,7].map(i=>`12345678-1000-4000-8000-00000000000${i}`);
    const scope = [org,session,slot,"trainer",trainer];
    const digest = "a".repeat(64), changed = "b".repeat(64);
    const call = async (method, args) => (await db.query(
      `select public.${method}_daily_attendance_reminder_approval(${args.map((_,i)=>"$"+(i+1)).join(",")}) as ok`,
      args)).rows[0].ok;
    const claim = async (args) => (await db.query(
      "select public.reserve_approved_daily_attendance_reminder($1,$2,$3,$4,$5,$6) as ok",args
    )).rows[0].ok;
    await db.query("insert into daily_sessions values ($1,$2,'ready',array[$3::uuid])",[session,org,trainer]);
    await db.query("insert into daily_attendance_slots values ($1,$2,$3,'draft')",[slot,session,org]);
    await db.query("insert into daily_session_enrolments values ($1,$2,$3,'confirmed')",[learner,session,org]);

    for (const role of ["anon","authenticated"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(call("record",[...scope,digest,owner]),{code:"42501"});
      await assert.rejects(claim([...scope,digest]),{code:"42501"});
      await assert.rejects(call("has",[...scope,digest]),{code:"42501"});
      await assert.rejects(db.exec("select * from daily_attendance_reminder_approvals"),{code:"42501"});
    }
    await db.exec("set role service_role");
    await assert.rejects(db.exec("select * from daily_attendance_reminder_approvals"),{code:"42501"});
    assert.equal(await call("record",[other,...scope.slice(1),digest,owner]),false);
    assert.equal(await call("record",[...scope.slice(0,4),other,digest,owner]),false);
    assert.equal(await call("record",[...scope,"fake",owner]),false);
    assert.equal(await claim([...scope,digest]),false);
    assert.equal(await call("record",[...scope,digest,owner]),true);
    assert.equal(await call("record",[...scope,digest,other]),false);
    assert.equal(await call("has",[...scope,digest]),true);
    assert.equal(await call("has",[...scope,changed]),false);
    assert.equal(await claim([...scope,changed]),false);
    assert.equal(await claim([...scope,digest]),true);
    assert.equal(await claim([...scope,digest]),false);
    assert.equal(await call("has",[other,...scope.slice(1),digest]),false);
    assert.equal(await call("revoke",[...scope,digest,other]),false);
    assert.equal(await call("revoke",[...scope,digest,owner]),true);
    assert.equal(await call("has",[...scope,digest]),false);
    assert.equal(await claim([...scope,digest]),false);
    assert.equal(await call("record",[...scope,digest,owner]),false);

    const learnerScope = [org,session,slot,"learner",learner];
    assert.equal(await call("record",[...learnerScope,digest,owner]),true);
    await db.exec("reset role");
    await db.exec("update daily_attendance_reminder_approvals set approved_at=clock_timestamp()-interval '25 hours' where recipient_role='learner'");
    await db.exec("set role service_role");
    assert.equal(await call("has",[...learnerScope,digest]),false);
    assert.equal(await claim([...learnerScope,digest]),false);
  } finally { await db.close(); }
});
