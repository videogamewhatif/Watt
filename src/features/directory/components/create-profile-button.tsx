"use client";

import { Globe } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { createDirectoryProfile } from "../actions";
import { useRunAction } from "./use-action";

export function CreateProfileButton({ organizationId, professionalId }: { organizationId: string; professionalId: string }) {
  const { pending, error, run } = useRunAction();
  return (
    <div className="space-y-3">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button icon={<Globe className="size-4" aria-hidden />} pending={pending} onClick={() => run(() => createDirectoryProfile(organizationId, professionalId))}>
        Crear perfil público (borrador)
      </Button>
    </div>
  );
}
