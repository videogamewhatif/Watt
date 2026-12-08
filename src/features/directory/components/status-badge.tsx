import { CircleCheck, CircleDashed, CircleOff } from "lucide-react";
import { type DirectoryStatus, STATUS_INFO } from "../catalog";

const ICON = { draft: CircleDashed, published: CircleCheck, withdrawn: CircleOff } as const;

/** Estado del perfil con texto e ícono, además de color. */
export function DirectoryStatusBadge({ status }: { status: DirectoryStatus }) {
  const Icon = ICON[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_INFO[status].badge}`}>
      <Icon className="size-3.5" aria-hidden />
      {STATUS_INFO[status].label}
    </span>
  );
}
