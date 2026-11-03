'use strict';

const protocol = require('../../yunmai/protocol');

const START_BYTE = protocol.START_BYTE;

// Firmware level the simulated scale reports. Real Mini/SE units answer with
// 0x13, 0x1e or 0x1f; 0x1f is the one that carries body fat in the frame.
const PROTOCOL_VERSION = 0x1f;

// Commands written to characteristic 0xFFE9, as reverse engineered from the
// vendor apps and the M1301/M1501 packet notes.
const CommandType = {
  SET_USER: 0x10,
  SET_TIME: 0x11,
  GET_PROTOCOL_VERSION: 0x13
};

// Responses sent on characteristic 0xFFE4.
const ResponseType = {
  MEASURING: 0x01,
  MEASURED: 0x02,
  PROTOCOL_VERSION: 0x05,
  USER: 0x06
};

// Simulator-only opcodes. A real scale has no start or stop command: a weighing
// begins when someone steps on the platform. These exist so tests and the REPL
// can drive the emulation deterministically, and they sit outside the opcode
// range the vendor app uses.
const SimulatorCommand = {
  START_MEASUREMENT: 0x70,
  STOP_MEASUREMENT: 0x71,
  REQUEST_HISTORY: 0x72
};

/** XOR of every byte between the frame start and the checksum itself. */
function xorChecksum(buffer, start, endExclusive) {
  let checksum = 0;
  for (let index = start; index < endExclusive; index += 1) {
    checksum ^= buffer[index];
  }
  return checksum;
}

/**
 * Response frame: 0D | version | length | type | data | checksum.
 * The version byte only appears in responses, never in commands.
 */
function buildResponse(type, payload) {
  payload = payload || Buffer.alloc(0);
  const length = payload.length + 5;
  if (length > 0xff) {
    throw new RangeError('Response too long: ' + length + ' bytes');
  }

  const packet = Buffer.alloc(length);
  packet[0] = START_BYTE;
  packet[1] = PROTOCOL_VERSION;
  packet[2] = length;
  packet[3] = type & 0xff;
  payload.copy(packet, 4);
  packet[length - 1] = xorChecksum(packet, 1, length - 1);
  return packet;
}

/** Command frame: 0D | length | command | data | checksum. */
function buildCommand(command, payload) {
  payload = payload || Buffer.alloc(0);
  const length = payload.length + 4;
  if (length > 0xff) {
    throw new RangeError('Command too long: ' + length + ' bytes');
  }

  const packet = Buffer.alloc(length);
  packet[0] = START_BYTE;
  packet[1] = length;
  packet[2] = command & 0xff;
  payload.copy(packet, 3);
  packet[length - 1] = xorChecksum(packet, 1, length - 1);
  return packet;
}

function toUint32(value, name) {
  const number = Number(value);
  if (!isFinite(number) || number < 0 || number > 0xffffffff) {
    throw new RangeError(name + ' out of range');
  }
  return Math.floor(number) >>> 0;
}

function toUint16(value, name) {
  const number = Number(value);
  if (!isFinite(number) || number < 0 || number > 0xffff) {
    throw new RangeError(name + ' out of range');
  }
  const rounded = Math.round(number);
  if (rounded > 0xffff) {
    throw new RangeError(name + ' out of range');
  }
  return rounded;
}

function toWeightHundredths(weightKg) {
  const weight = Number(weightKg);
  if (!isFinite(weight) || weight < 0) {
    throw new RangeError('weightKg out of range');
  }
  const hundredths = Math.round(weight * 100);
  if (hundredths > 0xffff) {
    throw new RangeError('weightKg out of range');
  }
  return hundredths;
}

function buildMeasuringPacket(measurement) {
  const payload = Buffer.alloc(6);
  payload.writeUInt32BE(toUint32(measurement.date, 'date'), 0);
  payload.writeUInt16BE(toWeightHundredths(measurement.weightKg), 4);
  return buildResponse(ResponseType.MEASURING, payload);
}

function buildMeasuredPacket(measurement) {
  const payload = Buffer.alloc(15);
  payload.writeUInt8(measurement.historical ? 1 : 0, 0);
  payload.writeUInt32BE(toUint32(measurement.date, 'date'), 1);
  payload.writeUInt32BE(toUint32(measurement.userId || 0, 'userId'), 5);
  payload.writeUInt16BE(toWeightHundredths(measurement.weightKg), 9);
  payload.writeUInt16BE(toUint16(measurement.resistance || 0, 'resistance'), 11);
  payload.writeUInt16BE(toUint16(measurement.fatPercentage || 0, 'fatPercentage'), 13);
  return buildResponse(ResponseType.MEASURED, payload);
}

/** `0D 1F 05 05 1F`: the protocol version, carried in byte 1. */
function buildProtocolVersionPacket() {
  return buildResponse(ResponseType.PROTOCOL_VERSION, Buffer.alloc(0));
}

/**
 * `0D 1F 12 06 <op> <uid> <height> <sex> <age> <waist> <bust> <basis> <unit> <chk>`:
 * the user record the scale echoes after a SET_USER command.
 */
function buildUserResponse(user) {
  const payload = Buffer.alloc(13);
  payload.writeUInt8(user.operation === undefined ? 1 : user.operation, 0);
  payload.writeUInt32BE(toUint32(user.id || 0, 'userId'), 1);
  payload.writeUInt8(user.height || 0, 5);
  payload.writeUInt8(user.sex === undefined ? 1 : user.sex, 6);
  payload.writeUInt8(user.age || 0, 7);
  payload.writeUInt8(user.waist === undefined ? 0x55 : user.waist, 8);
  payload.writeUInt8(user.bust === undefined ? 0x5a : user.bust, 9);
  payload.writeUInt16LE(toUint16(user.basisWeight || 0, 'basisWeight'), 10);
  payload.writeUInt8(user.unit === 'lb' ? 2 : 1, 12);
  return buildResponse(ResponseType.USER, payload);
}

/** `0D 05 13 00 16`: ask for the protocol version, which starts a weighing. */
function buildGetProtocolVersionCommand() {
  return buildCommand(CommandType.GET_PROTOCOL_VERSION, Buffer.from([0x00]));
}

/** `0D 0D 11 <date> <00 x5> <chk>`: the 0x1e time-sync layout. */
function buildSetTimeCommand(date) {
  const payload = Buffer.alloc(9);
  payload.writeUInt32BE(toUint32(date, 'date'), 0);
  return buildCommand(CommandType.SET_TIME, payload);
}

/** `0D 12 10 <payload> <chk>`: add, update, query (3) or delete (2) a user. */
function buildSetUserCommand(user) {
  const payload = Buffer.alloc(14);
  payload.writeUInt8(user.operation === undefined ? 1 : user.operation, 0);
  payload.writeUInt32BE(toUint32(user.id || 0, 'id'), 1);
  payload.writeUInt8(user.height || 0, 5);
  payload.writeUInt8(user.sex === undefined ? 1 : user.sex, 6);
  payload.writeUInt8(user.age || 0, 7);
  payload.writeUInt8(user.waist === undefined ? 0x55 : user.waist, 8);
  payload.writeUInt8(user.bust === undefined ? 0x5a : user.bust, 9);
  payload.writeUInt16LE(toUint16(user.basisWeight || 0, 'basisWeight'), 10);
  payload.writeUInt8(user.unit === 'lb' ? 2 : 1, 12);
  // The M1301 notes call this body type and always send 3; openScale sends the
  // activity level. The simulated scale does not use it.
  payload.writeUInt8(user.bodyType === undefined ? 0 : user.bodyType, 13);
  return buildCommand(CommandType.SET_USER, payload);
}

function parseCommand(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    throw new Error('Command frame too short');
  }
  if (buffer[0] !== START_BYTE) {
    throw new Error('Unexpected start byte: 0x' + buffer[0].toString(16));
  }

  const length = buffer[1];
  if (length < 4 || length !== buffer.length) {
    throw new Error('Command length mismatch: header says ' + length + ', got ' + buffer.length);
  }

  const expected = xorChecksum(buffer, 1, length - 1);
  if (buffer[length - 1] !== expected) {
    throw new Error(
      'Command checksum mismatch: expected 0x' + expected.toString(16) +
        ', got 0x' + buffer[length - 1].toString(16)
    );
  }

  return {
    type: buffer[2],
    payload: buffer.slice(3, length - 1)
  };
}

module.exports = {
  START_BYTE,
  PROTOCOL_VERSION,
  CommandType,
  ResponseType,
  SimulatorCommand,
  xorChecksum,
  buildResponse,
  buildCommand,
  buildMeasuringPacket,
  buildMeasuredPacket,
  buildProtocolVersionPacket,
  buildUserResponse,
  buildGetProtocolVersionCommand,
  buildSetTimeCommand,
  buildSetUserCommand,
  parseCommand
};
