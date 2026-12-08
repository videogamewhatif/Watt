import { listProfessionals } from "@/features/directory/api";

/**
 * Perfiles publicados del directorio (solo lectura, solo para el servidor del
 * sitio público). Requiere `Authorization: Bearer <WATTALIS_DIRECTORY_TOKEN>`.
 */
export async function GET(request: Request) {
  return listProfessionals(request);
}
