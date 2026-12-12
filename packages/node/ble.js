var noble = require('./src/bluetooth').createLink();
var protocol = require('./src/yunmai/protocol');
var normalize = require('./src/yunmai/normalize');
var clock = require('./src/yunmai/clock');
var messages = require('./src/yunmai/messages');
const WebSocket = require('ws');

const wsPort = Number(process.env.WS_PORT) || 8080;
const deviceId = process.env.NODE_ID || 'yunmai-noble';
const capabilities = [
  'measurement.measuring',
  'measurement.completed',
  'status',
  'error'
];

var simulatorControl = null;
var simulatorControlPort = Number(process.env.SIMULATOR_CONTROL_PORT) || 0;
if (simulatorControlPort && typeof noble.control === 'function') {
  simulatorControl = require('./src/bluetooth/simulator/control').startControlServer({
    port: simulatorControlPort,
    control: noble.control(),
    logger: console
  });
}

const wss = new WebSocket.Server({ port: wsPort });
let bluetoothState = 'unknown';
let scanning = false;
let peripheralName = null;
let connectedPeripheral;
let lastCompleted = null;

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

const broadcast = function broadcast(message) {
  const stringData = JSON.stringify(message);
  wss.clients.forEach(function each(client) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(stringData);
    }
  });
};

function broadcastStatus() {
  broadcast(messages.buildStatusMessage(deviceId, {
    bluetooth: bluetoothState,
    scanning: scanning,
    connected: Boolean(connectedPeripheral),
    peripheralName: peripheralName
  }));
}

wss.on('connection', function(socket) {
  send(socket, messages.buildHelloMessage(deviceId, capabilities));
  send(socket, messages.buildStatusMessage(deviceId, {
    bluetooth: bluetoothState,
    scanning: scanning,
    connected: Boolean(connectedPeripheral),
    peripheralName: peripheralName
  }));
});

noble.on('stateChange', function(state) {
  console.log('Bluetooth', state);
  bluetoothState = state;
  if (state === 'poweredOn') {
    scanning = true;
    noble.startScanning();
  } else {
    scanning = false;
    noble.stopScanning();
  }
  broadcastStatus();
});

noble.on('discover', function(peripheral) {
  console.log('Looking for peripheral...')
  var advertisement = peripheral.advertisement;
  var localName = advertisement.localName;
  if(localName && localName.includes('YUNMAI')) {
    console.log('Yunmai scales detected')
    scanning = false;
    noble.stopScanning();
    peripheralName = localName;
    broadcastStatus();
    explore(peripheral);
  }
});

const discoverCharacteristics = (service, charUUIDs) => {
  return new Promise((resolve, reject) => {
    service.discoverCharacteristics(charUUIDs, function(error, chars) {
      if(error) { reject(error); } else { resolve(chars); }
    })
  });
}

const discoverServices = (peripheral, serviceUUIDs) => {
  return new Promise((resolve, reject) => {
    peripheral.discoverServices(serviceUUIDs, function(error, services) {
      if(error) { reject(error); } else { resolve(services); }
    })
  });
}

function explore(peripheral) {
  lastCompleted = null;

  peripheral.on('disconnect', function() {
    connectedPeripheral = null;
    peripheralName = null;
    broadcastStatus();
    setTimeout(function() { process.exit(0); }, 50);
  });

  peripheral.connect(function(error) {
    connectedPeripheral = peripheral;
    peripheralName = peripheral.advertisement.localName;
    broadcastStatus();
    discoverServices(peripheral, ['ffe0']).then((services) => {
      if(services.length > 0) {
        return services[0];
      } else { throw new Error('Service not found') }
    }).then((weightService) => {
      return discoverCharacteristics(weightService, ['ffe4']).then((chars) => {
        if(chars.length > 0) {
          return chars[0];
        } else { throw new Error('Characteristic not found') }
      });
    }).then((characteristic) => {
      characteristic.on('data', function(data, isNotification) {
        if(isNotification) {
          if(data !== null) {
            try {
              handleWeighting(data);
            } catch (error) {
              // A truncated or corrupt frame must not take the driver down
              // with it; drop it and keep listening.
              console.log('Ignoring malformed frame:', error.message || error);
            }
          }
        }
      });
      characteristic.subscribe((error) => { if(error) console.log(error); });
      console.log('Waiting for weighting...')
      clock.syncScaleClock(peripheral).then(function(synced) {
        if(synced) console.log('Scale clock synced');
      }).catch(function(error) {
        console.log('Could not sync scale clock:', error.message || error);
      });
    }).then(() => {
    }).catch((err) => {
      console.log('error', err);
      broadcast(messages.buildErrorMessage(deviceId, 'ble_error', String(err)));
    });
  });
}


function handleWeighting(data) {
  const packet = protocol.parsePacket(data);
  if(packet.packetType === protocol.PacketType.MEASURING) {
    const measuring = normalize.normalizeMeasurement(
      protocol.parseWeightingProgress(packet.data)
    );
    if(!measuring) return;
    display(measuring);
    broadcast(messages.buildMeasuringMessage(deviceId, measuring));
  } else if(packet.packetType === protocol.PacketType.MEASURED) {
    const measured = normalize.normalizeMeasurement(
      protocol.parseWeightingCompleted(packet.data)
    );
    if(!measured) return;
    if(normalize.isDuplicateMeasurement(measured, lastCompleted)) {
      console.log('Ignoring duplicate measurement');
      return;
    }
    lastCompleted = measured;
    display(measured);
    broadcast(messages.buildCompletedMessage(deviceId, measured, packet.protocolVersion));
  } else {
    broadcast(messages.buildErrorMessage(
      deviceId,
      'unsupported_packet',
      'Packet type ' + packet.packetType + ' is not supported'
    ));
  }
}

function display(data) {
  if(data.historicalInfo === 1) { console.log('Historical'); }
  if(data.userId) { console.log(`User: ${data.userId}`) }
  if(data.resistance) { console.log(`Resistance: ${data.resistance}`) }
  if(data.fatPercentage) { console.log(`Fat: ${data.fatPercentage}`) }
  console.log(`[${new Date(data.date*1000)}] ${data.weight / 100} kg`);
}

var shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  if (simulatorControl) {
    simulatorControl.close();
    simulatorControl = null;
  }

  // Do not hang forever if a disconnect never completes.
  var force = setTimeout(function() { process.exit(0); }, 1000);
  if (force.unref) force.unref();

  if (connectedPeripheral) {
    console.log('Disconnecting...');
    connectedPeripheral.disconnect();
  } else {
    process.exit(0);
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGHUP', shutdown);

// The suite holds stdin open and closes it when it exits. Without this, a
// suite killed abruptly can leave a driver holding its WebSocket and control
// ports, which then breaks the next run.
if (process.env.SUITE_MANAGED === '1' && process.stdin) {
  process.stdin.on('end', shutdown);
  process.stdin.on('close', shutdown);
  process.stdin.resume();
}
