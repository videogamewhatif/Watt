#!/usr/bin/env node
// Genera un token para que el SERVIDOR del sitio público lea la API del directorio.
//   npm run directory:token            → token nuevo
//   npm run directory:token -- <token> → solo calcula el hash de un token existente
//
// El token en claro va en WATTALIS_DIRECTORY_TOKEN (esta app y el sitio público,
// solo del lado del servidor). En la base solo se guarda su SHA-256.
import { createHash, randomBytes } from "node:crypto";

const token = process.argv[2] ?? `wdt_${randomBytes(32).toString("base64url")}`;
if (!/^\S{32,}$/.test(token)) {
  console.error("El token debe tener al menos 32 caracteres y sin espacios.");
  process.exit(1);
}
const hash = createHash("sha256").update(token).digest("hex");

console.log(`
1) Variable de entorno (esta app y el servidor del sitio público; nunca con NEXT_PUBLIC_):

   WATTALIS_DIRECTORY_TOKEN=${token}

2) Registra su hash en la base (SQL Editor de Supabase o psql):

   insert into private.directory_api_tokens (token_hash, label)
   values ('${hash}', 'sitio público');

Para rotarlo: registra el nuevo, cambia la variable en ambos lados y revoca el anterior:

   update private.directory_api_tokens set revoked_at = now() where token_hash = '<hash anterior>';
`);
