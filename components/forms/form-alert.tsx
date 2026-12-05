import { CircleAlert, CircleCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

export function FormAlert({ error, message }: { error?: string | null; message?: string | null }) {
  if (error) {
    return (
      <Alert variant="destructive" role="alert">
        <CircleAlert aria-hidden="true" />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (message) {
    return (
      <Alert role="status">
        <CircleCheck aria-hidden="true" />
        <AlertDescription>{message}</AlertDescription>
      </Alert>
    );
  }
  return null;
}
