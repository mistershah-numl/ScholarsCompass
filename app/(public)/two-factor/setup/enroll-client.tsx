"use client";

import { useRouter } from "next/navigation";
import { TotpEnrollment } from "@/components/auth/totp-enrollment";
import { confirmTotpEnrollmentAction } from "../../actions";

export function EnrollClient({ qrDataUrl, secret, next }: { qrDataUrl: string; secret: string; next: string }) {
  const router = useRouter();
  return (
    <TotpEnrollment
      qrDataUrl={qrDataUrl}
      secret={secret}
      action={confirmTotpEnrollmentAction}
      onDone={() => {
        router.replace(next);
        router.refresh();
      }}
    />
  );
}
