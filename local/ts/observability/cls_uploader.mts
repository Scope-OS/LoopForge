import { createRequire } from 'node:module';

const MAX_FIELD_LENGTH = 32 * 1024;

interface ClsLogRecord {
  ts?: number | string;
  [key: string]: unknown;
}

interface ClsPayload {
  endpoint?: string;
  topicId?: string;
  secretId?: string;
  secretKey?: string;
  secretToken?: string;
  serviceName?: string;
  records?: ClsLogRecord[];
}

interface ClsLogItemInstance {
  pushBack(content: unknown): void;
  setTime(seconds: number): void;
}

interface ClsLogGroupInstance {
  setFilename(name: string): void;
  addLogs(item: ClsLogItemInstance): void;
}

interface ClsClientInstance {
  PutLogs(request: unknown): Promise<unknown>;
}

interface ClsSdkModule {
  AsyncClient: new (opts: {
    endpoint: string;
    secretId: string;
    secretKey: string;
    secretToken: string;
    sourceIp: string;
    retry_times: number;
  }) => ClsClientInstance;
  LogItem: new () => ClsLogItemInstance;
  Content: new (key: string, value: string) => unknown;
  LogGroup: new () => ClsLogGroupInstance;
  PutLogsRequest: new (topicId: string, logGroup: ClsLogGroupInstance) => unknown;
}

function truncate(value: string): string {
  if (value.length <= MAX_FIELD_LENGTH) {
    return value;
  }
  return `${value.slice(0, MAX_FIELD_LENGTH)}...[truncated]`;
}

function stringifyValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return truncate(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return truncate(JSON.stringify(value));
  } catch {
    return truncate(String(value));
  }
}

function timestampSeconds(record: ClsLogRecord | null | undefined): number {
  const raw = Number(record?.ts);
  if (!Number.isFinite(raw) || raw <= 0) {
    return Math.floor(Date.now() / 1000);
  }
  return raw > 1_000_000_000_000 ? Math.floor(raw / 1000) : Math.floor(raw);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main(): Promise<void> {
  const sdkPath = process.argv[2];
  if (!sdkPath) {
    process.exitCode = 2;
    process.stderr.write('missing sdk path\n');
    return;
  }

  const require = createRequire(import.meta.url);
  const { AsyncClient, LogItem, Content, LogGroup, PutLogsRequest } = require(sdkPath) as ClsSdkModule;

  const raw = await readStdin();
  const payload = JSON.parse(raw || '{}') as ClsPayload;
  const records = Array.isArray(payload.records) ? payload.records : [];
  if (!payload.endpoint || !payload.topicId || !payload.secretId || !payload.secretKey || records.length === 0) {
    process.exitCode = 0;
    return;
  }

  const client = new AsyncClient({
    endpoint: payload.endpoint,
    secretId: payload.secretId,
    secretKey: payload.secretKey,
    secretToken: payload.secretToken || '',
    sourceIp: '127.0.0.1',
    retry_times: 3,
  });

  const logGroup = new LogGroup();
  logGroup.setFilename(payload.serviceName || 'agent-observability');

  for (const record of records) {
    const item = new LogItem();
    const merged: Record<string, unknown> = {
      service_name: payload.serviceName || 'agent-observability',
      ...record,
    };
    for (const [key, value] of Object.entries(merged)) {
      item.pushBack(new Content(key, stringifyValue(value)));
    }
    item.setTime(timestampSeconds(record));
    logGroup.addLogs(item);
  }

  const request = new PutLogsRequest(payload.topicId, logGroup);
  await client.PutLogs(request);
}

main().catch((error: unknown) => {
  process.exitCode = 1;
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
});
