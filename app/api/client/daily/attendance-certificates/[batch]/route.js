import { requireDailyClient } from '@/lib/server/dailyClientWorkspace';
import { getAdminSupabase } from '@/lib/server/clientNdaAccess';
import { attestationConsent, batchConsent, batchManifest, fingerprint, makeSignedAttestation, makeSignedBatch, parisDate, validateBatchApproval } from '@/lib/server/daily-attestation-pdf.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer'};
const reply=(body,status=200)=>Response.json(body,{status,headers});
const notFound=()=>reply({error:'Lien indisponible pour ce compte.'},404);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const normalize=s=>typeof s==='string'?s.trim().toLowerCase():'';
async function scope(request,context){
 if(process.env.SELEN_ATTENDANCE_CERTIFICATE_SIGN_ENABLED!=='true') return notFound();
 const {batch}=await context.params;
 const url=new URL(request.url);
 if(!uuid.test(batch)||request.headers.has('x-selen-agent-assistance')||url.searchParams.has('assistanceToken')) return notFound();
 const auth=await requireDailyClient();
 if(!auth.ok) return reply({error:'Connectez-vous avec votre compte Selen.'},401);
 const actor=auth.user;
 if(!actor.email_confirmed_at||!normalize(actor.email)) return notFound();
 const db=getAdminSupabase();
 const row=await db.from('daily_attestation_signing_batches').select('id,organisation_id,signer_user_id,signer_email,expires_at,revoked_at').eq('id',batch).eq('signer_user_id',actor.id).maybeSingle();
 const grant=row.data, email=normalize(actor.email);
 if(row.error||!grant||grant.revoked_at||!(Date.parse(grant.expires_at)>Date.now())||normalize(grant.signer_email)!==email) return notFound();
 const [membership,org]=await Promise.all([
   db.from('organisation_memberships').select('id').eq('organisation_id',grant.organisation_id).eq('user_id',actor.id).eq('status','active').is('disabled_at',null).maybeSingle(),
   db.from('organisations').select('legal_representative_email').eq('id',grant.organisation_id).is('archived_at',null).maybeSingle()
 ]);
 if(membership.error||org.error||!membership.data||normalize(org.data?.legal_representative_email)!==email) return notFound();
 return {db,grant,actor,email};
}
function itemQuery(s, columns){
 return s.db.from('daily_attestation_signing_items').select(columns).eq('batch_id',s.grant.id).eq('organisation_id',s.grant.organisation_id);
}
export async function GET(request,context){
 try{
  const s=await scope(request,context);
  if(s instanceof Response) return s;
  const url=new URL(request.url);
  const item=url.searchParams.get('item');
  if(item){
   if(!uuid.test(item)) return notFound();
   const signed=url.searchParams.get('version')==='signed';
   const r=await itemQuery(s,signed?'signed_pdf_b64,signed_pdf_sha':'unsigned_pdf_b64,draft_sha').eq('id',item).maybeSingle();
   const data=signed?r.data?.signed_pdf_b64:r.data?.unsigned_pdf_b64;
   if(r.error||!data) return notFound();
   const bytes=Buffer.from(data,'base64');
   if(fingerprint(bytes)!==(signed?r.data?.signed_pdf_sha:r.data?.draft_sha)) return reply({error:'Version du PDF indisponible.'},409);
   return new Response(bytes,{headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':signed?'attachment; filename="attestation-signee.pdf"':'inline; filename="attestation-a-verifier.pdf"'}});
  }
  const r=await itemQuery(s,'id,draft,draft_sha,signed_at').order('id').limit(21);
  if(r.error||!r.data?.length||r.data.length>20) return notFound();
  return reply({date:parisDate(new Date()),consent:attestationConsent,batchConsent,items:r.data.map(d=>({
    id:d.id,label:String(d.draft?.label??'Attestation de présence').slice(0,200), city:String(d.draft?.city??'').slice(0,81), sha:d.draft_sha,signed:Boolean(d.signed_at)
  }))});
 }catch{return reply({error:'Attestations indisponibles.'},500);}
}
export async function POST(request,context){
 try{
  if(request.headers.get('origin')!==new URL(request.url).origin||!request.headers.get('content-type')?.startsWith('application/json')) return notFound();
  const s=await scope(request,context);
  if(s instanceof Response) return s;
  // Bound actual bytes, including requests without Content-Length.
  const reader=request.body?.getReader();
  if(!reader) return reply({error:'Requête vide.'},400);
  const parts=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;
    if(size>280000){await reader.cancel();return reply({error:'Signature trop volumineuse.'},413);}parts.push(value);}
  let input;
  try{input=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{return reply({error:'Requête invalide.'},400);}
  if(input?.mode==='batch') return await signBatch(s,input);
  if(!input||!uuid.test(input.item??'')) return notFound();
  const r=await itemQuery(s,'id,batch_id,organisation_id,draft_sha,unsigned_pdf_b64,signed_at').eq('id',input.item).maybeSingle();
  if(r.error||!r.data) return notFound();
  if(r.data.signed_at) return reply({signed:true});
  const result=await makeSignedAttestation({item:r.data,input,actorId:s.actor.id});
  if(result.error) return reply({error:result.error},400);
  const save=await s.db.rpc('finalize_daily_attestation_signature',{
   p_batch:s.grant.id,p_item:r.data.id,p_actor:s.actor.id,p_email:s.email,p_draft_sha:r.data.draft_sha,
   p_city:result.city,p_signed_at:result.timestamp,p_pdf:result.bytes.toString('base64'),p_pdf_sha:result.outputSha,p_proof:result.proof
  });
  if(save.error) return reply({error:'Signature non confirmée. Actualisez le dossier pour vérifier son état.'},500);
  if(save.data==='signed') return reply({signed:true});
  if(save.data==='not_found') return notFound();
  return reply({error:'Version modifiée. Actualisez avant de signer.'},409);
 }catch{return reply({error:'Signature non confirmée. Actualisez le dossier pour vérifier son état.'},500);}
}

async function signBatch(s,input) {
 const result=await itemQuery(s,'id,batch_id,organisation_id,draft_sha,unsigned_pdf_b64,signed_at,proof').order('id').limit(21);
 const items=result.data;
 if(result.error || !items?.length) return notFound();
 if(!validateBatchApproval(input,items)) return reply({error:'Le lot ou la confirmation a changé. Actualisez la page avant de signer.'},409);
 if(items.some(item=>item.signed_at)){
  if(items.every(item=>item.signed_at&&item.proof?.batchManifest===batchManifest(items))) return reply({signed:true,count:items.length});
  return reply({error:'Le lot est déjà partiellement signé. Actualisez pour vérifier son état.'},409);
 }
 const signed=await makeSignedBatch({items,input,actorId:s.actor.id});
 if(signed.error) return reply({error:signed.error},400);
 const saved=await s.db.rpc('finalize_daily_attestation_batch_signature',{
  p_batch:s.grant.id,p_actor:s.actor.id,p_email:s.email,p_city:signed.city,p_signed_at:signed.timestamp,p_manifest:signed.manifest,p_items:signed.rows
 });
 if(saved.error) return reply({error:'Signature non confirmée. Actualisez le dossier pour vérifier son état.'},500);
 if(saved.data==='signed') return reply({signed:true,count:items.length});
 if(saved.data==='not_found') return notFound();
 return reply({error:'Le lot ou les présences ont changé. Aucun nouveau PDF signé.'},409);
}
