import type { getAdminSupabase } from "@/lib/server/clientNdaAccess";
import { canRemindSessionAfterActivation } from "@/lib/server/dailyAttendanceReminderActivation";
import { dueDailyReminder, readDailyAttendanceReminderSimulation } from "@/lib/server/dailyAttendanceReminderReader";
import { publishPreparedAttendanceReminderPreview } from "@/lib/server/dailyAttendanceReminderStudioPreview";
import { dailyAttendanceReminderReviewDigest } from "@/lib/server/dailyAttendanceReminderHandoff";
import { prepareSelenAttendanceReminder } from "@/lib/server/dailyAttendanceReminderTransport";
import { transmitApprovedAttendanceReminder } from "@/lib/server/dailyAttendanceReminderResend";

type Admin=ReturnType<typeof getAdminSupabase>;
type Subject=Parameters<typeof readDailyAttendanceReminderSimulation>[1];
type Verified=NonNullable<Parameters<typeof readDailyAttendanceReminderSimulation>[2]>;
type Destination=Parameters<typeof publishPreparedAttendanceReminderPreview>[0]["destination"];
type Personal={target:Subject;verified:Verified;destination:Destination;canonicalRecipientId:string};
type Identifier={organisationId:string;sessionId:string};
type Slot={id:string;slot_date:string;starts_at:string;ends_at:string;label:string|null;session_id:string;organisation_id:string};
const MAX=100;
const sender=["hello@selen-editions.fr","Selen Editions <hello@selen-editions.fr>"];
const ids=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const mail=/^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/;
const normalized=(x:unknown)=>typeof x==="string"?x.trim().toLowerCase():"";
const exact=<T>(q:{error:unknown;data:unknown;count:number|null}): T[]|null =>
  !q.error&&Array.isArray(q.data)&&q.count===q.data.length&&q.data.length<=MAX?q.data as T[]:null;
const relation=<T>(x:T|T[]|null):T|null=>Array.isArray(x)?x.length===1?x[0]:null:x;
const uniqueEmail=(emails:string[],email:string)=>mail.test(email)&&emails.filter(e=>e===email).length===1;

async function canonicalRecipients(admin:Admin, scope:Identifier, slot:Slot, assigned:unknown, now:number) {
  const {organisationId,sessionId}=scope;
  const trainerIds=Array.isArray(assigned)?assigned.filter((id):id is string=>typeof id==="string"&&ids.test(id)):[];
  if(trainerIds.length>MAX)return null;
  type Learner={id:string;organisation_id:string;email:string};
  type Enrolment={id:string;learner_id:string;daily_learners:Learner|Learner[]|null};
  type Trainer={id:string;user_id:string|null;professional_email:string;active:boolean;status:string};
  const [roster, profiles]=await Promise.all([
    admin.from("daily_session_enrolments").select("id,learner_id,daily_learners(id,organisation_id,email)",{count:"exact"})
      .eq("organisation_id",organisationId).eq("session_id",sessionId).eq("status","confirmed").limit(MAX),
    trainerIds.length ? admin.from("daily_trainer_profiles").select("id,user_id,professional_email,active,status",{count:"exact"})
      .eq("organisation_id",organisationId).eq("active",true).limit(MAX) : Promise.resolve({error:null,data:[],count:0}),
  ]);
  const enrolments=exact<Enrolment>(roster), trainers=exact<Trainer>(profiles);
  if(!enrolments||!trainers)return null;
  const learners=enrolments.map(e=>({e,l:relation(e.daily_learners)}))
    .filter(x=>x.l?.id===x.e.learner_id&&x.l?.organisation_id===organisationId);
  const learnerEmails=learners.map(x=>normalized(x.l?.email)), trainerEmails=trainers.map(t=>normalized(t.professional_email));
  const result:Personal[]=[];
  for(const {e,l} of learners){
    const email=normalized(l?.email);
    if(!l||!ids.test(l.id)||!ids.test(e.id)||!uniqueEmail([...learnerEmails,...trainerEmails],email))continue;
    const portals=await admin.from("daily_portal_access_tokens").select("token,entity_email,status,expires_at,metadata",{count:"exact"})
      .eq("organisation_id",organisationId).eq("session_id",sessionId).eq("portal_type","learner").eq("entity_key",`learner:${l.id}`)
      .in("status",["pending","viewed"]).limit(2);
    type Portal={token:string;entity_email:string;expires_at:string|null;metadata:{learner_id?:string;enrolment_id?:string}|null};
    const matches=exact<Portal>(portals);
    if(!matches||matches.length!==1)continue;
    const p=matches[0];
    if(normalized(p.entity_email)!==email||(p.expires_at!==null&&!(Date.parse(p.expires_at)>now))||
       (p.metadata?.enrolment_id!=null&&p.metadata.enrolment_id!==e.id)||(p.metadata?.learner_id!=null&&p.metadata.learner_id!==l.id)||
       typeof p.token!=="string"||!/^[a-zA-Z0-9_-]{16,128}$/.test(p.token))continue;
    result.push({target:{...scope,slotId:slot.id,role:"learner",enrolmentId:e.id},
      verified:{...scope,personId:e.id,email,notificationsPaused:false},canonicalRecipientId:l.id,destination:{role:"learner",portalToken:p.token}});
  }
  for(const p of trainers){
    const email=normalized(p.professional_email);
    if(!trainerIds.includes(p.id)||!p.active||["archived","rejected"].includes(p.status)||!p.user_id||!ids.test(p.user_id)||
      trainers.filter(t=>t.user_id===p.user_id).length!==1||!uniqueEmail([...trainerEmails,...learnerEmails],email))continue;
    const {data,error}=await admin.auth.admin.getUserById(p.user_id);
    if(error||data.user?.id!==p.user_id||!data.user.email_confirmed_at||normalized(data.user.email)!==email)continue;
    result.push({target:{...scope,slotId:slot.id,role:"trainer",trainerId:p.id},
      verified:{...scope,personId:p.id,email,notificationsPaused:false},canonicalRecipientId:p.id,destination:{role:"trainer",sessionId}});
  }
  return result;
}

/** One bounded pass over unambiguous end-of-slot candidates. No catch-up. */
async function visitCandidates(
  admin:Admin, configuredFrom:string|undefined, now:number,
  options:{scope?:Identifier},
  visit:(person:Personal,from:string,trainingTitle:string,slotLabel:string)=>Promise<boolean>,
):Promise<{processed:number;skipped:number;state:"ok"|"unavailable"|"inactive"}>{
  const inactive={processed:0,skipped:0,state:"inactive"} as const;
  const unavailable={processed:0,skipped:0,state:"unavailable"} as const;
  if(!configuredFrom||!sender.includes(configuredFrom)||!Number.isFinite(now))return inactive;
  try{
    const cutoff=exact<{activated_at:string}>(await admin.from("daily_attendance_reminder_activation").select("activated_at",{count:"exact"}).eq("singleton",true).limit(2));
    if(!cutoff)return unavailable;
    if(cutoff.length!==1||!Number.isFinite(Date.parse(cutoff[0].activated_at))||Date.parse(cutoff[0].activated_at)>now)return inactive;
    const civil=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris"}).format(now);
    let list=admin.from("daily_attendance_slots").select("id,slot_date,starts_at,ends_at,label,session_id,organisation_id",{count:"exact"})
      .eq("slot_date",civil).eq("status","open");
    if(options.scope)list=list.eq("organisation_id",options.scope.organisationId).eq("session_id",options.scope.sessionId);
    const slots=exact<Slot>(await list.order("starts_at",{ascending:true}).order("id",{ascending:true}).limit(MAX));
    if(!slots)return unavailable;
    const orgs=new Map<string,boolean>();
    let processed=0,skipped=0;
    for(const slot of slots){
      if(![slot.id,slot.session_id,slot.organisation_id].every(id=>ids.test(id))||!dueDailyReminder(slot,now))continue;
      const scope={organisationId:slot.organisation_id,sessionId:slot.session_id};
      if(options.scope&&(scope.organisationId!==options.scope.organisationId||scope.sessionId!==options.scope.sessionId))continue;
      const {data:session,error}=await admin.from("daily_sessions").select("id,organisation_id,status,start_date,end_date,trainer_ids,daily_formations(title)")
        .eq("id",scope.sessionId).eq("organisation_id",scope.organisationId).eq("status","ready").maybeSingle();
      if(error||!session||session.id!==scope.sessionId||session.organisation_id!==scope.organisationId||
        !canRemindSessionAfterActivation({startDate:session.start_date,endDate:session.end_date,
          slotDate:slot.slot_date,activatedAt:cutoff[0].activated_at,now})){skipped++;continue;}
      if(!orgs.has(scope.organisationId)){
        const pref=await admin.from("organisations").select("id,client_notifications_paused")
          .eq("id",scope.organisationId).neq("status","archived").maybeSingle();
        orgs.set(scope.organisationId,!pref.error&&pref.data?.id===scope.organisationId&&pref.data.client_notifications_paused===false);
      }
      if(!orgs.get(scope.organisationId)){skipped++;continue;}
      const title=relation(session.daily_formations)?.title;
      if(typeof title!=="string"||!title.trim()){skipped++;continue;}
      const people=await canonicalRecipients(admin,scope,slot,session.trainer_ids,now);
      if(!people){skipped++;continue;}
      const slotLabel=`${slot.slot_date} · ${slot.starts_at.slice(0,5)} à ${slot.ends_at.slice(0,5)}`;
      for(const person of people){
        if(!await readDailyAttendanceReminderSimulation(admin,person.target,person.verified,now)){skipped++;continue;}
        if(await visit(person,configuredFrom,title,slotLabel))processed++;else skipped++;
      }
    }
    return {processed,skipped,state:"ok"};
  }catch{return unavailable;}
}

/** Prepare previews only; no email provider is invoked. */
export async function prepareDueSelenAttendanceReminderPreviews(
  admin:Admin,configuredFrom:string|undefined,now:number,options:{scope?:Identifier}={},
){
  const result=await visitCandidates(admin,configuredFrom,now,options,
    async ({target,verified,destination},from,trainingTitle,slotLabel)=>{
      return !!await publishPreparedAttendanceReminderPreview({client:admin,target,verified,destination,
        configuredFrom:from,trainingTitle,slotLabel});
    });
  return {prepared:result.processed,skipped:result.skipped,state:result.state};
}

/** Execution must be separately enabled and protected with a distinct worker key.
 * It never creates an approval. A current, exact approval is checked before the
 * transport, and checked a second time atomically when taking the reservation. */
export async function deliverDueSelenAttendanceReminders(
  admin:Admin, config:{enabled:boolean;from?:string;apiKey?:string}, now:number,
  send=transmitApprovedAttendanceReminder,
){
  let accepted=0,uncertain=0,receiptFailure=0;
  if(config.enabled!==true||!config.apiKey?.trim())return {accepted,uncertain,receiptFailure,skipped:0,state:"inactive"};
  const result=await visitCandidates(admin,config.from,now,{},async (p,from,trainingTitle,slotLabel)=>{
    const {target,verified,destination}=p;
    const review=prepareSelenAttendanceReminder({configuredFrom:from,verifiedEmail:verified.email,trainingTitle,slotLabel,destination});
    if(!review)return false;
    const digest=dailyAttendanceReminderReviewDigest(target,review);
    const scope={p_org:target.organisationId,p_session:target.sessionId,p_slot:target.slotId,p_role:target.role};
    const recipient=target.role==="trainer"?target.trainerId:target.enrolmentId;
    const approval=await admin.rpc("has_daily_attendance_reminder_approval",{...scope,p_recipient:recipient,p_digest:digest});
    if(approval.error||approval.data!==true)return false;
    const sent=await send({admin,target,verified,review,configuredFrom:from,ownerApprovedDigest:digest,now},config);
    if(sent.outcome==="not_sent")return false;
    if(sent.outcome==="uncertain")uncertain++;else accepted++;
    try{
      const evidence=await admin.rpc("record_daily_attendance_reminder_result",{
        ...scope,p_recipient:p.canonicalRecipientId,p_outcome:sent.outcome,
        p_provider_id:sent.outcome==="accepted"?sent.providerId:null,
      });
      if(evidence.error||evidence.data!==true)receiptFailure++;
    }catch{receiptFailure++;}
    // The permanent reservation is never released, even if persistence fails.
    return true;
  });
  return {accepted,uncertain,receiptFailure,skipped:result.skipped,state:result.state};
}
