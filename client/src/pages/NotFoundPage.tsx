import { ButtonLink } from "../components/ui/Button";
import { EmptyState } from "../components/ui/States";
import { usePageTitle } from "../hooks/usePageTitle";

export function NotFoundPage() {
  usePageTitle("Page not found");
  return (
    <EmptyState
      title="This page does not exist"
      hint="The address may be mistyped, or the product may have been removed."
      action={<ButtonLink to="/">Go to your products</ButtonLink>}
    />
  );
}
