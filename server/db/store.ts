import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Models } from '../models/schemas.js';
import { buildSeedState, type DbState } from './seedData.js';

export type PersistenceMode = 'mongodb' | 'local-json';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const DATA_FILE = path.join(DATA_DIR, 'dealkarta_db.json');
const LEGACY_DATA_FILE = path.join(DATA_DIR, 'propnexa_db.json');

let state: DbState = buildSeedState();
let activeMode: PersistenceMode = 'local-json';

const MODEL_MAP: Record<keyof DbState, any> = {
  users: Models.User,
  roles: Models.Role,
  user_roles: Models.UserRole,
  partner_profiles: Models.PartnerProfile,
  agencies: Models.Agency,
  agency_members: Models.AgencyMember,
  builders: Models.Builder,
  builder_members: Models.BuilderMember,
  projects: Models.Project,
  plot_units: Models.PlotUnit,
  tower_units: Models.TowerUnit,
  project_documents: Models.ProjectDocument,
  project_media: Models.ProjectMedia,
  inventory_snapshots: Models.InventorySnapshot,
  builder_agreements: Models.BuilderAgreement,
  commission_mandates: Models.CommissionMandate,
  mandate_versions: Models.MandateVersion,
  customers: Models.Customer,
  customer_consents: Models.CustomerConsent,
  leads: Models.Lead,
  lead_events: Models.LeadEvent,
  duplicate_cases: Models.DuplicateCase,
  site_visits: Models.SiteVisit,
  bookings: Models.Booking,
  booking_consent_requests: Models.BookingConsentRequest,
  booking_milestones: Models.BookingMilestone,
  commission_records: Models.CommissionRecord,
  builder_commission_statements: Models.BuilderStatement,
  builder_receipts: Models.BuilderReceipt,
  partner_payables: Models.PartnerPayable,
  payout_batches: Models.PayoutBatch,
  payout_transactions: Models.PayoutTransaction,
  commission_adjustments: Models.CommissionAdjustment,
  support_tickets: Models.SupportTicket,
  notifications: Models.Notification,
  audit_logs: Models.AuditLog,
  platform_settings: Models.PlatformSetting,
  registration_otps: Models.RegistrationOtp,
  builder_managers: Models.BuilderManager,
  project_change_requests: Models.ProjectChangeRequest,
};

function normalizeDoc(doc: any): any {
  if (!doc || typeof doc !== 'object') return doc;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(doc)) {
    if (v && typeof v === 'object' && '_bsontype' in v && (v as { _bsontype?: string })._bsontype === 'Decimal128') {
      out[k] = v.toString();
    } else if (v instanceof Date) {
      out[k] = v.toISOString();
    } else {
      out[k] = v;
    }
  }
  return out;
}

function ensureLocalDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function writeLocalAtomic(nextState: DbState): void {
  ensureLocalDir();
  const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(nextState, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
}

function loadLocal(): DbState | null {
  try {
    const sourceFile = fs.existsSync(DATA_FILE)
      ? DATA_FILE
      : fs.existsSync(LEGACY_DATA_FILE)
      ? LEGACY_DATA_FILE
      : null;
    if (!sourceFile) return null;
    const raw = fs.readFileSync(sourceFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DbState>;
    const seed = buildSeedState();
    const merged: Record<string, any[]> = {};
    for (const key of Object.keys(MODEL_MAP) as Array<keyof DbState>) {
      merged[key] = Array.isArray(parsed[key]) ? (parsed[key] as any[]) : seed[key];
    }
    return merged as unknown as DbState;
  } catch {
    return null;
  }
}

async function reconcilePendingBuilders(): Promise<void> {
  const dirty = new Set<keyof DbState>();
  const pendingBuilderIds = new Set(
    state.builders
      .filter((b) => b.verification_status !== 'VERIFIED')
      .map((b) => b.builder_id)
  );
  if (pendingBuilderIds.size === 0) return;

  const affectedProjectIds = new Set<string>();
  for (const proj of state.projects) {
    if (pendingBuilderIds.has(proj.builder_id) && !proj.approved_by) {
      if (proj.status === 'ACTIVE') {
        proj.status = 'PENDING_APPROVAL';
        dirty.add('projects');
      }
      affectedProjectIds.add(proj.project_id);
    }
  }

  if (affectedProjectIds.size > 0) {
    for (const tu of state.tower_units || []) {
      if (affectedProjectIds.has(tu.project_id) && tu.status !== 'AVAILABLE') {
        tu.status = 'AVAILABLE';
        dirty.add('tower_units');
      }
    }
    for (const pl of state.plot_units || []) {
      if (affectedProjectIds.has(pl.project_id) && pl.status !== 'AVAILABLE') {
        pl.status = 'AVAILABLE';
        dirty.add('plot_units');
      }
    }
  }

  if (dirty.size > 0) {
    await saveCollections(...Array.from(dirty));
  }
}

export async function initStore(): Promise<PersistenceMode> {
  if (env.mongodbUri) {
    try {
      await mongoose.connect(env.mongodbUri, { serverSelectionTimeoutMS: 4500 });
      activeMode = 'mongodb';
      const userCount = await Models.User.countDocuments();
      if (userCount === 0) {
        state = buildSeedState();
        await flushAllToMongo();
      } else {
        await hydrateFromMongo();
      }
      await reconcilePendingBuilders();
      return activeMode;
    } catch (err) {
      console.warn(
        '[DealKarta DB] MongoDB connection unavailable, using local JSON persistence fallback.',
        err instanceof Error ? err.message : ''
      );
    }
  }

  activeMode = 'local-json';
  const existing = loadLocal();
  if (existing) {
    state = existing;
  } else {
    state = buildSeedState();
    writeLocalAtomic(state);
  }
  await reconcilePendingBuilders();
  return activeMode;
}

async function hydrateFromMongo(): Promise<void> {
  const fresh = {} as Record<string, any[]>;
  for (const key of Object.keys(MODEL_MAP) as Array<keyof DbState>) {
    const docs = await MODEL_MAP[key].find({}).lean();
    fresh[key] = docs.map(normalizeDoc);
  }
  state = fresh as unknown as DbState;
}

async function flushAllToMongo(): Promise<void> {
  for (const key of Object.keys(MODEL_MAP) as Array<keyof DbState>) {
    const Model = MODEL_MAP[key];
    const items = state[key];
    await Model.deleteMany({});
    if (items.length > 0) {
      await Model.insertMany(items, { ordered: false }).catch(() => {});
    }
  }
}

export async function resetAndSeedStore(): Promise<void> {
  state = buildSeedState();
  if (activeMode === 'mongodb') {
    await flushAllToMongo();
  } else {
    writeLocalAtomic(state);
  }
}

export function getDb(): DbState {
  return state;
}

export function getPersistenceMode(): PersistenceMode {
  return activeMode;
}

export async function saveCollections(...collections: Array<keyof DbState>): Promise<void> {
  if (activeMode === 'mongodb') {
    for (const key of collections) {
      const Model = MODEL_MAP[key];
      const docs = state[key];
      const ops = docs.map((doc) => ({
        replaceOne: {
          filter: { _id: doc._id },
          replacement: doc,
          upsert: true,
        },
      }));
      if (ops.length > 0) {
        await Model.bulkWrite(ops, { ordered: false });
      }
    }
    return;
  }
  writeLocalAtomic(state);
}

export async function appendDoc<K extends keyof DbState>(
  collection: K,
  doc: Record<string, any>
): Promise<Record<string, any>> {
  state[collection].push(doc);
  if (activeMode === 'mongodb') {
    await MODEL_MAP[collection].create(doc);
  } else {
    writeLocalAtomic(state);
  }
  return doc;
}

export async function updateDoc<K extends keyof DbState>(
  collection: K,
  matchFn: (doc: Record<string, any>) => boolean,
  updater: (doc: Record<string, any>) => Record<string, any>
): Promise<Record<string, any> | null> {
  const idx = state[collection].findIndex(matchFn);
  if (idx === -1) return null;
  const updated = updater({ ...state[collection][idx] });
  state[collection][idx] = updated;
  if (activeMode === 'mongodb') {
    await MODEL_MAP[collection].replaceOne({ _id: updated._id }, updated, { upsert: true });
  } else {
    writeLocalAtomic(state);
  }
  return updated;
}

export async function removeDoc<K extends keyof DbState>(
  collection: K,
  matchFn: (doc: Record<string, any>) => boolean
): Promise<Record<string, any> | null> {
  const idx = state[collection].findIndex(matchFn);
  if (idx === -1) return null;
  const [removed] = state[collection].splice(idx, 1);
  if (activeMode === 'mongodb') {
    await MODEL_MAP[collection].deleteOne({ _id: removed._id });
  } else {
    writeLocalAtomic(state);
  }
  return removed;
}
