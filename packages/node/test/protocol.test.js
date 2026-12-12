'use strict';

const { test } = require('bun:test');
const assert = require('node:assert/strict');

const packets = require('../src/bluetooth/simulator/packets');
const protocol = require('../src/yunmai/protocol');

// Frames captured from a real Yunmai Mini in openScale issue #71. All of them
// use protocol version 0x1f.
const MEASURING = Buffer.from('0d1f0b0159c6152f269503', 'hex');
const MEASURED = Buffer.from('0d1f14020059c6152f23d0b632269500a508f237', 'hex');
const USER = Buffer.from('0d1f12060123d0b632af0119555a8d26016f', 'hex');

function responseFrame(version, type, payload) {
  const frame = Buffer.alloc(4 + payload.length + 1);
  frame[0] = protocol.START_BYTE;
  frame[1] = version;
  frame[2] = frame.length;
  frame[3] = type;
  payload.copy(frame, 4);
  frame[frame.length - 1] = protocol.xorChecksum(frame, 1, frame.length - 1);
  return frame;
}

test('parses the captured measuring frame', () => {
  const packet = protocol.parsePacket(MEASURING);

  assert.equal(packet.startByte, protocol.START_BYTE);
  assert.equal(packet.protocolVersion, 0x1f);
  assert.equal(packet.packetLength, MEASURING.length);
  assert.equal(packet.packetType, protocol.PacketType.MEASURING);

  const reading = protocol.parseWeightingProgress(packet.data);
  assert.equal(reading.date, 0x59c6152f);
  assert.equal(reading.weight, 0x2695);
});

test('parses the captured completed frame', () => {
  const packet = protocol.parsePacket(MEASURED);

  assert.equal(packet.packetType, protocol.PacketType.MEASURED);
  assert.equal(packet.data.length, 15);

  const measurement = protocol.parseWeightingCompleted(packet.data);
  assert.equal(measurement.historicalInfo, 0);
  assert.equal(measurement.date, 0x59c6152f);
  assert.equal(measurement.userId, 0x23d0b632);
  assert.equal(measurement.weight, 0x2695);
  assert.equal(measurement.resistance, 0x00a5);
  assert.equal(measurement.fatPercentage, 0x08f2);
});

test('parses the captured user record echo', () => {
  const packet = protocol.parsePacket(USER);

  assert.equal(packet.packetType, packets.ResponseType.USER);
  assert.equal(packet.data.length, 13);
  assert.equal(packet.data[0], 1);
  assert.equal(packet.data.readUInt32BE(1), 0x23d0b632);
  assert.equal(packet.data[5], 0xaf);
  assert.equal(packet.data[6], 1);
  assert.equal(packet.data[7], 0x19);
  assert.equal(packet.data[8], 0x55);
  assert.equal(packet.data[9], 0x5a);
  assert.equal(packet.data.readUInt16LE(10), 0x268d);
  assert.equal(packet.data[12], 1);
});

test('the measuring builder reproduces the captured frame', () => {
  const frame = packets.buildMeasuringPacket({
    date: 0x59c6152f,
    weightKg: 98.77
  });

  assert.deepEqual(frame, MEASURING);
});

test('the completed builder reproduces the captured frame', () => {
  const frame = packets.buildMeasuredPacket({
    historical: false,
    date: 0x59c6152f,
    userId: 0x23d0b632,
    weightKg: 98.77,
    resistance: 0x00a5,
    fatPercentage: 2290
  });

  assert.deepEqual(frame, MEASURED);
});

test('the user command matches the documented vendor layout', () => {
  const frame = packets.buildSetUserCommand({
    id: 42,
    height: 175,
    sex: 1,
    age: 30,
    unit: 'kg'
  });

  // 0D 12 10 | op uid(4 BE) height sex age waist bust basis(2 LE) unit activity | chk
  assert.deepEqual(
    frame.slice(0, 17),
    Buffer.from('0d1210010000002aaf011e555a00000100', 'hex')
  );
  assert.equal(frame.length, 18);
  assert.equal(frame[17], protocol.xorChecksum(frame, 1, 17));
});

test('the user record builder reproduces the captured echo', () => {
  const frame = packets.buildUserResponse({
    id: 0x23d0b632,
    height: 0xaf,
    sex: 1,
    age: 0x19,
    waist: 0x55,
    bust: 0x5a,
    basisWeight: 0x268d,
    unit: 'kg'
  });

  assert.deepEqual(frame, USER);
});

test('parses the older 18-byte completed frame without body fat', () => {
  const payload = Buffer.from('0059c6152f23d0b632269500a5', 'hex');
  const frame = responseFrame(0x13, protocol.PacketType.MEASURED, payload);

  assert.equal(frame.length, 18);

  const packet = protocol.parsePacket(frame);
  const measurement = protocol.parseWeightingCompleted(packet.data);

  assert.equal(measurement.date, 0x59c6152f);
  assert.equal(measurement.userId, 0x23d0b632);
  assert.equal(measurement.weight, 0x2695);
  assert.equal(measurement.resistance, 0x00a5);
  assert.equal(measurement.fatPercentage, 0);
});

test('measuring packets round-trip through the parser', () => {
  const frame = packets.buildMeasuringPacket({ date: 1500000000, weightKg: 7.41 });

  assert.deepEqual(frame, Buffer.from('0d1f0b0159682f0002e5ec', 'hex'));

  const packet = protocol.parsePacket(frame);
  assert.equal(packet.protocolVersion, packets.PROTOCOL_VERSION);
  assert.equal(packet.packetType, protocol.PacketType.MEASURING);

  const reading = protocol.parseWeightingProgress(packet.data);
  assert.equal(reading.date, 1500000000);
  assert.equal(reading.weight, 741);
});

test('measured packets expose every completion field', () => {
  const frame = packets.buildMeasuredPacket({
    historical: true,
    date: 1500000100,
    userId: 42,
    weightKg: 7.35,
    resistance: 500,
    fatPercentage: 213
  });

  const packet = protocol.parsePacket(frame);
  assert.equal(packet.packetType, protocol.PacketType.MEASURED);

  const measurement = protocol.parseWeightingCompleted(packet.data);
  assert.equal(measurement.historicalInfo, 1);
  assert.equal(measurement.date, 1500000100);
  assert.equal(measurement.userId, 42);
  assert.equal(measurement.weight, 735);
  assert.equal(measurement.resistance, 500);
  assert.equal(measurement.fatPercentage, 213);
});

test('the protocol version response has the documented layout', () => {
  assert.deepEqual(
    packets.buildProtocolVersionPacket(),
    Buffer.from('0d1f05051f', 'hex')
  );
});

test('the set-time command matches the documented vendor layout', () => {
  const frame = packets.buildSetTimeCommand(1700000000);

  assert.equal(frame.length, 13);
  assert.equal(frame[1], 0x0d);
  assert.equal(frame[2], packets.CommandType.SET_TIME);
  assert.equal(frame.readUInt32BE(3), 1700000000);
  assert.deepEqual(frame.slice(7, 12), Buffer.alloc(5));
  assert.equal(frame[12], protocol.xorChecksum(frame, 1, 12));
});

test('the protocol version request is the vendor magic start', () => {
  assert.deepEqual(
    packets.buildGetProtocolVersionCommand(),
    Buffer.from('0d05130016', 'hex')
  );
});

test('command frames round-trip', () => {
  const frame = packets.buildSetUserCommand({
    id: 42,
    height: 175,
    sex: 1,
    age: 30,
    unit: 'kg'
  });
  const command = packets.parseCommand(frame);

  assert.equal(command.type, packets.CommandType.SET_USER);
  assert.equal(command.payload.length, 14);
  assert.equal(command.payload[0], 1);
  assert.equal(command.payload.readUInt32BE(1), 42);
});

test('parseCommand rejects malformed frames', () => {
  assert.throws(() => packets.parseCommand(Buffer.alloc(2)), /too short/);

  const badStart = Buffer.from(packets.buildCommand(0x10));
  badStart[0] = 0x55;
  assert.throws(() => packets.parseCommand(badStart), /start byte/);

  const badLength = Buffer.from(packets.buildCommand(0x10));
  badLength[1] = 1;
  assert.throws(() => packets.parseCommand(badLength), /length mismatch/);

  const badChecksum = Buffer.from(packets.buildCommand(0x10));
  badChecksum[badChecksum.length - 1] ^= 0xff;
  assert.throws(() => packets.parseCommand(badChecksum), /checksum mismatch/);
});

test('parsePacket rejects malformed response frames', () => {
  assert.throws(() => protocol.parsePacket(Buffer.alloc(2)), /too short/);

  const badStart = Buffer.from(MEASURING);
  badStart[0] = 0x55;
  assert.throws(() => protocol.parsePacket(badStart), /start byte/);

  const badLength = Buffer.from(MEASURING);
  badLength[2] = 0x7f;
  assert.throws(() => protocol.parsePacket(badLength), /length mismatch/);

  const badChecksum = Buffer.from(MEASURED);
  badChecksum[badChecksum.length - 1] ^= 0xff;
  assert.throws(() => protocol.parsePacket(badChecksum), /checksum mismatch/);
});

test('builders reject weights that do not fit in a uint16', () => {
  assert.throws(
    () => packets.buildMeasuringPacket({ date: 1, weightKg: -0.01 }),
    /weightKg out of range/
  );
  assert.throws(
    () => packets.buildMeasuringPacket({ date: 1, weightKg: 700 }),
    /weightKg out of range/
  );
});

test('the packet parser passes through unknown packet types', () => {
  const frame = packets.buildResponse(0x42, Buffer.from([1, 2, 3]));
  const packet = protocol.parsePacket(frame);

  assert.equal(packet.packetType, 0x42);
  assert.deepEqual(packet.data, Buffer.from([1, 2, 3]));
});

test('the protocol builders match the documented command frames', () => {
  assert.equal(
    protocol.buildSetTimeCommand(1700000000).toString('hex'),
    '0d0d116553f1000000000000db'
  );
  assert.equal(
    protocol.buildGetProtocolVersionCommand().toString('hex'),
    '0d05130016'
  );
  assert.deepEqual(
    protocol.buildSetTimeCommand(1700000000),
    packets.buildSetTimeCommand(1700000000)
  );
  assert.deepEqual(
    protocol.buildGetProtocolVersionCommand(),
    packets.buildGetProtocolVersionCommand()
  );
});

test('the set-time builder rejects out-of-range dates', () => {
  assert.throws(() => protocol.buildSetTimeCommand(-1), /date out of range/);
  assert.throws(
    () => protocol.buildSetTimeCommand(0x100000000),
    /date out of range/
  );
  assert.throws(() => protocol.buildSetTimeCommand(NaN), /date out of range/);
});
