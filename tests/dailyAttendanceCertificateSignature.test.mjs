import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { PNG } from 'pngjs';
import { makeSignedAttestation,makeSignedBatch,validateBatchApproval,batchManifest,batchConsent,fingerprint,parisDate } from '../lib/server/daily-attestation-pdf.mjs';
const a='10000000-0000-4000-8000-000000000001',o='10000000-0000-4000-8000-000000000002',g='10000000-0000-4000-8000-000000000003',i='10000000-0000-4000-8000-000000000004',s='10000000-0000-4000-8000-000000000005',e='10000000-0000-4000-8000-000000000006',a2='10000000-0000-4000-8000-000000000007';
const email='signataire@example.invalid';
async function fixture(label='Document fictif - aucun dossier client',id=i){
 const p=await PDFDocument.create(); const page=p.addPage([595.276,841.89]); page.drawText(label,{x:30,y:750});
 const f=p.getForm(); for(const [name,x] of [['date_signature',70],['lieu_signature',175]]){
  const field=f.createTextField(name);field.setText('Brouillon');field.addToPage(page,{x,y:278,width:90,height:18});
 }
 const pdf=Buffer.from(await p.save());const raster=new PNG({width:200,height:100});raster.data.fill(255);
 for(let x=10;x<190;x++){const off=(Math.floor(30+15*Math.sin(x/11))*200+x)*4;raster.data.fill(5,off,off+3);}
 const signature='data:image/png;base64,'+PNG.sync.write(raster).toString('base64');
 const item={id,batch_id:g,organisation_id:o,draft_sha:fingerprint(pdf),unsigned_pdf_b64:pdf.toString('base64')};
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

async function groupFixture(count=2){
 const fixtures=await Promise.all(Array.from({length:count},(_,i)=>fixture('Fictif numéro '+i,'20000000-0000-4000-8000-'+String(i).padStart(12,'0'))));
 const {now,actorId,input}=fixtures[0],items=fixtures.map(f=>f.item);
 return {items,now,actorId,input:{date:input.date,city:input.city,signature:input.signature,consent:true,consentText:batchConsent,items:items.map(x=>({id:x.id,draft_sha:x.draft_sha}))}};
}
test('batch: one trace, one explicit approval without opening any PDF and separate flattened PDFs, also at documented 20-document cap',async()=>{
 const group=await groupFixture(20),result=await makeSignedBatch(group);
 assert.equal(result.rows.length,20);
 assert.equal(result.manifest,batchManifest([...group.items].reverse()));
 assert.equal(new Set(result.rows.map(row=>row.pdf_sha)).size,20);
 assert.equal(new Set(result.rows.map(row=>row.proof.sigSha)).size,1);
 for(const row of result.rows){
  assert.equal(row.proof.consent,batchConsent);assert.equal(row.proof.certificateCount,20);assert.equal(row.proof.item,row.id);
  const bytes=Buffer.from(row.pdf,'base64');
  assert.equal(fingerprint(bytes),row.pdf_sha);
  const pdf=await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(),1);assert.equal(pdf.getForm().getFields().length,0);
 }
});
for(const [title,mutate] of [
 ['a missing file',group=>group.input.items.pop()],
 ['a duplicated document',group=>group.input.items[1]=group.input.items[0]],
 ['an out-of-batch id',group=>{group.input.items[1].id='99900000-0000-4000-8000-000000000001';}],
 ['a stale fingerprint',group=>{group.input.items[1].draft_sha='0'.repeat(64);}],
 ['no approval',group=>{group.input.consent=false;}],
 ['outdated consent text',group=>{group.input.consentText='ancien texte';}]
]) test('batch refuses '+title,async()=>{
 const group=await groupFixture();mutate(group);
 assert.equal(validateBatchApproval(group.input,group.items),false);
 assert.ok((await makeSignedBatch(group)).error);
});
test('batch returns no PDFs when a later source PDF does not match the reviewed manifest',async()=>{
 const group=await groupFixture();
 group.items[1].unsigned_pdf_b64='Zm9yZ2Vk';
 const result=await makeSignedBatch(group);
 assert.ok(result.error);assert.equal(result.rows,undefined);
});
