import { notFound } from "next/navigation";
import AttendanceCertificateSigning from "@/components/daily/AttendanceCertificateSigning";
export const dynamic = "force-dynamic";
export default async function AttendanceCertificatePage({params}:{params:Promise<{batch:string}>}){
 const {batch}=await params;
 return <AttendanceCertificateSigning batch={batch}/>;
}
