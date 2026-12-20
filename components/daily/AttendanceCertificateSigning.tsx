"use client";
import {useEffect,useRef,useState} from "react";
import ApplicationSignature from "./ApplicationSignature";
type Item={id:string;label:string;city:string;sha:string;signed:boolean};
type Packet={items:Item[];date:string;consent:string};
const button={padding:12,borderRadius:8,fontSize:16,cursor:"pointer"};
export default function AttendanceCertificateSigning({batch}:{batch:string}){
 const endpoint="/api/client/daily/attendance-certificates/"+encodeURIComponent(batch);
 const [packet,setPacket]=useState<Packet|null>(null),[choice,setChoice]=useState<Item|null>(null),
   [city,setCity]=useState(""),[consent,setConsent]=useState(false),[reviewed,setReviewed]=useState(false),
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
 function choose(item:Item){setChoice(item);setCity(item.city);setConsent(false);setReviewed(false);setSignature("");setError("");setNotice("");}
 const file=(id:string,signed:boolean)=>endpoint+"?item="+encodeURIComponent(id)+(signed?"&version=signed":"");
 async function save(){
  if(!choice||!packet||!reviewed||!consent||!signature||!city.trim()||lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{
   const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({item:choice.id,draft_sha:choice.sha,reviewed,consent,city,date:packet.date,signature})});
   const data=await res.json();
   if(!res.ok||data.signed!==true){setError(data.error||"Signature non confirmée.");return;}
   setNotice("Attestation signée et enregistrée dans Selen.");setChoice(null);setSignature("");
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
  {packet&&<ul style={{padding:0,listStyle:"none"}}>
   {packet.items.map(item=><li key={item.id} style={{padding:12,borderBottom:"1px solid #ccc"}}>
    <p>{item.label}</p>
    {item.signed?<a href={file(item.id,true)}>Télécharger l’attestation signée</a>:<button type="button" disabled={busy} style={button} onClick={()=>choose(item)}>Ouvrir pour signer</button>}
   </li>)}
  </ul>}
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
