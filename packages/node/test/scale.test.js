'use strict';

const { test } = require('bun:test');
const assert = require('node:assert/strict');

const Scale = require('../src/bluetooth/simulator/scale');
const packets = require('../src/bluetooth/simulator/packets');
const protocol = require('../src/yunmai/protocol');

const SILENT_LOGGER = {
  log: function() {},
  error: function() {}
};

// The user record a real Mini echoed after SET_USER, see openScale issue #71.
const USER_ECHO = Buffer.from('0d1f12060123d0b632af0119555a8d26016f', 'hex');

function waitFor(predicate, timeoutMs) {
  return new Promise(function(resolve, reject) {
    const startedAt = Date.now();
    (function poll() {
      if (predicate()) return resolve();
      if (Date.now() - startedAt > timeoutMs) {
        return reject(new Error('Timed out waiting for condition'));
      }
      setTimeout(poll, 5);
    })();
  });
}

test('a user command selects the profile and echoes the record', function() {
  const scale = new Scale({
    autoStart: false,
    repeat: false,
    logger: SILENT_LOGGER
  });

  const frames = scale.handleCommand(packets.buildSetUserCommand({
    id: 0x23d0b632,
    height: 0xaf,
    sex: 1,
    age: 0x19,
    waist: 0x55,
    bust: 0x5a,
    basisWeight: 0x268d,
    unit: 'kg'
  }));

  assert.equal(frames.length, 1);
  assert.deepEqual(frames[0], USER_ECHO);
  assert.equal(scale.userId, 0x23d0b632);
  assert.equal(scale.unit, 'kg');
});

test('echoes the user operation type', function() {
  const scale = new Scale({ autoStart: false, repeat: false, logger: SILENT_LOGGER });

  const frames = scale.handleCommand(packets.buildSetUserCommand({
    id: 7,
    height: 180,
    sex: 1,
    age: 30,
    operation: 3,
    unit: 'kg'
  }));

  const echo = protocol.parsePacket(frames[0]);
  assert.equal(echo.packetType, packets.ResponseType.USER);
  assert.equal(echo.data[0], 3);
});

test('the user record carries the requested unit', function() {
  const scale = new Scale({ autoStart: false, repeat: false, logger: SILENT_LOGGER });

  const frames = scale.handleCommand(packets.buildSetUserCommand({
    id: 42,
    height: 180,
    sex: 2,
    age: 40,
    unit: 'lb'
  }));

  const echo = protocol.parsePacket(frames[0]);
  assert.equal(echo.packetType, packets.ResponseType.USER);
  assert.equal(echo.data.readUInt32BE(1), 42);
  assert.equal(echo.data[12], 2);
  assert.equal(scale.unit, 'lb');
});

test('set time accepts both firmware layouts', function() {
  const scale = new Scale({ autoStart: false, repeat: false, logger: SILENT_LOGGER });

  assert.deepEqual(
    scale.handleCommand(packets.buildSetTimeCommand(1700000000)),
    []
  );
  assert.equal(scale.deviceTime, 1700000000);

  // 0x1f adds timezone bytes at offset 7; the simulator only needs the date.
  const payload = Buffer.alloc(13);
  payload.writeUInt32BE(1700000100, 0);
  payload.writeInt16BE(-300, 7);

  assert.deepEqual(
    scale.handleCommand(packets.buildCommand(packets.CommandType.SET_TIME, payload)),
    []
  );
  assert.equal(scale.deviceTime, 1700000100);
});

test('the protocol version request answers and starts a weighing', function() {
  const scale = new Scale({
    autoStart: false,
    repeat: false,
    steps: 100,
    intervalMs: 50,
    logger: SILENT_LOGGER
  });

  scale.subscribe();

  try {
    const frames = scale.handleCommand(packets.buildGetProtocolVersionCommand());

    assert.equal(frames.length, 1);
    assert.deepEqual(frames[0], Buffer.from('0d1f05051f', 'hex'));
    assert.equal(scale.running, true);
  } finally {
    scale.unsubscribe();
  }
});

test('malformed and unsupported commands produce no frames', function() {
  const scale = new Scale({ autoStart: false, repeat: false, logger: SILENT_LOGGER });

  assert.deepEqual(
    scale.handleCommand(Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04])),
    []
  );
  assert.deepEqual(
    scale.handleCommand(packets.buildCommand(packets.CommandType.SET_USER, Buffer.alloc(2))),
    []
  );
  assert.deepEqual(
    scale.handleCommand(packets.buildCommand(packets.CommandType.SET_TIME, Buffer.alloc(2))),
    []
  );
  assert.deepEqual(scale.handleCommand(packets.buildCommand(0x33)), []);

  scale.setPowered(false);
  assert.deepEqual(scale.handleCommand(packets.buildGetProtocolVersionCommand()), []);
});

test('power, weight, user, and history controls drive the scale', async function() {
  const scale = new Scale({
    autoStart: false,
    repeat: false,
    steps: 0,
    intervalMs: 1,
    weightKg: 7.5,
    history: [{ date: 1500000000, weightKg: 7.2, userId: 7 }],
    logger: SILENT_LOGGER
  });

  const received = [];
  scale.on('packet', function(packet) {
    received.push(protocol.parsePacket(packet));
  });
  scale.subscribe();

  assert.equal(scale.state().powered, true);
  scale.setPowered(false);
  assert.equal(scale.state().powered, false);
  assert.equal(scale.start(), false);

  scale.setPowered(true);
  scale.setWeightKg(81.2);
  scale.setUser(4);
  assert.equal(scale.state().weightKg, 81.2);
  assert.equal(scale.start(), true);

  await waitFor(function() {
    return received.some(function(packet) {
      return packet.packetType === protocol.PacketType.MEASURED;
    });
  }, 2000);

  const measuredPacket = received.filter(function(packet) {
    return packet.packetType === protocol.PacketType.MEASURED;
  })[0];
  const measured = protocol.parseWeightingCompleted(measuredPacket.data);
  assert.equal(measured.weight, 8120);
  assert.equal(measured.userId, 4);
  assert.equal(scale.state().lastWeightKg, 81.2);

  scale.sendHistory();
  const historical = received.filter(function(packet) {
    return packet.packetType === protocol.PacketType.MEASURED && packet.data[0] === 1;
  });
  assert.equal(historical.length, 1);
  assert.equal(scale.state().history, 1);

  scale.setPowered(false);
  assert.equal(scale.state().running, false);
  scale.unsubscribe();
});

test('completed measurements include the configured body metrics', async function() {
  const scale = new Scale({
    autoStart: false,
    repeat: false,
    steps: 0,
    intervalMs: 1,
    weightKg: 8.12,
    resistance: 480,
    fatPercentage: 201,
    userId: 3,
    logger: SILENT_LOGGER
  });

  const received = [];
  scale.on('packet', function(packet) {
    received.push(protocol.parsePacket(packet));
  });

  scale.subscribe();
  scale.start();

  try {
    await waitFor(function() {
      return received.some(function(packet) {
        return packet.packetType === protocol.PacketType.MEASURED;
      });
    }, 2000);

    const measuredPacket = received.filter(function(packet) {
      return packet.packetType === protocol.PacketType.MEASURED;
    })[0];
    const measured = protocol.parseWeightingCompleted(measuredPacket.data);

    assert.equal(measured.weight, 812);
    assert.equal(measured.resistance, 480);
    assert.equal(measured.fatPercentage, 201);
    assert.equal(measured.userId, 3);
    assert.equal(measured.historicalInfo, 0);
  } finally {
    scale.unsubscribe();
  }
});

test('does not weigh on its own unless configured to', async function() {
  const scale = new Scale({
    steps: 0,
    intervalMs: 1,
    cycleDelayMs: 1,
    logger: SILENT_LOGGER
  });

  const measured = [];
  scale.on('packet', function(packet) {
    const parsed = protocol.parsePacket(packet);
    if (parsed.packetType === protocol.PacketType.MEASURED) measured.push(parsed);
  });

  try {
    scale.subscribe();
    assert.equal(scale.running, false);
    await new Promise(function(resolve) { setTimeout(resolve, 20); });
    assert.equal(measured.length, 0);

    scale.start();
    await waitFor(function() { return measured.length > 0; }, 2000);
    // A finished weighing must not start another one on its own.
    await new Promise(function(resolve) { setTimeout(resolve, 20); });
    assert.equal(measured.length, 1);
  } finally {
    scale.unsubscribe();
  }
});
