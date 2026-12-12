'use strict';

const { test } = require('bun:test');
const assert = require('node:assert/strict');

const clock = require('../src/yunmai/clock');
const protocol = require('../src/yunmai/protocol');

class FakeCharacteristic {
  constructor(uuid) {
    this.uuid = uuid;
    this.writes = [];
    this.failure = null;
  }

  write(data, withoutResponse, callback) {
    this.writes.push({ data: data, withoutResponse: withoutResponse });
    callback(this.failure);
  }
}

class FakeService {
  constructor(uuid, characteristics) {
    this.uuid = uuid;
    this.characteristics = characteristics;
    this.requested = [];
  }

  discoverCharacteristics(uuids, callback) {
    this.requested.push(uuids.slice());
    const found = uuids
      .map((uuid) => this.characteristics[uuid])
      .filter(Boolean);
    callback(null, found);
  }
}

class FakePeripheral {
  constructor(services) {
    this.services = services;
    this.requested = [];
  }

  discoverServices(uuids, callback) {
    this.requested.push(uuids.slice());
    const found = uuids
      .map((uuid) => this.services[uuid])
      .filter(Boolean);
    callback(null, found);
  }
}

function buildScale() {
  const characteristic = new FakeCharacteristic(clock.COMMAND_CHARACTERISTIC);
  const service = new FakeService(clock.COMMAND_SERVICE, {
    [clock.COMMAND_CHARACTERISTIC]: characteristic
  });
  const peripheral = new FakePeripheral({ [clock.COMMAND_SERVICE]: service });
  return { characteristic, service, peripheral };
}

test('writes the documented set-time frame on the command characteristic', async function() {
  const scale = buildScale();

  const synced = await clock.syncScaleClock(scale.peripheral, 1700000000);

  assert.equal(synced, true);
  assert.deepEqual(scale.peripheral.requested, [[clock.COMMAND_SERVICE]]);
  assert.deepEqual(scale.service.requested, [[clock.COMMAND_CHARACTERISTIC]]);
  assert.equal(scale.characteristic.writes.length, 1);
  assert.equal(scale.characteristic.writes[0].withoutResponse, false);
  assert.deepEqual(
    scale.characteristic.writes[0].data,
    protocol.buildSetTimeCommand(1700000000)
  );
  assert.deepEqual(
    scale.characteristic.writes[0].data,
    Buffer.from('0d0d116553f1000000000000db', 'hex')
  );
});

test('does nothing when the peripheral has no command service', async function() {
  const peripheral = new FakePeripheral({});

  assert.equal(await clock.syncScaleClock(peripheral, 1700000000), false);
});

test('does nothing when the command characteristic is missing', async function() {
  const service = new FakeService(clock.COMMAND_SERVICE, {});
  const peripheral = new FakePeripheral({ [clock.COMMAND_SERVICE]: service });

  assert.equal(await clock.syncScaleClock(peripheral, 1700000000), false);
});

test('surfaces a failed write to the caller', async function() {
  const scale = buildScale();
  scale.characteristic.failure = new Error('write failed');

  await assert.rejects(
    clock.syncScaleClock(scale.peripheral, 1700000000),
    /write failed/
  );
});
