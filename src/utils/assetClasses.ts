import { BinaryReader, WireType } from '@bufbuild/protobuf/wire';
import type { PClient, PSecurity } from '../types/portfolioModel';

export const FULL_WEIGHT = 10_000;

interface RawClassification {
  id: string;
  parentId: string | null;
  name: string;
  color: string;
  rank: number;
  assignments: { securityUuid: string; weight: number }[];
}

interface RawTaxonomy {
  id: string;
  name: string;
  classifications: RawClassification[];
}

function parseAssignment(reader: BinaryReader) {
  const out = { securityUuid: '', weight: FULL_WEIGHT };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.LengthDelimited) {
      out.securityUuid = reader.string();
    } else if (no === 2 && wireType === WireType.Varint) {
      out.weight = reader.int32();
    } else {
      reader.skip(wireType);
    }
  }
  return out;
}

const MAX_TAXONOMIES = 64;
const MAX_CLASSIFICATIONS = 10_000;
const MAX_ASSIGNMENTS = 50_000;

const SAFE_HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SAFE_FUNC_COLOR =
  /^(?:rgb|hsl)a?\(\s*\d{1,3}%?(?:\s*,\s*\d{1,3}%?){2}(?:\s*,\s*(?:0|1|0?\.\d+|\d{1,3}%))?\s*\)$/;

function sanitizeCssColor(raw: string): string {
  const trimmed = raw.trim();
  if (SAFE_HEX_COLOR.test(trimmed) || SAFE_FUNC_COLOR.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function parseClassification(reader: BinaryReader): RawClassification {
  const out: RawClassification = {
    id: '',
    parentId: null,
    name: '',
    color: '',
    rank: 0,
    assignments: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.LengthDelimited) out.id = reader.string();
    else if (no === 2 && wireType === WireType.LengthDelimited) {
      out.parentId = reader.string() || null;
    } else if (no === 3 && wireType === WireType.LengthDelimited) out.name = reader.string();
    else if (no === 5 && wireType === WireType.LengthDelimited) {
      out.color = sanitizeCssColor(reader.string());
    } else if (no === 7 && wireType === WireType.Varint) out.rank = reader.int32();
    else if (
      no === 9 &&
      wireType === WireType.LengthDelimited &&
      out.assignments.length < MAX_ASSIGNMENTS
    ) {
      out.assignments.push(parseAssignment(new BinaryReader(reader.bytes())));
    } else reader.skip(wireType);
  }
  return out;
}

function parseTaxonomy(reader: BinaryReader): RawTaxonomy {
  const out: RawTaxonomy = { id: '', name: '', classifications: [] };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.LengthDelimited) out.id = reader.string();
    else if (no === 2 && wireType === WireType.LengthDelimited) out.name = reader.string();
    else if (
      no === 5 &&
      wireType === WireType.LengthDelimited &&
      out.classifications.length < MAX_CLASSIFICATIONS
    ) {
      out.classifications.push(parseClassification(new BinaryReader(reader.bytes())));
    } else reader.skip(wireType);
  }
  return out;
}

function readTaxonomies(client: PClient): RawTaxonomy[] {
  const result: RawTaxonomy[] = [];
  for (const field of client.unknownFields) {
    if (result.length >= MAX_TAXONOMIES) break;
    if (field.no !== 8 || field.wireType !== WireType.LengthDelimited) continue;
    try {
      const payload = new BinaryReader(field.data).bytes();
      result.push(parseTaxonomy(new BinaryReader(payload)));
    } catch {
    }
  }
  return result;
}

function pickAssetTaxonomy(taxonomies: RawTaxonomy[]): RawTaxonomy | null {
  const score = (tax: RawTaxonomy) => {
    let value = 0;
    if (/asset/i.test(tax.id)) value += 3;
    if (/asset|vermögen|vermoegen|anlageklass|klasse|class/i.test(tax.name)) value += 2;
    return value;
  };
  let best: RawTaxonomy | null = null;
  let bestScore = 0;
  for (const tax of taxonomies) {
    const s = score(tax);
    if (s > bestScore) {
      best = tax;
      bestScore = s;
    }
  }
  return best;
}

export type EstimatedKind =
  | 'stocks'
  | 'funds'
  | 'bonds'
  | 'commodities'
  | 'crypto';

function estimateKind(security: PSecurity): EstimatedKind {
  const text = `${security.name} ${security.tickerSymbol ?? ''}`.toLowerCase();
  if (/bitcoin|ethereum|crypto|krypto|\bbtc\b|\beth\b/.test(text)) return 'crypto';
  if (/\bgold\b|silber|silver|rohstoff|commodit|platin|palladium/.test(text)) return 'commodities';
  if (/anleihe|\bbond|treasur|rentenfonds|\brenten|bund\b|gilt\b/.test(text)) return 'bonds';
  if (/\betf\b|\betc\b|ucits|\bfund\b|fonds|index|msci|ftse|stoxx|s&p/.test(text)) return 'funds';
  return 'stocks';
}

export interface AssetClassShare {
  key: string;
  name: string;
  color: string | null;
  weight: number;
}

export interface AssetClassifier {
  source: 'taxonomy' | 'estimated';
  taxonomyName: string | null;
  classesOf: (security: PSecurity) => AssetClassShare[];
}

export const UNASSIGNED_KEY = '__unassigned__';

export function buildAssetClassifier(
  client: PClient,
  labels: {
    estimated: (kind: EstimatedKind) => string;
    unassigned: string;
  },
): AssetClassifier {
  const taxonomy = pickAssetTaxonomy(readTaxonomies(client));

  if (!taxonomy) {
    return {
      source: 'estimated',
      taxonomyName: null,
      classesOf: (security) => {
        const kind = estimateKind(security);
        return [
          {
            key: `est:${kind}`,
            name: labels.estimated(kind),
            color: null,
            weight: FULL_WEIGHT,
          },
        ];
      },
    };
  }

  const byId = new Map(taxonomy.classifications.map((c) => [c.id, c]));
  const root = taxonomy.classifications.find((c) => !c.parentId) ?? null;

  const topLevel = (id: string): RawClassification | null => {
    let current = byId.get(id) ?? null;
    const seen = new Set<string>();
    let guard = 0;
    while (current && guard < 50 && !seen.has(current.id)) {
      seen.add(current.id);
      if (!current.parentId || current.parentId === root?.id) {
        return current === root ? null : current;
      }
      current = byId.get(current.parentId) ?? null;
      guard += 1;
    }
    return null;
  };

  const perSecurity = new Map<string, Map<string, number>>();
  for (const classification of taxonomy.classifications) {
    const top = topLevel(classification.id);
    if (!top) continue;
    for (const assignment of classification.assignments) {
      let weights = perSecurity.get(assignment.securityUuid);
      if (!weights) {
        weights = new Map();
        perSecurity.set(assignment.securityUuid, weights);
      }
      weights.set(top.id, (weights.get(top.id) ?? 0) + assignment.weight);
    }
  }

  return {
    source: 'taxonomy',
    taxonomyName: taxonomy.name || null,
    classesOf: (security) => {
      const weights = perSecurity.get(security.uuid);
      const shares: AssetClassShare[] = [];
      let assigned = 0;
      if (weights) {
        for (const [id, weight] of weights) {
          const cls = byId.get(id);
          if (!cls || weight <= 0) continue;
          assigned += weight;
          shares.push({
            key: id,
            name: cls.name,
            color: cls.color || null,
            weight: Math.min(weight, FULL_WEIGHT),
          });
        }
      }
      if (assigned < FULL_WEIGHT) {
        shares.push({
          key: UNASSIGNED_KEY,
          name: labels.unassigned,
          color: null,
          weight: FULL_WEIGHT - assigned,
        });
      }
      return shares;
    },
  };
}

export interface GroupableRow {
  security: PSecurity;
  sharesNano: bigint;
  valueHecto: bigint | null;
  costHecto: bigint | null;
  gainHecto: bigint | null;
}

export interface GroupLine<T extends GroupableRow> {
  row: T;
  weight: number;
  sharesNano: bigint;
  valueHecto: bigint | null;
  costHecto: bigint | null;
  gainHecto: bigint | null;
}

export interface AssetGroup<T extends GroupableRow> {
  key: string;
  name: string;
  color: string | null;
  lines: GroupLine<T>[];
  valueHecto: bigint | null;
  costHecto: bigint | null;
  gainHecto: bigint | null;
  gainPercent: number | null;
}

const scale = (value: bigint | null, weight: number): bigint | null =>
  value === null ? null : (value * BigInt(weight)) / BigInt(FULL_WEIGHT);

export function groupByAssetClass<T extends GroupableRow>(
  rows: readonly T[],
  classifier: AssetClassifier,
): AssetGroup<T>[] {
  const groups = new Map<string, AssetGroup<T>>();

  for (const row of rows) {
    for (const share of classifier.classesOf(row.security)) {
      let group = groups.get(share.key);
      if (!group) {
        group = {
          key: share.key,
          name: share.name,
          color: share.color,
          lines: [],
          valueHecto: null,
          costHecto: null,
          gainHecto: null,
          gainPercent: null,
        };
        groups.set(share.key, group);
      }
      group.lines.push({
        row,
        weight: share.weight,
        sharesNano: scale(row.sharesNano, share.weight) ?? 0n,
        valueHecto: scale(row.valueHecto, share.weight),
        costHecto: scale(row.costHecto, share.weight),
        gainHecto: scale(row.gainHecto, share.weight),
      });
    }
  }

  for (const group of groups.values()) {
    let hasValue = false;
    let totalValue = 0n;
    let coveredCost = 0n;
    for (const line of group.lines) {
      if (line.valueHecto !== null) {
        hasValue = true;
        totalValue += line.valueHecto;
      }
      if (line.costHecto !== null) {
        group.costHecto = (group.costHecto ?? 0n) + line.costHecto;
      }
      if (line.gainHecto !== null && line.costHecto !== null) {
        group.gainHecto = (group.gainHecto ?? 0n) + line.gainHecto;
        coveredCost += line.costHecto;
      }
    }
    group.valueHecto = hasValue ? totalValue : null;
    group.gainPercent =
      group.gainHecto !== null && coveredCost > 0n
        ? Number((group.gainHecto * 10_000n) / coveredCost) / 100
        : null;
  }

  return [...groups.values()];
}
