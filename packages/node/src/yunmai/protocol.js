'use strict';

const Parser = require('binary-parser').Parser;

// Every Yunmai frame starts with 0x0d. Responses carry the scale's protocol
// version in byte 1; commands do not. The final byte is an XOR of every byte
// between the start byte and the checksum.
const START_BYTE = 0x0d;
const HEADER_SIZE = 4;
const PACKET_OVERHEAD = HEADER_SIZE + 1;

const PacketType = {
  MEASURING: 0x01,
  MEASURED: 0x02
};

const packetParser = new Parser()
  .uint8('startByte')
  .uint8('protocolVersion')
  .uint8('packetLength')
  .uint8('packetType')
  .buffer('data', {
    type: 'int32',
    // binary-parser compiles this function in an isolated scope, so it cannot
    // reference PACKET_OVERHEAD (header + checksum).
    length: function() { return this.packetLength - 5; }
  })
  .uint8('checksum');

const weightingProgressParser = new Parser()
  .uint32be('date')
  .uint16be('weight');

// 15-byte payload: the historical flag, timestamp, user, weight, resistance and
// body fat. Firmware 0x1e and later use this layout; weight-only models send
// zeros in the last two fields.
const weightingCompletedParser = new Parser()
  .uint8('historicalInfo')
  .uint32be('date')
  .uint32be('userId')
  .uint16be('weight')
  .uint16be('resistance')
  .uint16be('fatPercentage');

// 13-byte payload from older firmware: the same record without body fat.
const weightingCompletedShortParser = new Parser()
  .uint8('historicalInfo')
  .uint32be('date')
  .uint32be('userId')
  .uint16be('weight')
  .uint16be('resistance');

function xorChecksum(buffer, start, endExclusive) {
  let checksum = 0;
  for (let index = start; index < endExclusive; index += 1) {
    checksum ^= buffer[index];
  }
  return checksum;
}

function parsePacket(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < PACKET_OVERHEAD) {
    const length = buffer && buffer.length !== undefined ? buffer.length : 0;
    throw new Error('Frame too short: ' + length + ' bytes');
  }
  if (buffer[0] !== START_BYTE) {
    throw new Error('Unexpected start byte: 0x' + buffer[0].toString(16));
  }

  const length = buffer[2];
  if (length !== buffer.length) {
    throw new Error(
      'Frame length mismatch: header says ' + length + ', got ' + buffer.length
    );
  }

  const expected = xorChecksum(buffer, 1, length - 1);
  if (buffer[length - 1] !== expected) {
    throw new Error(
      'Frame checksum mismatch: expected 0x' + expected.toString(16) +
        ', got 0x' + buffer[length - 1].toString(16)
    );
  }

  return packetParser.parse(buffer);
}

function parseWeightingProgress(buffer) {
  return weightingProgressParser.parse(buffer);
}

function parseWeightingCompleted(buffer) {
  if (buffer.length >= 15) {
    return weightingCompletedParser.parse(buffer);
  }
  if (buffer.length >= 13) {
    const measurement = weightingCompletedShortParser.parse(buffer);
    measurement.fatPercentage = 0;
    return measurement;
  }
  throw new Error(
    'Completed frame payload too short: ' + buffer.length + ' bytes'
  );
}

module.exports = {
  START_BYTE,
  HEADER_SIZE,
  PACKET_OVERHEAD,
  PacketType,
  xorChecksum,
  parsePacket,
  parseWeightingProgress,
  parseWeightingCompleted
};
