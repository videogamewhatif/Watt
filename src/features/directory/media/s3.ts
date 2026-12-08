import "server-only";
import { randomUUID } from "node:crypto";
import { CloudFrontClient, CreateInvalidationCommand } from "@aws-sdk/client-cloudfront";
import { CopyObjectCommand, DeleteObjectsCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { type MediaStore, PUBLIC_CACHE_CONTROL } from "./types";

/**
 * Amazon S3 (bucket privado, con «Block Public Access») + CloudFront con Origin
 * Access Control que solo puede leer «publico/*». Las credenciales salen de la
 * cadena estándar de AWS (variables AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY o el
 * rol de la función) y deben limitarse a este bucket y a esta distribución.
 */
export class S3MediaStore implements MediaStore {
  readonly kind = "s3" as const;
  private readonly s3: S3Client;
  private readonly cloudfront: CloudFrontClient | null;

  constructor(private readonly config: { bucket: string; region: string; distributionId: string | null }) {
    this.s3 = new S3Client({ region: config.region });
    // La API de CloudFront es global (us-east-1).
    this.cloudfront = config.distributionId ? new CloudFrontClient({ region: "us-east-1" }) : null;
  }

  private cacheControl(key: string) {
    return key.startsWith("publico/") ? PUBLIC_CACHE_CONTROL : "private, no-store";
  }

  async put(key: string, body: Uint8Array, contentType: string) {
    await this.s3.send(
      new PutObjectCommand({ Bucket: this.config.bucket, Key: key, Body: body, ContentType: contentType, CacheControl: this.cacheControl(key) }),
    );
  }

  async get(key: string) {
    try {
      const out = await this.s3.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }));
      if (!out.Body) return null;
      return { body: await out.Body.transformToByteArray(), contentType: out.ContentType ?? "application/octet-stream" };
    } catch (error) {
      if (error instanceof NoSuchKey) return null;
      throw error;
    }
  }

  async copy(fromKey: string, toKey: string) {
    // Las claves solo usan [a-z0-9/_.-]: no requieren codificación adicional.
    await this.s3.send(
      new CopyObjectCommand({
        Bucket: this.config.bucket,
        Key: toKey,
        CopySource: `${this.config.bucket}/${fromKey}`,
        MetadataDirective: "REPLACE",
        ContentType: "image/webp",
        CacheControl: this.cacheControl(toKey),
      }),
    );
  }

  async remove(keys: string[]) {
    for (let i = 0; i < keys.length; i += 1000) {
      const chunk = keys.slice(i, i + 1000);
      if (chunk.length === 0) continue;
      const out = await this.s3.send(
        new DeleteObjectsCommand({ Bucket: this.config.bucket, Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: true } }),
      );
      if (out.Errors?.length) throw new Error(`media_delete_failed:${out.Errors.length}`);
    }
  }

  async invalidate(keys: string[]) {
    if (!this.cloudfront || keys.length === 0) return;
    await this.cloudfront.send(
      new CreateInvalidationCommand({
        DistributionId: this.config.distributionId!,
        InvalidationBatch: { CallerReference: randomUUID(), Paths: { Quantity: keys.length, Items: keys.map((k) => `/${k}`) } },
      }),
    );
  }
}
