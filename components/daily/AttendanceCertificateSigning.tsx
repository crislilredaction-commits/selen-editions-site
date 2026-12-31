"use client";
import {useEffect,useRef,useState} from "react";
import ApplicationSignature from "./ApplicationSignature";
type Item={id:string;label:string;city:string;sha:string;signed:boolean};
type Packet={items:Item[];date:string;consent:string;batchConsent?:string};
const button={padding:12,borderRadius:8,fontSize:16,cursor:"pointer"};
export default function AttendanceCertificateSigning({batch}:{batch:string}){
 const endpoint="/api/client/daily/attendance-certificates/"+encodeURIComponent(batch);
 const [packet,setPacket]=useState<Packet|null>(null),[choice,setChoice]=useState<Item|null>(null),
   [all,setAll]=useState(false),[city,setCity]=useState(""),[consent,setConsent]=useState(false),[reviewed,setReviewed]=useState(false),
   [signature,setSignature]=useState(""),[error,setError]=useState(""),[showLogin,setLogin]=useState(false),
   [busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const lock=useRef(false);
 async function load(signal?:AbortSignal){
  const res=await fetch(endpoint,{cache:"no-store",signal});
  setLogin(res.status===401);
  const data=await res.json();
  if(!res.ok){setPacket(null);setError(data.error||"Attestations indisponibles.");return;}
  setPacket(data);setError("");
 }
 useEffect(()=>{const a=new AbortController();void load(a.signal).catch(()=>{if(!a.signal.aborted)setError("Attestations indisponibles.");});return()=>a.abort();},[endpoint]);
 function choose(item:Item){setAll(false);setChoice(item);setCity(item.city);setConsent(false);setReviewed(false);setSignature("");setError("");setNotice("");}
 function chooseAll(){
  const initial=packet?.items[0]?.city??"";
  setChoice(null);setAll(true);setCity(packet?.items.every(item=>item.city===initial)?initial:"");
  setConsent(false);setReviewed(false);setSignature("");setError("");setNotice("");
 }
 const canSignAll=Boolean(packet?.batchConsent&&packet.items.length>1&&packet.items.every(item=>!item.signed));
 const file=(id:string,signed:boolean)=>endpoint+"?item="+encodeURIComponent(id)+(signed?"&version=signed":"");
 async function save(){
  if(!packet||!signature||!city.trim()||lock.current)return;
  if(choice ? (!reviewed||!consent) : (!all||!canSignAll||!packet.batchConsent))return;
  lock.current=true;setBusy(true);setError("");
  try{
   const common={city,date:packet.date,signature};
   const dataToSign=choice?{...common,reviewed,consent,item:choice.id,draft_sha:choice.sha}:{
    ...common,mode:"batch",consent:true,consentText:packet.batchConsent,items:packet.items.map(item=>({id:item.id,draft_sha:item.sha}))
   };
   const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(dataToSign)});
   const data=await res.json();
   if(!res.ok||data.signed!==true){setError(data.error||"Signature non confirmée.");return;}
   setNotice(all?`Les ${data.count} attestations ont été signées et enregistrées dans Selen.`:"Attestation signée et enregistrée dans Selen.");
   setChoice(null);setAll(false);setSignature("");
   await load();
  }catch{setError("Signature non confirmée. Actualisez pour vérifier son état.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <main style={{maxWidth:680,margin:"0 auto",padding:"1rem",lineHeight:1.55}}>
  <h1>Signer les attestations de présence</h1>
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {!packet&&!error&&<p>Chargement…</p>}
  {showLogin&&<a href={"/client/login?next="+encodeURIComponent("/client/daily/attestations/"+batch)}>Me connecter à Selen</a>}
  {canSignAll&&!all&&<button type="button" disabled={busy} style={button} onClick={chooseAll}>Signer tout le lot en une fois</button>}
  {packet&&!all&&<ul style={{padding:0,listStyle:"none"}}>
   {packet.items.map(item=><li key={item.id} style={{padding:12,borderBottom:"1px solid #ccc"}}>
    <p>{item.label}</p>
    {item.signed?<a href={file(item.id,true)}>Télécharger l’attestation signée</a>:<button type="button" disabled={busy} style={button} onClick={()=>choose(item)}>Ouvrir pour signer</button>}
   </li>)}
  </ul>}
  {all&&packet&&canSignAll&&<section aria-label="Lot à signer">
   <h2>Signer les {packet.items.length} attestations</h2>
   <p>Tracez votre signature une seule fois, puis validez. Elle sera appliquée à toutes les attestations du lot.</p>
   <details><summary>Consulter les {packet.items.length} attestations</summary>
   <ul>{packet.items.map(item=><li key={item.id}>
    <a href={file(item.id,false)} target="_blank" rel="noopener noreferrer">{item.label}</a>
   </li>)}</ul></details>
   <p>Date de signature : {packet.date} (heure de Paris)</p>
   <label style={{display:"grid",marginBottom:12}}>Ville où vous signez <input style={{fontSize:16,padding:8}} value={city} maxLength={81} onChange={e=>setCity(e.target.value)}/></label>
   <ApplicationSignature confirmWithSubmit key="lot" title="Signez une seule fois au doigt" ariaLabel="Signature de toutes les attestations du lot" consentText={packet.batchConsent as string} consent={consent} onConsentChange={setConsent} onSignatureChange={setSignature}/>
   <p id="batch-signature-consent">{packet.batchConsent}</p>
   <button type="button" aria-describedby="batch-signature-consent" style={button} disabled={busy||!signature||!city.trim()} onClick={()=>void save()}>{busy?"Signature en cours…":`Signer les ${packet.items.length} attestations`}</button>
   <button type="button" disabled={busy} style={button} onClick={()=>{setAll(false);setReviewed(false);setConsent(false);setSignature("");}}>Revenir à la signature individuelle</button>
  </section>}
  {choice&&packet&&<section aria-label="Attestation à signer">
   <h2>{choice.label}</h2>
   <p><a href={file(choice.id,false)} target="_blank" rel="noopener noreferrer">Lire le PDF avant de signer</a></p>
   <label><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> J’ai relu cette attestation.</label>
   <p>Date de signature : {packet.date} (heure de Paris)</p>
   <label style={{display:"grid",marginBottom:12}}>Ville où vous signez <input style={{fontSize:16,padding:8}} value={city} maxLength={81} onChange={e=>setCity(e.target.value)}/></label>
   <ApplicationSignature key={choice.id} title="Signez au doigt" ariaLabel="Signature de l’attestation" consentText={packet.consent} consent={consent} onConsentChange={setConsent} onSignatureChange={setSignature}/>
   <button type="button" style={button} disabled={busy||!signature||!reviewed||!consent||!city.trim()} onClick={()=>void save()}>{busy?"Signature en cours…":"Signer cette attestation"}</button>
  </section>}
 </main>;
}
