import { PageHeader } from "../components/ui/PageHeader";
import { EmptyState } from "../components/ui/States";

/** A stand-in for a screen that is planned but not built yet, so navigation never dead-ends. */
export function ComingSoonPage({ title, hint, builtIn }: { title: string; hint: string; builtIn: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState title="This screen is not built yet" hint={`${hint} It is planned for ${builtIn}.`} />
    </>
  );
}
