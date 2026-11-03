#!/usr/bin/env node
'use strict';

const readline = require('readline');
const packets = require('../src/bluetooth/simulator/packets');
const protocol = require('../src/yunmai/protocol');
const simulator = require('../src/bluetooth/simulator');

const link = simulator.createLink({
  logger: console,
  autoStart: false,
  repeat: false
});

let peripheral = null;
let characteristic = null;
let shuttingDown = false;

// Profile echoed back by the simulated scale on a SET_USER command.
const profile = {
  id: 1,
  height: 175,
  sex: 1,
  age: 30,
  waist: 0x55,
  bust: 0x5a,
  basisWeight: 0,
  unit: 'kg'
};

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});
rl.setPrompt('simulator> ');

function describe(buffer) {
  let packet;
  try {
    packet = protocol.parsePacket(buffer);
  } catch (error) {
    return 'unparsable frame (' + buffer.length + ' bytes): ' + error.message;
  }

  try {
    if (packet.packetType === protocol.PacketType.MEASURING) {
      const measurement = protocol.parseWeightingProgress(packet.data);
      return 'measuring ' + (measurement.weight / 100).toFixed(2) + ' kg' +
        ' at ' + new Date(measurement.date * 1000).toISOString();
    }

    if (packet.packetType === protocol.PacketType.MEASURED) {
      const measurement = protocol.parseWeightingCompleted(packet.data);
      return (measurement.historicalInfo ? 'historical' : 'measured') + ' ' +
        (measurement.weight / 100).toFixed(2) + ' kg' +
        ', fat ' + measurement.fatPercentage +
        ', resistance ' + measurement.resistance +
        ', user ' + measurement.userId +
        ' at ' + new Date(measurement.date * 1000).toISOString();
    }

    if (packet.packetType === packets.ResponseType.PROTOCOL_VERSION) {
      return 'protocol version 0x' + packet.protocolVersion.toString(16);
    }

    if (packet.packetType === packets.ResponseType.USER) {
      return 'user ' + packet.data.readUInt32BE(1) + ' record';
    }
  } catch (error) {
    return 'unparsable ' + packet.packetType + ' frame: ' + error.message;
  }

  return 'packet type 0x' + packet.packetType.toString(16) +
    ' (protocol 0x' + packet.protocolVersion.toString(16) + ')';
}

function printHelp() {
  console.log([
    'start          begin a simulated weighing',
    'stop           stop the current weighing',
    'history        emit stored measurements',
    'version        ask for the protocol version',
    'time           send the current time to the scale',
    'unit kg|lb     select the unit in the user record',
    'user <id>      select the measurement user id',
    'disconnect     disconnect and exit',
    'quit           exit'
  ].join('\n'));
}

function fail(error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}

function sendFrame(frame) {
  if (!characteristic) {
    console.log('Not connected yet');
    return;
  }
  console.log('-> write      ' + frame.toString('hex'));
  characteristic.write(frame, function(error) {
    if (error) fail(error);
  });
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  if (characteristic) characteristic.unsubscribe();
  if (peripheral && peripheral.state !== 'disconnected') peripheral.disconnect();
  rl.close();
  process.exit(0);
}

function handleLine(line) {
  const parts = line.trim().split(/\s+/);
  const command = (parts[0] || '').toLowerCase();

  if (!command) return;
  if (command === 'help') return printHelp();
  if (command === 'quit' || command === 'exit') return shutdown();
  if (command === 'disconnect') return shutdown();

  if (command === 'start') return sendFrame(packets.buildCommand(packets.SimulatorCommand.START_MEASUREMENT));
  if (command === 'stop') return sendFrame(packets.buildCommand(packets.SimulatorCommand.STOP_MEASUREMENT));
  if (command === 'history') return sendFrame(packets.buildCommand(packets.SimulatorCommand.REQUEST_HISTORY));
  if (command === 'version') return sendFrame(packets.buildGetProtocolVersionCommand());
  if (command === 'time') {
    return sendFrame(packets.buildSetTimeCommand(Math.floor(Date.now() / 1000)));
  }

  if (command === 'unit') {
    const unit = (parts[1] || '').toLowerCase();
    if (unit !== 'kg' && unit !== 'lb') {
      console.log('Usage: unit kg|lb');
      return;
    }
    profile.unit = unit;
    return sendFrame(packets.buildSetUserCommand(profile));
  }

  if (command === 'user') {
    const userId = parseInt(parts[1], 10);
    if (isNaN(userId) || userId < 0 || userId > 0xffffffff) {
      console.log('Usage: user <id>');
      return;
    }
    profile.id = userId >>> 0;
    return sendFrame(packets.buildSetUserCommand(profile));
  }

  console.log('Unknown command: ' + command + ' (type "help")');
}

rl.on('line', function(line) {
  handleLine(line);
  if (!shuttingDown) rl.prompt();
});
rl.on('close', shutdown);

link.on('stateChange', function(state) {
  if (state === 'poweredOn') link.startScanning();
});

function findService(services, uuid) {
  return services.filter(function(service) { return service.uuid === uuid; })[0];
}

function discoverCharacteristic(service, uuid, callback) {
  service.discoverCharacteristics([uuid], function(error, characteristics) {
    if (error) return fail(error);
    if (!characteristics.length) return fail(new Error('Characteristic ' + uuid + ' not found'));
    callback(characteristics[0]);
  });
}

link.on('discover', function(found) {
  peripheral = found;
  console.log('Discovered ' + found.advertisement.localName);

  found.connect(function(error) {
    if (error) return fail(error);
    console.log('Connected');

    found.discoverServices(['ffe0', 'ffe5'], function(error, services) {
      if (error) return fail(error);

      const measurementService = findService(services, 'ffe0');
      const commandService = findService(services, 'ffe5');
      if (!measurementService) return fail(new Error('Service ffe0 not found'));
      if (!commandService) return fail(new Error('Service ffe5 not found'));

      discoverCharacteristic(measurementService, 'ffe4', function(measurement) {
        discoverCharacteristic(commandService, 'ffe9', function(command) {
          characteristic = command;

          measurement.on('data', function(data, isNotification) {
            const direction = isNotification ? '<- notify' : '<- read  ';
            console.log(direction + '   ' + data.toString('hex') + '  ' + describe(data));
          });

          measurement.subscribe(function(error) {
            if (error) return fail(error);
            console.log('Subscribed to ffe4. Type "help" for commands.');
            rl.prompt();
          });
        });
      });
    });
  });
});

process.on('SIGINT', shutdown);
