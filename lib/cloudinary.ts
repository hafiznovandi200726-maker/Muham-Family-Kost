import "server-only";
import { v2 as cloudinary } from "cloudinary";

type CloudinaryConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
};

function readCloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (cloudName && apiKey && apiSecret) {
    return { cloudName, apiKey, apiSecret };
  }

  const url = process.env.CLOUDINARY_URL?.trim();
  if (url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "cloudinary:" && parsed.username && parsed.password && parsed.hostname) {
        return {
          cloudName: parsed.hostname,
          apiKey: decodeURIComponent(parsed.username),
          apiSecret: decodeURIComponent(parsed.password),
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function hasCloudinary(): boolean {
  return readCloudinaryConfig() !== null;
}

function configuredCloudinary() {
  const cfg = readCloudinaryConfig();
  if (!cfg) {
    throw new Error("Konfigurasi Cloudinary belum diisi.");
  }
  cloudinary.config({
    cloud_name: cfg.cloudName,
    api_key: cfg.apiKey,
    api_secret: cfg.apiSecret,
    secure: true,
  });
  return cloudinary;
}

export async function uploadToCloudinary(
  buffer: Buffer,
  opts: {
    folder: string;
    publicId: string;
    mime: string;
    overwrite?: boolean;
  },
): Promise<{ url: string; publicId: string }> {
  const sdk = configuredCloudinary();
  const resourceType = opts.mime === "application/pdf" ? "raw" : "image";

  return new Promise((resolve, reject) => {
    const stream = sdk.uploader.upload_stream(
      {
        folder: opts.folder,
        public_id: opts.publicId,
        resource_type: resourceType,
        overwrite: Boolean(opts.overwrite),
        invalidate: Boolean(opts.overwrite),
      },
      (error, result) => {
        if (error || !result?.secure_url) {
          reject(
            error instanceof Error
              ? error
              : new Error("Gagal mengunggah berkas ke Cloudinary."),
          );
          return;
        }
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
        });
      },
    );
    stream.end(buffer);
  });
}
