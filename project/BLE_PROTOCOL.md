# Yunmai BLE protocol (Mini / SE family)

Reverse-engineered from the M1301/M1502 packet notes (`pwnall`, `conoro`) and
the captures in openScale issue #71. This is what the simulator in
`packages/node/src/bluetooth/simulator` emits and what `packages/node/src/yunmai/protocol.js` parses.

GATT layout: service `ffe0` on notifications from `ffe4`, service `ffe5` for
commands written to `ffe9`. Device names: `YUNMAI-SIGNAL*`, `YUNMAI-ISM*`,
`YUNMAI-ISC2P*`, `YUNMAI-Scale-3`, `YUNMAI-ISSE*`.

## Framing

```
response:  0D | version | length | type    | payload… | checksum
command:   0D | length  | command         | payload… | checksum
```

- Every frame starts with `0x0D`.
- `length` is the size of the whole frame, including header and checksum.
- `checksum` is the XOR of every byte from offset 1 up to the checksum itself.
- `version` only appears in responses. Units answer with `0x13`, `0x1e` or
  `0x1f`; `0x1f` adds body fat to the final frame.

## Types

| Direction | Value | Meaning |
| --- | --- | --- |
| response | `0x01` | measuring (live weight) |
| response | `0x02` | measured (final) |
| response | `0x05` | protocol version |
| response | `0x06` | user record |
| command | `0x10` | set user |
| command | `0x11` | set time |
| command | `0x13` | get protocol version |

## Payloads

All multi-byte integers are big-endian unless stated.

- **Measuring** (6 bytes): `date u32` (Unix seconds), `weight u16` (kg × 100).
- **Measured** (15 bytes): `historical u8`, `date u32`, `userId u32`,
  `weight u16`, `resistance u16`, `fatPercentage u16` (percent × 100).
- **Measured, pre-0x1e** (13 bytes): the same record without `fatPercentage`.
- **User record** (13 bytes), as echoed by the scale: `operation u8`
  (1 add/update, 2 delete, 3 add/query), `userId u32`, `height u8` (cm),
  `sex u8` (1 male, 2 female), `age u8`, `waist u8`, `bust u8`,
  `basis u16LE`, `unit u8` (1 kg, 2 lb).
- **Set user** (14 bytes): the user record plus a trailing body-type byte. The
  M1301 notes say this is always `3`; openScale sends the user's activity level.
  The simulated scale ignores it.
- **Set time** (9 payload bytes, 13-byte frame): `date u32` followed by five
  zero bytes, the layout openScale sends
  (`0d 0d 11 <date> 00 00 00 00 00 <chk>`). The M1301 notes put a fractional
  second in the trailing bytes; the simulator accepts any payload of at least
  four bytes.
- **Get protocol version** (1 byte): `00`.
- **Read device time** (`0x17`): the SE answers
  `0D <version> 09 17 <date u32> <chk>`, e.g. `0d1e09176b1cc9cf71`. The vendor
  apps do not use it; it is handy for verifying that SET_TIME took effect.

`0x55` in the user record is the waist default; it is not a frame marker.

## Captures

```
measuring   0d 1f 0b 01 59 c6 15 2f 26 95 03
measured    0d 1f 14 02 00 59 c6 15 2f 23 d0 b6 32 26 95 00 a5 08 f2 37
user echo   0d 1f 12 06 01 23 d0 b6 32 af 01 19 55 5a 8d 26 01 6f
```

The final frame decodes as 98.77 kg, resistance 165, body fat 22.90 %, user
`0x23d0b632`. The user echo is height 175 cm, male, age 25, kg.

## Behaviour

- A weighing starts when someone steps on the scale. There is no start or stop
  command; the vendor app writes `GET_PROTOCOL_VERSION` (`0d 05 13 00 16`) on
  connect, which also begins a weighing on a subscribed device.
- Weight is always kg × 100, whatever the unit byte says. The unit byte only
  changes the scale's own display.
- Only weight, resistance and body fat are on the wire. Muscle, water, bone and
  protein are computed by the vendor app in a native library from the
  resistance and the user profile, and cannot be read from the scale.
- Mini/SE store no measurements, so history reads are a simulator test hook,
  not a hardware feature.
- The vendor protocol has no ack frames. An accepted command answers with a
  version, a user echo, or nothing.
- The node writes SET_TIME on connect so the scale stamps measurements with the
  host clock; the SE applies it immediately. Firmware that ignores the command
  can still report dates near the Unix epoch, so the node treats anything
  before 1980 as missing and stamps the measurement with the receive time.
- The final frame can be retransmitted. Repeats within 2 s and 0.01 kg of the
  previous reading are dropped, and zero-weight frames are ignored.
