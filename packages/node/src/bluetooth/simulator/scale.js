'use strict';

const EventEmitter = require('events');
const packets = require('./packets');

const DEFAULT_OPTIONS = {
  weightKg: 72.4,
  startOffsetKg: 0.4,
  steps: 8,
  intervalMs: 300,
  cycleDelayMs: 5000,
  // A simulated scale must not produce readings on its own: without these,
  // subscribing starts a weighing and every finished weighing starts another.
  // Demos that want a live feed set `repeat = true` in their config.
  repeat: false,
  autoStart: false,
  userId: 1,
  resistance: 0,
  fatPercentage: 0,
  history: null
};

const SILENT_LOGGER = {
  log: function() {},
  error: function() {}
};

function currentTimeInSeconds() {
  return Math.floor(Date.now() / 1000);
}

function roundWeight(weightKg) {
  return Math.round(weightKg * 100) / 100;
}

function defaultHistory() {
  const now = currentTimeInSeconds();
  return [
    { date: now - (3 * 86400), weightKg: 72.4, userId: 1 },
    { date: now - (2 * 86400), weightKg: 72.1, userId: 1 },
    { date: now - 86400, weightKg: 71.8, userId: 1 }
  ];
}

// Simulation of a Yunmai scale below the GATT layer: it emits measuring and
// measured frames on ffe4 and interprets command frames written to ffe9.
class Scale extends EventEmitter {
  constructor(options) {
    super();
    this.options = Object.assign({}, DEFAULT_OPTIONS, options);
    this.logger = this.options.logger || SILENT_LOGGER;
    this.history = this.options.history || defaultHistory();
    this.unit = 'kg';
    this.userId = this.options.userId;
    this.profile = {
      height: 0,
      sex: 1,
      age: 0,
      waist: 0x55,
      bust: 0x5a,
      basisWeight: 0,
      unit: this.unit
    };
    this.powered = true;
    this.subscribed = false;
    this.running = false;
    this.lastWeightKg = null;
    this.timer = null;
    this.step = 0;
  }

  subscribe() {
    this.subscribed = true;
    if (this.options.autoStart && this.powered) this.start();
  }

  unsubscribe() {
    this.subscribed = false;
    this.stop();
  }

  start() {
    if (!this.powered || !this.subscribed || this.running) return false;
    clearTimeout(this.timer);
    this.timer = null;
    this.running = true;
    this.step = 0;
    this.logger.log('simulator: weighing started');
    this.schedule(this.options.intervalMs);
    return true;
  }

  stop() {
    const wasRunning = this.running;
    this.running = false;
    clearTimeout(this.timer);
    this.timer = null;
    if (wasRunning) this.logger.log('simulator: weighing stopped');
  }

  // Returns the response frames to emit. The vendor protocol has no ack
  // frames, so an accepted command simply answers with whatever the scale
  // would send (a version, a user echo, nothing at all).
  handleCommand(buffer) {
    let command;
    try {
      command = packets.parseCommand(buffer);
    } catch (error) {
      this.logger.error('simulator: invalid command: ' + error.message);
      return [];
    }

    if (!this.powered) {
      this.logger.error('simulator: ignoring command while powered off');
      return [];
    }

    switch (command.type) {
      case packets.CommandType.GET_PROTOCOL_VERSION:
        // The vendor app writes this on connect; on a real scale it starts a
        // weighing as well as reporting the protocol version.
        this.start();
        return [packets.buildProtocolVersionPacket()];
      case packets.CommandType.SET_USER:
        return this.handleSetUser(command.payload);
      case packets.CommandType.SET_TIME:
        return this.handleSetTime(command.payload);
      case packets.SimulatorCommand.START_MEASUREMENT:
        this.start();
        return [];
      case packets.SimulatorCommand.STOP_MEASUREMENT:
        this.stop();
        return [];
      case packets.SimulatorCommand.REQUEST_HISTORY:
        this.logger.log('simulator: sending ' + this.history.length + ' historical measurements');
        return this.historyPackets();
      default:
        this.logger.log('simulator: unsupported command 0x' + command.type.toString(16));
        return [];
    }
  }

  handleSetUser(payload) {
    if (payload.length < 14) {
      this.logger.error('simulator: SET_USER payload too short: ' + payload.length + ' bytes');
      return [];
    }

    const unit = payload[12] === 2 ? 'lb' : 'kg';
    this.userId = payload.readUInt32BE(1);
    this.profile = {
      height: payload[5],
      sex: payload[6],
      age: payload[7],
      waist: payload[8],
      bust: payload[9],
      basisWeight: payload.readUInt16LE(10),
      unit: unit
    };
    this.unit = unit;
    this.logger.log('simulator: user ' + this.userId + ' selected in ' + unit);

    return [packets.buildUserResponse(Object.assign(
      { id: this.userId, operation: payload[0] },
      this.profile
    ))];
  }

  // 0x1e sends nine payload bytes after the date; 0x1f adds timezone bytes at
  // offset 7. The simulator only needs the timestamp, so both are accepted.
  handleSetTime(payload) {
    if (payload.length < 4) {
      this.logger.error('simulator: SET_TIME payload too short: ' + payload.length + ' bytes');
      return [];
    }

    this.deviceTime = payload.readUInt32BE(0);
    this.logger.log('simulator: time set to ' + this.deviceTime);
    return [];
  }

  historyPackets() {
    const self = this;
    return this.history.map(function(measurement) {
      return packets.buildMeasuredPacket(Object.assign({
        historical: true,
        userId: self.userId
      }, measurement));
    });
  }

  // Control surface for the simulator node. It stays below the packet layer so
  // the web console drives the same code path as a real scale.
  state() {
    return {
      powered: this.powered,
      subscribed: this.subscribed,
      running: this.running,
      weightKg: this.options.weightKg,
      lastWeightKg: this.lastWeightKg,
      user: this.userId,
      unit: this.unit,
      step: this.step,
      steps: this.options.steps,
      repeat: this.options.repeat,
      intervalMs: this.options.intervalMs,
      history: this.history.length
    };
  }

  setPowered(powered) {
    this.powered = Boolean(powered);
    if (!this.powered) {
      this.stop();
    } else if (this.subscribed && this.options.autoStart) {
      this.start();
    }
    return this.state();
  }

  setWeightKg(weightKg) {
    this.options.weightKg = roundWeight(weightKg);
    return this.state();
  }

  setUser(userId) {
    this.userId = userId;
    return this.state();
  }

  setUnit(unit) {
    this.unit = unit;
    return this.state();
  }

  sendHistory() {
    const self = this;
    const packetsToSend = this.historyPackets();
    packetsToSend.forEach(function(packet) {
      self.emit('packet', packet);
    });
    return packetsToSend.length;
  }


  schedule(delayMs) {
    const self = this;
    this.timer = setTimeout(function() { self.tick(); }, delayMs);
  }

  tick() {
    this.timer = null;
    if (!this.running || !this.subscribed) return;

    if (this.step < this.options.steps) {
      const progress = this.options.steps === 0 ? 1 : this.step / this.options.steps;
      const weightKg = roundWeight(
        this.options.weightKg + this.options.startOffsetKg * (1 - progress)
      );
      this.step += 1;
      this.lastWeightKg = weightKg;
      this.emit('packet', packets.buildMeasuringPacket({
        date: currentTimeInSeconds(),
        weightKg: weightKg
      }));
      this.schedule(this.options.intervalMs);
      return;
    }

    this.finish();
  }

  finish() {
    this.running = false;
    this.lastWeightKg = this.options.weightKg;
    this.emit('packet', packets.buildMeasuredPacket({
      historical: false,
      date: currentTimeInSeconds(),
      userId: this.userId,
      weightKg: this.options.weightKg,
      resistance: this.options.resistance,
      fatPercentage: this.options.fatPercentage
    }));
    this.logger.log('simulator: measurement complete: ' + this.options.weightKg + ' kg');

    if (!this.options.repeat) return;

    const self = this;
    this.timer = setTimeout(function() {
      self.timer = null;
      if (self.subscribed) self.start();
    }, this.options.cycleDelayMs);
  }
}

module.exports = Scale;
module.exports.DEFAULT_OPTIONS = DEFAULT_OPTIONS;
