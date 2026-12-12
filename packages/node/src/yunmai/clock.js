'use strict';

const protocol = require('./protocol');

const COMMAND_SERVICE = 'ffe5';
const COMMAND_CHARACTERISTIC = 'ffe9';

function discoverServices(peripheral, uuids) {
  return new Promise(function(resolve, reject) {
    peripheral.discoverServices(uuids, function(error, services) {
      if (error) { reject(error); } else { resolve(services); }
    });
  });
}

function discoverCharacteristics(service, uuids) {
  return new Promise(function(resolve, reject) {
    service.discoverCharacteristics(uuids, function(error, characteristics) {
      if (error) { reject(error); } else { resolve(characteristics); }
    });
  });
}

function write(characteristic, data) {
  return new Promise(function(resolve, reject) {
    characteristic.write(data, false, function(error) {
      if (error) { reject(error); } else { resolve(); }
    });
  });
}

/**
 * Set the scale's clock over 0xFFE9. Returns false when the peripheral has no
 * command service/characteristic, and rejects only when the write itself fails.
 * Callers treat the whole operation as best effort: firmware that ignores the
 * command still gets the receive-time fallback in normalize.js.
 */
function syncScaleClock(peripheral, nowSeconds) {
  const seconds = nowSeconds === undefined
    ? Math.floor(Date.now() / 1000)
    : nowSeconds;

  return discoverServices(peripheral, [COMMAND_SERVICE])
    .then(function(services) {
      if (!services || services.length === 0) return false;
      return discoverCharacteristics(services[0], [COMMAND_CHARACTERISTIC])
        .then(function(characteristics) {
          if (!characteristics || characteristics.length === 0) return false;
          return write(
            characteristics[0],
            protocol.buildSetTimeCommand(seconds)
          ).then(function() { return true; });
        });
    });
}

module.exports = {
  COMMAND_SERVICE,
  COMMAND_CHARACTERISTIC,
  syncScaleClock
};
