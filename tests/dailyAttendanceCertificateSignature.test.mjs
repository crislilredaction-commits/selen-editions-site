import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { PNG } from 'pngjs';
import { makeSignedAttestation,fingerprint,parisDate } from '../lib/server/daily-attestation-pdf.mjs';
const a='10000000-0000-4000-8000-000000000001',o='10000000-0000-4000-8000-000000000002',g='10000000-0000-4000-8000-000000000003',i='10000000-0000-4000-8000-000000000004',s='10000000-0000-4000-8000-000000000005',e='10000000-0000-4000-8000-000000000006',a2='10000000-0000-4000-8000-000000000007';
const email='signataire@example.invalid';
async function fixture(){
 const p=await PDFDocument.create(); const page=p.addPage([595.276,841.89]); page.drawText('Document fictif - aucun dossier client',{x:30,y:750});
 const f=p.getForm(); for(const [name,x] of [['date_signature',70],['lieu_signature',175]]){
  const field=f.createTextField(name);field.setText('Brouillon');field.addToPage(page,{x,y:278,width:90,height:18});
 }
 const pdf=Buffer.from(await p.save());const raster=new PNG({width:200,height:100});raster.data.fill(255);
 for(let x=10;x<190;x++){const off=(Math.floor(30+15*Math.sin(x/11))*200+x)*4;raster.data.fill(5,off,off+3);}
 const signature='data:image/png;base64,'+PNG.sync.write(raster).toString('base64');
 const item={id:i,batch_id:g,organisation_id:o,draft_sha:fingerprint(pdf),unsigned_pdf_b64:pdf.toString('base64')};
 const now=new Date();
 return {item,now,actorId:a,input:{reviewed:true,consent:true,draft_sha:item.draft_sha,city:'Hallines',date:parisDate(now),signature}};
}
const f=await fixture();
test('same attestation text, separate confirmed signature and flattened date',async()=>{
 const result=await makeSignedAttestation(f);
 const signed=await PDFDocument.load(result.bytes);
 assert.equal(signed.getPageCount(),1);assert.equal(signed.getForm().getFields().length,0);
 assert.equal(result.proof.draftSha,f.item.draft_sha);assert.equal(fingerprint(result.bytes),result.proof.outputSha);
 assert.equal(result.proof.city,'Hallines');
});
for(const [title,mutate] of [
 ['blank strokes',f=>{const p=new PNG({width:100,height:100});p.data.fill(255);f.input.signature='data:image/png;base64,'+PNG.sync.write(p).toString('base64');}],
 ['preview not reviewed',f=>f.input.reviewed=false],['old civil date',f=>f.input.date='19/12/2026'],['altered original',f=>f.item.unsigned_pdf_b64=Buffer.from('forged').toString('base64')]
]) test(title,async()=>{const f=await fixture();mutate(f);assert.ok((await makeSignedAttestation(f)).error);});
