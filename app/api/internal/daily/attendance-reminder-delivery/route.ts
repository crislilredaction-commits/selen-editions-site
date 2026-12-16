import { timingSafeEqual } from "node:crypto";
import { getAdminSupabase } from "@/lib/server/clientNdaAccess";
import { deliverDueSelenAttendanceReminders } from "@/lib/server/dailyAttendanceReminderCandidates";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status:number)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});

export async function POST(request:Request){
  const key=process.env.SELEN_ATTENDANCE_DELIVERY_WORKER_SECRET?.trim();
  if(process.env.SELEN_ATTENDANCE_DELIVERY_WORKER_ENABLED!=="true"||!key||key.length<32)return reply({state:"inactive"},404);
  const auth=request.headers.get("authorization")??"";
  const expected=Buffer.from(`Bearer ${key}`),actual=Buffer.from(auth);
  if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return reply({state:"denied"},401);
  try{
    const result=await deliverDueSelenAttendanceReminders(getAdminSupabase(),
      {enabled:true,from:process.env.RESEND_FROM_EMAIL,apiKey:process.env.RESEND_API_KEY},Date.now());
    return reply(result,result.state==="unavailable"?503:200);
  }catch{return reply({state:"unavailable"},503);}
}
