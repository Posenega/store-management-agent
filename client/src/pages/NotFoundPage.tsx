import { ButtonLink } from "../components/ui/Button";
import { EmptyState } from "../components/ui/States";

export function NotFoundPage() {
  return (
    <EmptyState
      title="This page does not exist"
      hint="The address may be mistyped, or the product may have been removed."
      action={<ButtonLink to="/">Go to your products</ButtonLink>}
    />
  );
}
