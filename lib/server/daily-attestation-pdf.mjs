import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { PNG } from 'pngjs';

export const attestationConsent = "J’atteste l’exactitude des présences et des heures de ce document, et confirme ma signature.";
export const fingerprint = b => createHash('sha256').update(b).digest('hex');
export const parisDate = now => new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',year:'numeric'}).format(now);
const location = s => typeof s === 'string' && /^\p{L}[\p{L}\p{M}\p{N} .'’()-]{0,80}$/u.test(s);
function obtainPng(data){
 if(typeof data!=='string'||data.length>270000||!/^data:image\/png;base64,[a-zA-Z0-9+/]+={0,2}$/.test(data)) return null;
 const b=Buffer.from(data.slice(22),'base64');
 if(b.length<64||b.length>200000||b.readUInt32BE(0)!==0x89504e47||b.readUInt32BE(4)!==0x0d0a1a0a||b.readUInt32BE(8)!==13||b.toString('ascii',12,16)!=='IHDR') return null;
 const w=b.readUInt32BE(16),h=b.readUInt32BE(20);
 if(!w||!h||w>2400||h>1200) return null;
 try{
  const { data: pixels }=PNG.sync.read(b);
  let dark=0;
  for(let i=0;i<pixels.length;i+=4){
   if(pixels[i+3]>175&&pixels[i]<120&&pixels[i+1]<120&&pixels[i+2]<120&&++dark>=12) return b;
  }
 }catch{}
 return null;
}
export async function makeSignedAttestation(options){
 return renderSignedAttestation(options);
}
async function renderSignedAttestation({item,input,actorId,now=new Date()},validatedPng){
 if(input?.consent!==true||(!validatedPng&&input?.reviewed!==true)||input?.draft_sha!==item.draft_sha) return {error:'Relisez et confirmez cette attestation.'};
 const city=typeof input.city==='string'? input.city.trim().normalize('NFC'):'';
 if(!location(city)) return {error:'Indiquez le lieu de signature.'};
 const date=parisDate(now);
 if(input.date!==date) return {error:'La date a changé. Actualisez la page avant de signer.'};
 const png=validatedPng??obtainPng(input.signature);
 if(!png) return {error:'Tracez votre signature.'};
 const source=Buffer.from(item.unsigned_pdf_b64,'base64');
 if(source.length>750000||fingerprint(source)!==item.draft_sha) return {error:'La version du document a changé.'};
 const pdf=await PDFDocument.load(source,{updateMetadata:false});
 const [page]=pdf.getPages();
 if(pdf.getPageCount()!==1 || Math.abs(page.getWidth()-595.276)>1 || Math.abs(page.getHeight()-841.89)>1) return {error:'Format d’attestation non reconnu.'};
 const form=pdf.getForm();
 if(form.getFields().map(x=>x.getName()).sort().join(',')!=='date_signature,lieu_signature') return {error:'Version d’attestation non reconnue.'};
 form.getTextField('date_signature').setText(date);
 form.getTextField('lieu_signature').setText(city);
 form.flatten();
 const img=await pdf.embedPng(png);
 const scale=Math.min(450/img.width,88/img.height);
 page.drawImage(img,{x:62,y:93,width:img.width*scale,height:img.height*scale});
 pdf.setModificationDate(now);
 const bytes=Buffer.from(await pdf.save());
 if(bytes.length>750000) return {error:'Attestation signée trop volumineuse.'};
 const outputSha=fingerprint(bytes), sigSha=fingerprint(png);
 const timestamp=now.toISOString();
 const evidence={schema:1,org:item.organisation_id,batch:item.batch_id,item:item.id,actorId,draftSha:item.draft_sha,outputSha,sigSha,timestamp,city,consent:attestationConsent};
 return {bytes,outputSha,city,timestamp,proof:{...evidence,evidenceSha:fingerprint(JSON.stringify(evidence))}};
}

export const batchConsent = "En cliquant sur le bouton de signature, j’atteste l’exactitude des présences et des heures de toutes les attestations de ce lot et je les signe en une seule fois.";
const digest = /^[0-9a-f]{64}$/;
export function validateBatchApproval(input, items){
 if(input?.consent!==true||input?.consentText!==batchConsent||!Array.isArray(input.items)||!Array.isArray(items)||
  items.length<2||items.length>20||input.items.length!==items.length) return false;
 const supplied=new Map(input.items.map(item=>[item?.id,item?.draft_sha]));
 return supplied.size===items.length && items.every(item=>digest.test(item.draft_sha)&&supplied.get(item.id)===item.draft_sha);
}
export function batchManifest(items) {
 return fingerprint(JSON.stringify(items.map(item=>[item.id,item.draft_sha]).sort(([a],[b])=>a<b?-1:a>b?1:0)));
}
export async function makeSignedBatch({items,input,actorId,now=new Date()}){
 if(!validateBatchApproval(input,items)) return {error:'Confirmez la signature du lot dans sa version actuelle.'};
 const png=obtainPng(input.signature);
 if(!png) return {error:'Tracez votre signature.'};
 const manifest=batchManifest(items), rows=[];
 let size=0;
 for(const item of items){
  const result=await renderSignedAttestation({item,input:{...input,draft_sha:item.draft_sha},actorId,now},png);
  if(result.error) return result;
  const evidence={...result.proof,schema:2,consent:batchConsent,batchManifest:manifest,certificateCount:items.length};
  delete evidence.evidenceSha;
  const pdf=result.bytes.toString('base64');
  if((size+=pdf.length)>4_000_000) return {error:'Lot signé trop volumineux.'};
  rows.push({id:item.id,draft_sha:item.draft_sha,pdf,pdf_sha:result.outputSha,proof:{...evidence,evidenceSha:fingerprint(JSON.stringify(evidence))}});
 }
 return {rows,city:rows[0].proof.city,timestamp:now.toISOString(),manifest};
}
