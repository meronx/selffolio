import { BinaryReader, BinaryWriter, WireType } from '@bufbuild/protobuf/wire';
import {
  PInvestmentPlanType,
  PTransactionType,
  PTransactionUnitType,
  type PAccount,
  type PAnyValue,
  type PClient,
  type PInvestmentPlan,
  type PDecimalValue,
  type PFullHistoricalPrice,
  type PHistoricalPrice,
  type PKeyValue,
  type PMap,
  type PPortfolio,
  type PSecurity,
  type PSecurityEvent,
  type PTimestamp,
  type PTransaction,
  type PTransactionUnit,
  type PWatchlist,
  type UnknownProtoField,
} from '../types/portfolioModel';

function pushUnknown(
  reader: BinaryReader,
  no: number,
  wireType: WireType,
  target: UnknownProtoField[],
): void {
  const skipped = reader.skip(wireType, no);
  target.push({
    no,
    wireType,
    data: skipped.slice(),
  });
}

function writeUnknownFields(
  writer: BinaryWriter,
  fields: readonly UnknownProtoField[],
): void {
  for (const field of fields) {
    writer.tag(field.no, field.wireType).raw(field.data);
  }
}

function decodeLengthDelimited<T>(
  reader: BinaryReader,
  decodeFn: (subReader: BinaryReader) => T,
): T {
  const bytes = reader.bytes();
  return decodeFn(new BinaryReader(bytes));
}

function writeLengthDelimited<T>(
  writer: BinaryWriter,
  fieldNo: number,
  value: T,
  encodeFn: (subWriter: BinaryWriter, item: T) => void,
): void {
  writer.tag(fieldNo, WireType.LengthDelimited).fork();
  encodeFn(writer, value);
  writer.join();
}

function decodeTimestamp(reader: BinaryReader): PTimestamp {
  const msg: PTimestamp = {
    seconds: 0n,
    nanos: 0,
    unknownFields: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.Varint) {
      msg.seconds = BigInt(reader.int64());
    } else if (no === 2 && wireType === WireType.Varint) {
      msg.nanos = reader.int32();
    } else {
      pushUnknown(reader, no, wireType, msg.unknownFields);
    }
  }
  return msg;
}

function encodeTimestamp(writer: BinaryWriter, msg: PTimestamp): void {
  if (msg.seconds !== 0n) {
    writer.tag(1, WireType.Varint).int64(msg.seconds);
  }
  if (msg.nanos !== 0) {
    writer.tag(2, WireType.Varint).int32(msg.nanos);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeDecimalValue(reader: BinaryReader): PDecimalValue {
  const msg: PDecimalValue = {
    scale: 0,
    precision: 0,
    value: new Uint8Array(0),
    unknownFields: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.Varint) {
      msg.scale = reader.int32();
    } else if (no === 2 && wireType === WireType.Varint) {
      msg.precision = reader.int32();
    } else if (no === 3 && wireType === WireType.LengthDelimited) {
      msg.value = reader.bytes().slice();
    } else {
      pushUnknown(reader, no, wireType, msg.unknownFields);
    }
  }
  return msg;
}

function encodeDecimalValue(writer: BinaryWriter, msg: PDecimalValue): void {
  if (msg.scale !== 0) {
    writer.tag(1, WireType.Varint).int32(msg.scale);
  }
  if (msg.precision !== 0) {
    writer.tag(2, WireType.Varint).int32(msg.precision);
  }
  if (msg.value.byteLength > 0) {
    writer.tag(3, WireType.LengthDelimited).bytes(msg.value);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

const MAX_ANY_VALUE_DEPTH = 32;

function decodeMap(reader: BinaryReader, depth = 0): PMap {
  if (depth > MAX_ANY_VALUE_DEPTH) {
    throw new Error('Maximum nested map depth exceeded');
  }
  const msg: PMap = {
    entries: [],
    unknownFields: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.LengthDelimited) {
      msg.entries.push(
        decodeLengthDelimited(reader, (sub) => decodeKeyValue(sub, depth + 1)),
      );
    } else {
      pushUnknown(reader, no, wireType, msg.unknownFields);
    }
  }
  return msg;
}

function encodeMap(writer: BinaryWriter, msg: PMap): void {
  for (const entry of msg.entries) {
    writeLengthDelimited(writer, 1, entry, encodeKeyValue);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeAnyValue(reader: BinaryReader, depth = 0): PAnyValue {
  if (depth > MAX_ANY_VALUE_DEPTH) {
    throw new Error('Maximum nested map depth exceeded');
  }
  const msg: PAnyValue = {
    kind: { case: 'none' },
    unknownFields: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.LengthDelimited) {
      msg.kind = { case: 'string', value: reader.string() };
    } else if (no === 2 && wireType === WireType.Varint) {
      msg.kind = { case: 'int32', value: reader.int32() };
    } else if (no === 3 && wireType === WireType.Varint) {
      msg.kind = { case: 'int64', value: BigInt(reader.int64()) };
    } else if (no === 4 && wireType === WireType.Bit64) {
      msg.kind = { case: 'double', value: reader.double() };
    } else if (no === 5 && wireType === WireType.Varint) {
      msg.kind = { case: 'boolean', value: reader.bool() };
    } else if (no === 6 && wireType === WireType.LengthDelimited) {
      msg.kind = {
        case: 'map',
        value: decodeLengthDelimited(reader, (sub) => decodeMap(sub, depth + 1)),
      };
    } else {
      pushUnknown(reader, no, wireType, msg.unknownFields);
    }
  }
  return msg;
}

function encodeAnyValue(writer: BinaryWriter, msg: PAnyValue): void {
  switch (msg.kind.case) {
    case 'string':
      writer.tag(1, WireType.LengthDelimited).string(msg.kind.value);
      break;
    case 'int32':
      writer.tag(2, WireType.Varint).int32(msg.kind.value);
      break;
    case 'int64':
      writer.tag(3, WireType.Varint).int64(msg.kind.value);
      break;
    case 'double':
      writer.tag(4, WireType.Bit64).double(msg.kind.value);
      break;
    case 'boolean':
      writer.tag(5, WireType.Varint).bool(msg.kind.value);
      break;
    case 'map':
      writeLengthDelimited(writer, 6, msg.kind.value, encodeMap);
      break;
    case 'none':
      break;
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeKeyValue(reader: BinaryReader, depth = 0): PKeyValue {
  if (depth > MAX_ANY_VALUE_DEPTH) {
    throw new Error('Maximum nested map depth exceeded');
  }
  const msg: PKeyValue = {
    key: '',
    value: null,
    unknownFields: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.LengthDelimited) {
      msg.key = reader.string();
    } else if (no === 2 && wireType === WireType.LengthDelimited) {
      msg.value = decodeLengthDelimited(reader, (sub) => decodeAnyValue(sub, depth + 1));
    } else {
      pushUnknown(reader, no, wireType, msg.unknownFields);
    }
  }
  return msg;
}

function encodeKeyValue(writer: BinaryWriter, msg: PKeyValue): void {
  if (msg.key !== '') {
    writer.tag(1, WireType.LengthDelimited).string(msg.key);
  }
  if (msg.value !== null) {
    writeLengthDelimited(writer, 2, msg.value, encodeAnyValue);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeHistoricalPrice(reader: BinaryReader): PHistoricalPrice {
  const msg: PHistoricalPrice = {
    date: 0n,
    close: 0n,
    unknownFields: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.Varint) {
      msg.date = BigInt(reader.int64());
    } else if (no === 2 && wireType === WireType.Varint) {
      msg.close = BigInt(reader.int64());
    } else {
      pushUnknown(reader, no, wireType, msg.unknownFields);
    }
  }
  return msg;
}

function encodeHistoricalPrice(writer: BinaryWriter, msg: PHistoricalPrice): void {
  if (msg.date !== 0n) {
    writer.tag(1, WireType.Varint).int64(msg.date);
  }
  if (msg.close !== 0n) {
    writer.tag(2, WireType.Varint).int64(msg.close);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeFullHistoricalPrice(reader: BinaryReader): PFullHistoricalPrice {
  const msg: PFullHistoricalPrice = {
    date: 0n,
    close: 0n,
    high: 0n,
    low: 0n,
    volume: 0n,
    unknownFields: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.Varint) {
      msg.date = BigInt(reader.int64());
    } else if (no === 2 && wireType === WireType.Varint) {
      msg.close = BigInt(reader.int64());
    } else if (no === 3 && wireType === WireType.Varint) {
      msg.high = BigInt(reader.int64());
    } else if (no === 4 && wireType === WireType.Varint) {
      msg.low = BigInt(reader.int64());
    } else if (no === 5 && wireType === WireType.Varint) {
      msg.volume = BigInt(reader.int64());
    } else {
      pushUnknown(reader, no, wireType, msg.unknownFields);
    }
  }
  return msg;
}

function encodeFullHistoricalPrice(
  writer: BinaryWriter,
  msg: PFullHistoricalPrice,
): void {
  if (msg.date !== 0n) writer.tag(1, WireType.Varint).int64(msg.date);
  if (msg.close !== 0n) writer.tag(2, WireType.Varint).int64(msg.close);
  if (msg.high !== 0n) writer.tag(3, WireType.Varint).int64(msg.high);
  if (msg.low !== 0n) writer.tag(4, WireType.Varint).int64(msg.low);
  if (msg.volume !== 0n) writer.tag(5, WireType.Varint).int64(msg.volume);
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeSecurityEvent(reader: BinaryReader): PSecurityEvent {
  const msg: PSecurityEvent = {
    date: 0n,
    type: 0,
    details: '',
    source: '',
    unknownFields: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.Varint) {
      msg.date = BigInt(reader.int64());
    } else if (no === 2 && wireType === WireType.Varint) {
      msg.type = reader.int32();
    } else if (no === 3 && wireType === WireType.LengthDelimited) {
      msg.details = reader.string();
    } else if (no === 4 && wireType === WireType.LengthDelimited) {
      msg.source = reader.string();
    } else {
      pushUnknown(reader, no, wireType, msg.unknownFields);
    }
  }
  return msg;
}

function encodeSecurityEvent(writer: BinaryWriter, msg: PSecurityEvent): void {
  if (msg.date !== 0n) writer.tag(1, WireType.Varint).int64(msg.date);
  if (msg.type !== 0) writer.tag(2, WireType.Varint).int32(msg.type);
  if (msg.details !== '') writer.tag(3, WireType.LengthDelimited).string(msg.details);
  if (msg.source !== '') writer.tag(4, WireType.LengthDelimited).string(msg.source);
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeSecurity(reader: BinaryReader): PSecurity {
  const msg: PSecurity = {
    uuid: '',
    onlineId: null,
    name: '',
    currencyCode: null,
    targetCurrencyCode: null,
    note: null,
    isin: null,
    tickerSymbol: null,
    wkn: null,
    calendar: null,
    feed: null,
    feedURL: null,
    prices: [],
    latest: null,
    latestFeed: null,
    latestFeedURL: null,
    attributes: [],
    events: [],
    properties: [],
    isRetired: false,
    updatedAt: null,
    unknownFields: [],
  };

  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    switch (no) {
      case 1:
        if (wireType === WireType.LengthDelimited) msg.uuid = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 2:
        if (wireType === WireType.LengthDelimited) msg.onlineId = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 3:
        if (wireType === WireType.LengthDelimited) msg.name = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 4:
        if (wireType === WireType.LengthDelimited) msg.currencyCode = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 5:
        if (wireType === WireType.LengthDelimited) msg.targetCurrencyCode = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 6:
        if (wireType === WireType.LengthDelimited) msg.note = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 7:
        if (wireType === WireType.LengthDelimited) msg.isin = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 8:
        if (wireType === WireType.LengthDelimited) msg.tickerSymbol = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 9:
        if (wireType === WireType.LengthDelimited) msg.wkn = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 10:
        if (wireType === WireType.LengthDelimited) msg.calendar = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 11:
        if (wireType === WireType.LengthDelimited) msg.feed = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 12:
        if (wireType === WireType.LengthDelimited) msg.feedURL = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 13:
        if (wireType === WireType.LengthDelimited) {
          msg.prices.push(decodeLengthDelimited(reader, decodeHistoricalPrice));
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 14:
        if (wireType === WireType.LengthDelimited) msg.latestFeed = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 15:
        if (wireType === WireType.LengthDelimited) msg.latestFeedURL = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 16:
        if (wireType === WireType.LengthDelimited) {
          msg.latest = decodeLengthDelimited(reader, decodeFullHistoricalPrice);
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 17:
        if (wireType === WireType.LengthDelimited) {
          msg.attributes.push(decodeLengthDelimited(reader, decodeKeyValue));
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 18:
        if (wireType === WireType.LengthDelimited) {
          msg.events.push(decodeLengthDelimited(reader, decodeSecurityEvent));
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 19:
        if (wireType === WireType.LengthDelimited) {
          msg.properties.push(decodeLengthDelimited(reader, decodeKeyValue));
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 20:
        if (wireType === WireType.Varint) msg.isRetired = reader.bool();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 21:
        if (wireType === WireType.LengthDelimited) {
          msg.updatedAt = decodeLengthDelimited(reader, decodeTimestamp);
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      default:
        pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
    }
  }

  return msg;
}

function encodeSecurity(writer: BinaryWriter, msg: PSecurity): void {
  if (msg.uuid !== '') writer.tag(1, WireType.LengthDelimited).string(msg.uuid);
  if (msg.onlineId !== null) writer.tag(2, WireType.LengthDelimited).string(msg.onlineId);
  if (msg.name !== '') writer.tag(3, WireType.LengthDelimited).string(msg.name);
  if (msg.currencyCode !== null) writer.tag(4, WireType.LengthDelimited).string(msg.currencyCode);
  if (msg.targetCurrencyCode !== null) writer.tag(5, WireType.LengthDelimited).string(msg.targetCurrencyCode);
  if (msg.note !== null) writer.tag(6, WireType.LengthDelimited).string(msg.note);
  if (msg.isin !== null) writer.tag(7, WireType.LengthDelimited).string(msg.isin);
  if (msg.tickerSymbol !== null) writer.tag(8, WireType.LengthDelimited).string(msg.tickerSymbol);
  if (msg.wkn !== null) writer.tag(9, WireType.LengthDelimited).string(msg.wkn);
  if (msg.calendar !== null) writer.tag(10, WireType.LengthDelimited).string(msg.calendar);
  if (msg.feed !== null) writer.tag(11, WireType.LengthDelimited).string(msg.feed);
  if (msg.feedURL !== null) writer.tag(12, WireType.LengthDelimited).string(msg.feedURL);
  for (const price of msg.prices) {
    writeLengthDelimited(writer, 13, price, encodeHistoricalPrice);
  }
  if (msg.latestFeed !== null) writer.tag(14, WireType.LengthDelimited).string(msg.latestFeed);
  if (msg.latestFeedURL !== null) writer.tag(15, WireType.LengthDelimited).string(msg.latestFeedURL);
  if (msg.latest !== null) {
    writeLengthDelimited(writer, 16, msg.latest, encodeFullHistoricalPrice);
  }
  for (const attr of msg.attributes) {
    writeLengthDelimited(writer, 17, attr, encodeKeyValue);
  }
  for (const evt of msg.events) {
    writeLengthDelimited(writer, 18, evt, encodeSecurityEvent);
  }
  for (const prop of msg.properties) {
    writeLengthDelimited(writer, 19, prop, encodeKeyValue);
  }
  if (msg.isRetired) writer.tag(20, WireType.Varint).bool(msg.isRetired);
  if (msg.updatedAt !== null) {
    writeLengthDelimited(writer, 21, msg.updatedAt, encodeTimestamp);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeAccount(reader: BinaryReader): PAccount {
  const msg: PAccount = {
    uuid: '',
    name: '',
    currencyCode: '',
    note: null,
    isRetired: false,
    attributes: [],
    updatedAt: null,
    unknownFields: [],
  };

  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    switch (no) {
      case 1:
        if (wireType === WireType.LengthDelimited) msg.uuid = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 2:
        if (wireType === WireType.LengthDelimited) msg.name = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 3:
        if (wireType === WireType.LengthDelimited) msg.currencyCode = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 4:
        if (wireType === WireType.LengthDelimited) msg.note = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 5:
        if (wireType === WireType.Varint) msg.isRetired = reader.bool();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 6:
        if (wireType === WireType.LengthDelimited) {
          msg.attributes.push(decodeLengthDelimited(reader, decodeKeyValue));
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 7:
        if (wireType === WireType.LengthDelimited) {
          msg.updatedAt = decodeLengthDelimited(reader, decodeTimestamp);
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      default:
        pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
    }
  }
  return msg;
}

function encodeAccount(writer: BinaryWriter, msg: PAccount): void {
  if (msg.uuid !== '') writer.tag(1, WireType.LengthDelimited).string(msg.uuid);
  if (msg.name !== '') writer.tag(2, WireType.LengthDelimited).string(msg.name);
  if (msg.currencyCode !== '') writer.tag(3, WireType.LengthDelimited).string(msg.currencyCode);
  if (msg.note !== null) writer.tag(4, WireType.LengthDelimited).string(msg.note);
  if (msg.isRetired) writer.tag(5, WireType.Varint).bool(msg.isRetired);
  for (const attr of msg.attributes) {
    writeLengthDelimited(writer, 6, attr, encodeKeyValue);
  }
  if (msg.updatedAt !== null) {
    writeLengthDelimited(writer, 7, msg.updatedAt, encodeTimestamp);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodePortfolio(reader: BinaryReader): PPortfolio {
  const msg: PPortfolio = {
    uuid: '',
    name: '',
    note: null,
    isRetired: false,
    referenceAccount: null,
    attributes: [],
    updatedAt: null,
    unknownFields: [],
  };

  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    switch (no) {
      case 1:
        if (wireType === WireType.LengthDelimited) msg.uuid = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 2:
        if (wireType === WireType.LengthDelimited) msg.name = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 3:
        if (wireType === WireType.LengthDelimited) msg.note = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 4:
        if (wireType === WireType.Varint) msg.isRetired = reader.bool();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 5:
        if (wireType === WireType.LengthDelimited) msg.referenceAccount = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 6:
        if (wireType === WireType.LengthDelimited) {
          msg.attributes.push(decodeLengthDelimited(reader, decodeKeyValue));
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 7:
        if (wireType === WireType.LengthDelimited) {
          msg.updatedAt = decodeLengthDelimited(reader, decodeTimestamp);
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      default:
        pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
    }
  }
  return msg;
}

function encodePortfolio(writer: BinaryWriter, msg: PPortfolio): void {
  if (msg.uuid !== '') writer.tag(1, WireType.LengthDelimited).string(msg.uuid);
  if (msg.name !== '') writer.tag(2, WireType.LengthDelimited).string(msg.name);
  if (msg.note !== null) writer.tag(3, WireType.LengthDelimited).string(msg.note);
  if (msg.isRetired) writer.tag(4, WireType.Varint).bool(msg.isRetired);
  if (msg.referenceAccount !== null) {
    writer.tag(5, WireType.LengthDelimited).string(msg.referenceAccount);
  }
  for (const attr of msg.attributes) {
    writeLengthDelimited(writer, 6, attr, encodeKeyValue);
  }
  if (msg.updatedAt !== null) {
    writeLengthDelimited(writer, 7, msg.updatedAt, encodeTimestamp);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeTransactionUnit(reader: BinaryReader): PTransactionUnit {
  const msg: PTransactionUnit = {
    type: PTransactionUnitType.GROSS_VALUE,
    amount: 0n,
    currencyCode: '',
    fxAmount: null,
    fxCurrencyCode: null,
    fxRateToBase: null,
    unknownFields: [],
  };

  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    switch (no) {
      case 1:
        if (wireType === WireType.Varint) {
          msg.type = reader.int32() as PTransactionUnitType;
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 2:
        if (wireType === WireType.Varint) msg.amount = BigInt(reader.int64());
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 3:
        if (wireType === WireType.LengthDelimited) msg.currencyCode = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 4:
        if (wireType === WireType.Varint) msg.fxAmount = BigInt(reader.int64());
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 5:
        if (wireType === WireType.LengthDelimited) msg.fxCurrencyCode = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 6:
        if (wireType === WireType.LengthDelimited) {
          msg.fxRateToBase = decodeLengthDelimited(reader, decodeDecimalValue);
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      default:
        pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
    }
  }
  return msg;
}

function encodeTransactionUnit(
  writer: BinaryWriter,
  msg: PTransactionUnit,
): void {
  if (msg.type !== PTransactionUnitType.GROSS_VALUE) {
    writer.tag(1, WireType.Varint).int32(msg.type);
  }
  if (msg.amount !== 0n) writer.tag(2, WireType.Varint).int64(msg.amount);
  if (msg.currencyCode !== '') {
    writer.tag(3, WireType.LengthDelimited).string(msg.currencyCode);
  }
  if (msg.fxAmount !== null) writer.tag(4, WireType.Varint).int64(msg.fxAmount);
  if (msg.fxCurrencyCode !== null) {
    writer.tag(5, WireType.LengthDelimited).string(msg.fxCurrencyCode);
  }
  if (msg.fxRateToBase !== null) {
    writeLengthDelimited(writer, 6, msg.fxRateToBase, encodeDecimalValue);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeTransaction(reader: BinaryReader): PTransaction {
  const msg: PTransaction = {
    uuid: '',
    type: PTransactionType.PURCHASE,
    account: null,
    portfolio: null,
    otherAccount: null,
    otherPortfolio: null,
    otherUuid: null,
    otherUpdatedAt: null,
    date: null,
    currencyCode: '',
    amount: 0n,
    shares: null,
    note: null,
    security: null,
    units: [],
    updatedAt: null,
    source: null,
    exDate: null,
    unknownFields: [],
  };

  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    switch (no) {
      case 1:
        if (wireType === WireType.LengthDelimited) msg.uuid = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 2:
        if (wireType === WireType.Varint) {
          msg.type = reader.int32() as PTransactionType;
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 3:
        if (wireType === WireType.LengthDelimited) msg.account = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 4:
        if (wireType === WireType.LengthDelimited) msg.portfolio = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 5:
        if (wireType === WireType.LengthDelimited) msg.otherAccount = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 6:
        if (wireType === WireType.LengthDelimited) msg.otherPortfolio = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 7:
        if (wireType === WireType.LengthDelimited) msg.otherUuid = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 8:
        if (wireType === WireType.LengthDelimited) {
          msg.otherUpdatedAt = decodeLengthDelimited(reader, decodeTimestamp);
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 9:
        if (wireType === WireType.LengthDelimited) {
          msg.date = decodeLengthDelimited(reader, decodeTimestamp);
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 10:
        if (wireType === WireType.LengthDelimited) msg.currencyCode = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 11:
        if (wireType === WireType.Varint) msg.amount = BigInt(reader.int64());
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 12:
        if (wireType === WireType.Varint) msg.shares = BigInt(reader.int64());
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 13:
        if (wireType === WireType.LengthDelimited) msg.note = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 14:
        if (wireType === WireType.LengthDelimited) msg.security = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 15:
        if (wireType === WireType.LengthDelimited) {
          msg.units.push(decodeLengthDelimited(reader, decodeTransactionUnit));
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 16:
        if (wireType === WireType.LengthDelimited) {
          msg.updatedAt = decodeLengthDelimited(reader, decodeTimestamp);
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      case 17:
        if (wireType === WireType.LengthDelimited) msg.source = reader.string();
        else pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
      case 18:
        if (wireType === WireType.LengthDelimited) {
          msg.exDate = decodeLengthDelimited(reader, decodeTimestamp);
        } else {
          pushUnknown(reader, no, wireType, msg.unknownFields);
        }
        break;
      default:
        pushUnknown(reader, no, wireType, msg.unknownFields);
        break;
    }
  }
  return msg;
}

function encodeTransaction(writer: BinaryWriter, msg: PTransaction): void {
  if (msg.uuid !== '') writer.tag(1, WireType.LengthDelimited).string(msg.uuid);
  if (msg.type !== PTransactionType.PURCHASE) {
    writer.tag(2, WireType.Varint).int32(msg.type);
  }
  if (msg.account !== null) writer.tag(3, WireType.LengthDelimited).string(msg.account);
  if (msg.portfolio !== null) writer.tag(4, WireType.LengthDelimited).string(msg.portfolio);
  if (msg.otherAccount !== null) writer.tag(5, WireType.LengthDelimited).string(msg.otherAccount);
  if (msg.otherPortfolio !== null) writer.tag(6, WireType.LengthDelimited).string(msg.otherPortfolio);
  if (msg.otherUuid !== null) writer.tag(7, WireType.LengthDelimited).string(msg.otherUuid);
  if (msg.otherUpdatedAt !== null) {
    writeLengthDelimited(writer, 8, msg.otherUpdatedAt, encodeTimestamp);
  }
  if (msg.date !== null) {
    writeLengthDelimited(writer, 9, msg.date, encodeTimestamp);
  }
  if (msg.currencyCode !== '') writer.tag(10, WireType.LengthDelimited).string(msg.currencyCode);
  if (msg.amount !== 0n) writer.tag(11, WireType.Varint).int64(msg.amount);
  if (msg.shares !== null) writer.tag(12, WireType.Varint).int64(msg.shares);
  if (msg.note !== null) writer.tag(13, WireType.LengthDelimited).string(msg.note);
  if (msg.security !== null) writer.tag(14, WireType.LengthDelimited).string(msg.security);
  for (const unit of msg.units) {
    writeLengthDelimited(writer, 15, unit, encodeTransactionUnit);
  }
  if (msg.updatedAt !== null) {
    writeLengthDelimited(writer, 16, msg.updatedAt, encodeTimestamp);
  }
  if (msg.source !== null) writer.tag(17, WireType.LengthDelimited).string(msg.source);
  if (msg.exDate !== null) {
    writeLengthDelimited(writer, 18, msg.exDate, encodeTimestamp);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeWatchlist(reader: BinaryReader): PWatchlist {
  const msg: PWatchlist = {
    name: '',
    securities: [],
    unknownFields: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.LengthDelimited) {
      msg.name = reader.string();
    } else if (no === 2 && wireType === WireType.LengthDelimited) {
      msg.securities.push(reader.string());
    } else {
      pushUnknown(reader, no, wireType, msg.unknownFields);
    }
  }
  return msg;
}

function encodeWatchlist(writer: BinaryWriter, msg: PWatchlist): void {
  if (msg.name !== '') writer.tag(1, WireType.LengthDelimited).string(msg.name);
  for (const securityUuid of msg.securities) {
    writer.tag(2, WireType.LengthDelimited).string(securityUuid);
  }
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeInvestmentPlan(reader: BinaryReader): PInvestmentPlan {
  const msg: PInvestmentPlan = {
    name: '',
    note: null,
    security: null,
    portfolio: null,
    account: null,
    attributes: [],
    autoGenerate: false,
    date: 0n,
    interval: 0,
    amount: 0n,
    fees: 0n,
    taxes: 0n,
    transactions: [],
    type: PInvestmentPlanType.PURCHASE_OR_DELIVERY,
    unknownFields: [],
  };
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    const isString = wireType === WireType.LengthDelimited;
    const isVarint = wireType === WireType.Varint;
    if (no === 1 && isString) msg.name = reader.string();
    else if (no === 2 && isString) msg.note = reader.string();
    else if (no === 3 && isString) msg.security = reader.string();
    else if (no === 4 && isString) msg.portfolio = reader.string();
    else if (no === 5 && isString) msg.account = reader.string();
    else if (no === 6 && isString) {
      msg.attributes.push(decodeLengthDelimited(reader, (sub) => decodeKeyValue(sub)));
    } else if (no === 7 && isVarint) msg.autoGenerate = reader.bool();
    else if (no === 8 && isVarint) msg.date = BigInt(reader.int64());
    else if (no === 9 && isVarint) msg.interval = reader.int32();
    else if (no === 10 && isVarint) msg.amount = BigInt(reader.int64());
    else if (no === 11 && isVarint) msg.fees = BigInt(reader.int64());
    else if (no === 12 && isString) msg.transactions.push(reader.string());
    else if (no === 13 && isVarint) msg.taxes = BigInt(reader.int64());
    else if (no === 14 && isVarint) msg.type = reader.int32() as PInvestmentPlanType;
    else pushUnknown(reader, no, wireType, msg.unknownFields);
  }
  return msg;
}

function encodeInvestmentPlan(writer: BinaryWriter, msg: PInvestmentPlan): void {
  if (msg.name !== '') writer.tag(1, WireType.LengthDelimited).string(msg.name);
  if (msg.note !== null) writer.tag(2, WireType.LengthDelimited).string(msg.note);
  if (msg.security !== null) writer.tag(3, WireType.LengthDelimited).string(msg.security);
  if (msg.portfolio !== null) writer.tag(4, WireType.LengthDelimited).string(msg.portfolio);
  if (msg.account !== null) writer.tag(5, WireType.LengthDelimited).string(msg.account);
  for (const attribute of msg.attributes) {
    writeLengthDelimited(writer, 6, attribute, encodeKeyValue);
  }
  if (msg.autoGenerate) writer.tag(7, WireType.Varint).bool(msg.autoGenerate);
  if (msg.date !== 0n) writer.tag(8, WireType.Varint).int64(msg.date);
  if (msg.interval !== 0) writer.tag(9, WireType.Varint).int32(msg.interval);
  if (msg.amount !== 0n) writer.tag(10, WireType.Varint).int64(msg.amount);
  if (msg.fees !== 0n) writer.tag(11, WireType.Varint).int64(msg.fees);
  for (const uuid of msg.transactions) {
    writer.tag(12, WireType.LengthDelimited).string(uuid);
  }
  if (msg.taxes !== 0n) writer.tag(13, WireType.Varint).int64(msg.taxes);
  if (msg.type !== 0) writer.tag(14, WireType.Varint).int32(msg.type);
  writeUnknownFields(writer, msg.unknownFields);
}

function decodeStringMapEntry(reader: BinaryReader): [string, string] {
  let key = '';
  let value = '';
  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    if (no === 1 && wireType === WireType.LengthDelimited) {
      key = reader.string();
    } else if (no === 2 && wireType === WireType.LengthDelimited) {
      value = reader.string();
    } else {
      reader.skip(wireType, no);
    }
  }
  return [key, value];
}

export function decodePClient(protobufBytes: Uint8Array): PClient {
  const reader = new BinaryReader(protobufBytes);
  const client: PClient = {
    version: 0,
    securities: [],
    accounts: [],
    portfolios: [],
    transactions: [],
    plans: [],
    watchlists: [],
    properties: {},
    extensions: [],
    baseCurrency: '',
    unknownFields: [],
  };

  while (reader.pos < reader.len) {
    const [no, wireType] = reader.tag();
    switch (no) {
      case 1:
        if (wireType === WireType.Varint) client.version = reader.int32();
        else pushUnknown(reader, no, wireType, client.unknownFields);
        break;
      case 2:
        if (wireType === WireType.LengthDelimited) {
          client.securities.push(decodeLengthDelimited(reader, decodeSecurity));
        } else {
          pushUnknown(reader, no, wireType, client.unknownFields);
        }
        break;
      case 3:
        if (wireType === WireType.LengthDelimited) {
          client.accounts.push(decodeLengthDelimited(reader, decodeAccount));
        } else {
          pushUnknown(reader, no, wireType, client.unknownFields);
        }
        break;
      case 4:
        if (wireType === WireType.LengthDelimited) {
          client.portfolios.push(decodeLengthDelimited(reader, decodePortfolio));
        } else {
          pushUnknown(reader, no, wireType, client.unknownFields);
        }
        break;
      case 5:
        if (wireType === WireType.LengthDelimited) {
          client.transactions.push(decodeLengthDelimited(reader, decodeTransaction));
        } else {
          pushUnknown(reader, no, wireType, client.unknownFields);
        }
        break;
      case 6:
        if (wireType === WireType.LengthDelimited) {
          client.plans.push(decodeLengthDelimited(reader, decodeInvestmentPlan));
        } else {
          pushUnknown(reader, no, wireType, client.unknownFields);
        }
        break;
      case 7:
        if (wireType === WireType.LengthDelimited) {
          client.watchlists.push(decodeLengthDelimited(reader, decodeWatchlist));
        } else {
          pushUnknown(reader, no, wireType, client.unknownFields);
        }
        break;
      case 10:
        if (wireType === WireType.LengthDelimited) {
          const [key, val] = decodeLengthDelimited(reader, decodeStringMapEntry);
          if (key !== '__proto__' && key !== 'constructor' && key !== 'prototype') {
            Object.defineProperty(client.properties, key, {
              value: val,
              enumerable: true,
              writable: true,
              configurable: true,
            });
          }
        } else {
          pushUnknown(reader, no, wireType, client.unknownFields);
        }
        break;
      case 12:
        if (wireType === WireType.LengthDelimited) {
          client.baseCurrency = reader.string();
        } else {
          pushUnknown(reader, no, wireType, client.unknownFields);
        }
        break;
      case 13:
        if (wireType === WireType.LengthDelimited) {
          client.extensions.push(reader.string());
        } else {
          pushUnknown(reader, no, wireType, client.unknownFields);
        }
        break;
      default:
        pushUnknown(reader, no, wireType, client.unknownFields);
        break;
    }
  }

  return client;
}

export function encodePClient(client: PClient): Uint8Array<ArrayBuffer> {
  const writer = new BinaryWriter();

  if (client.version !== 0) {
    writer.tag(1, WireType.Varint).int32(client.version);
  }
  for (const security of client.securities) {
    writeLengthDelimited(writer, 2, security, encodeSecurity);
  }
  for (const account of client.accounts) {
    writeLengthDelimited(writer, 3, account, encodeAccount);
  }
  for (const portfolio of client.portfolios) {
    writeLengthDelimited(writer, 4, portfolio, encodePortfolio);
  }
  for (const transaction of client.transactions) {
    writeLengthDelimited(writer, 5, transaction, encodeTransaction);
  }
  for (const plan of client.plans) {
    writeLengthDelimited(writer, 6, plan, encodeInvestmentPlan);
  }
  for (const watchlist of client.watchlists) {
    writeLengthDelimited(writer, 7, watchlist, encodeWatchlist);
  }
  for (const [key, value] of Object.entries(client.properties)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      continue;
    }
    writer.tag(10, WireType.LengthDelimited).fork();
    writer.tag(1, WireType.LengthDelimited).string(key);
    writer.tag(2, WireType.LengthDelimited).string(value);
    writer.join();
  }
  if (client.baseCurrency !== '') {
    writer.tag(12, WireType.LengthDelimited).string(client.baseCurrency);
  }
  for (const ext of client.extensions) {
    writer.tag(13, WireType.LengthDelimited).string(ext);
  }

  writeUnknownFields(writer, client.unknownFields);
  return writer.finish();
}
