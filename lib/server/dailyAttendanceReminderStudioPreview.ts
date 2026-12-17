import { dailyAttendanceReminderUrl } from "@/lib/dailyAttendanceReminderLinks";
import { dailyAttendanceReminderReviewDigest, reserveReviewedDailyAttendanceReminder } from "@/lib/server/dailyAttendanceReminderHandoff";
import { prepareSelenAttendanceReminder } from "@/lib/server/dailyAttendanceReminderTransport";
type Target=Parameters<typeof reserveReviewedDailyAttendanceReminder>[0]["target"];
type Destination=Parameters<typeof dailyAttendanceReminderUrl>[0];
type Verified=NonNullable<Parameters<typeof reserveReviewedDailyAttendanceReminder>[0]["verified"]>;
type PreviewClient={from(table:"daily_attendance_reminder_review_previews"):{
  insert(row:Record<string,string>):{select(columns:"id"):{single():PromiseLike<{data:{id?:unknown}|null;error:unknown}>}};
}};
const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * For a trusted server caller only. The caller must resolve the session, slot,
 * recipient and link together from canonical current data, after scope checks.
 * Only the masked preview and exact draft fingerprint cross into Studio.
 */
export async function publishPreparedAttendanceReminderPreview(input:{
  client:PreviewClient;target:Target;verified:Verified;
  destination:Destination; configuredFrom?:string; trainingTitle:string; slotLabel:string;
}):Promise<string|null>{
  const {client,target,verified,destination}=input;
  const person=target.role==="trainer"?target.trainerId:target.enrolmentId;
  if (![target.organisationId,target.sessionId,target.slotId,person].every(x=>uuid.test(x)) ||
    verified.organisationId!==target.organisationId || verified.sessionId!==target.sessionId ||
    verified.personId!==person || verified.notificationsPaused!==false || target.role!==destination.role ||
    (destination.role==="trainer" && destination.sessionId!==target.sessionId)) return null;
  const review=prepareSelenAttendanceReminder({...input,verifiedEmail:verified.email});
  const url=dailyAttendanceReminderUrl(destination);
  if(!review||!url||!review.text.includes(url))return null;
  const display=review.text.split(url).join("[Lien personnel masqué]");
  // The token must not escape even if duplicated in a source label.
  if(/https?:|\/daily\/portail\//i.test(display) || (destination.role==="learner" &&
    [display,review.subject,review.to].some(part=>part.includes(destination.portalToken))))return null;
  const payload={
    organisation_id:target.organisationId,session_id:target.sessionId,slot_id:target.slotId,
    recipient_role:target.role,recipient_id:person,digest:dailyAttendanceReminderReviewDigest(target,review),
    from_email:review.from,to_email:review.to,subject:review.subject,display_text:display,
  };
  try{
    const {data,error}=await client.from("daily_attendance_reminder_review_previews").insert(payload).select("id").single();
    return !error&&typeof data?.id==="string"&&uuid.test(data.id)?data.id:null;
  }catch{return null;}
}
