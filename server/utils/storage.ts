import fs from 'node:fs';
import path from 'node:path';
import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';

export type StorageFolder = 'projects' | 'kyc' | 'payments';

const UPLOADS_ROOT = path.resolve(process.cwd(), 'server', 'uploads');
const SAFE_FILENAME_RE = /^[a-f0-9-]+\.(jpg|jpeg|png|webp|pdf)$/i;

const FOLDER_DIRS: Record<StorageFolder, string> = {
  projects: UPLOADS_ROOT,
  kyc: path.resolve(UPLOADS_ROOT, 'kyc'),
  payments: path.resolve(UPLOADS_ROOT, 'payments'),
};

let cachedClient: ContainerClient | null = null;
let cachedConnKey = '';
let containerReadyPromise: Promise<void> | null = null;

function getAzureConfig(): { connectionString: string; containerName: string } | null {
  const connectionString = (process.env.AZURE_STORAGE_CONNECTION_STRING || '').trim();
  if (!connectionString) return null;
  const containerName =
    (process.env.AZURE_STORAGE_CONTAINER_NAME || 'dealkarta-uploads').trim().toLowerCase() ||
    'dealkarta-uploads';
  return { connectionString, containerName };
}

export function isAzureStorageConfigured(): boolean {
  return Boolean(getAzureConfig());
}

export function getStorageMode(): 'azure-blob' | 'local-disk' {
  return isAzureStorageConfigured() ? 'azure-blob' : 'local-disk';
}

function getContainerClient(): ContainerClient | null {
  const cfg = getAzureConfig();
  if (!cfg) return null;
  const key = `${cfg.connectionString}|${cfg.containerName}`;
  if (!cachedClient || cachedConnKey !== key) {
    const serviceClient = BlobServiceClient.fromConnectionString(cfg.connectionString);
    cachedClient = serviceClient.getContainerClient(cfg.containerName);
    cachedConnKey = key;
    containerReadyPromise = null;
  }
  return cachedClient;
}

async function ensurePrivateContainer(client: ContainerClient): Promise<void> {
  if (!containerReadyPromise) {
    // Omitting `access` keeps the container strictly private (no anonymous public access).
    containerReadyPromise = client
      .createIfNotExists()
      .then(() => undefined)
      .catch((err) => {
        containerReadyPromise = null;
        throw err;
      });
  }
  await containerReadyPromise;
}

function assertSafeFilename(filename: string): string {
  if (!SAFE_FILENAME_RE.test(filename)) {
    throw new Error('Invalid file identifier.');
  }
  return filename;
}

function resolveLocalPath(folder: StorageFolder, filename: string): string {
  const dir = FOLDER_DIRS[folder];
  const resolved = path.resolve(dir, filename);
  if (!resolved.startsWith(dir + path.sep)) {
    throw new Error('Invalid upload destination.');
  }
  return resolved;
}

function toBlobName(folder: StorageFolder, filename: string): string {
  return `${folder}/${filename}`;
}

export async function storeUploadedFile(
  folder: StorageFolder,
  filename: string,
  buffer: Buffer,
  contentType: string
): Promise<'azure-blob' | 'local-disk'> {
  const safeName = assertSafeFilename(filename);
  const client = getContainerClient();

  if (client) {
    try {
      await ensurePrivateContainer(client);
      const blobClient = client.getBlockBlobClient(toBlobName(folder, safeName));
      await blobClient.uploadData(buffer, {
        blobHTTPHeaders: {
          blobContentType: contentType,
          blobCacheControl:
            folder === 'projects' ? 'public, max-age=86400' : 'private, no-store',
        },
      });
      return 'azure-blob';
    } catch (err) {
      console.error('[DealKarta Storage] Azure Blob upload failed:', err);
      throw new Error('Failed to store uploaded file. Please try again.', { cause: err });
    }
  }

  const dir = FOLDER_DIRS[folder];
  fs.mkdirSync(dir, { recursive: true });
  const resolvedPath = resolveLocalPath(folder, safeName);
  fs.writeFileSync(resolvedPath, buffer);
  return 'local-disk';
}

export async function uploadedFileExists(
  folder: StorageFolder,
  filename: string
): Promise<boolean> {
  if (!SAFE_FILENAME_RE.test(filename)) return false;
  const client = getContainerClient();

  if (client) {
    try {
      await ensurePrivateContainer(client);
      const blobClient = client.getBlobClient(toBlobName(folder, filename));
      if (await blobClient.exists()) return true;
    } catch (err) {
      console.error('[DealKarta Storage] Azure Blob existence check failed:', err);
      throw new Error('Storage temporarily unavailable. Please try again.', { cause: err });
    }
  }

  const localPath = resolveLocalPath(folder, filename);
  return fs.existsSync(localPath);
}

export async function readUploadedFile(
  folder: StorageFolder,
  filename: string
): Promise<{ buffer: Buffer; contentType?: string } | null> {
  if (!SAFE_FILENAME_RE.test(filename)) return null;
  const client = getContainerClient();

  if (client) {
    try {
      await ensurePrivateContainer(client);
      const blobClient = client.getBlobClient(toBlobName(folder, filename));
      if (await blobClient.exists()) {
        const buffer = await blobClient.downloadToBuffer();
        const props = await blobClient.getProperties().catch(() => null);
        return { buffer, contentType: props?.contentType };
      }
    } catch (err) {
      console.error('[DealKarta Storage] Azure Blob download failed:', err);
      throw new Error('Storage temporarily unavailable. Please try again.', { cause: err });
    }
  }

  const localPath = resolveLocalPath(folder, filename);
  if (fs.existsSync(localPath)) {
    return { buffer: fs.readFileSync(localPath) };
  }
  return null;
}

export async function verifyAzureConnection(): Promise<{
  configured: boolean;
  reachable: boolean;
  container_exists: boolean;
}> {
  const client = getContainerClient();
  if (!client) {
    return { configured: false, reachable: false, container_exists: false };
  }
  try {
    const exists = await client.exists();
    return { configured: true, reachable: true, container_exists: exists };
  } catch (err) {
    console.error('[DealKarta Storage] Azure Blob connectivity check failed:', err);
    return { configured: true, reachable: false, container_exists: false };
  }
}
