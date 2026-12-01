import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOperation, requireUser } from "@/lib/auth";
import { operationFormValues } from "@/lib/operationForm";
import { operationPeople } from "@/lib/panelData";
import { leadTemplateOptions } from "@/lib/templateOptions";
import { EditOperationForm } from "./EditOperationForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Editar cliente · Post Lead" };

export default async function EditOperationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const operation = await requireOperation(user.id, id);
  if (!operation) notFound();

  const [team, templates] = await Promise.all([operationPeople(operation.id), leadTemplateOptions([operation.agencyId])]);

  return (
    <main className="page narrow">
      <Link href={`/panel/operations/${operation.id}`} className="crumb">← {operation.name}</Link>
      <div className="page-head"><h1>Editar cliente</h1></div>
      <EditOperationForm operationId={operation.id} initial={operationFormValues(operation, team)} templates={templates} />
    </main>
  );
}
