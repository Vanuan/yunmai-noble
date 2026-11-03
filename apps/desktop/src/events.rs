use std::io::{BufRead, BufReader};
use std::sync::mpsc::Sender;
use std::time::Duration;

use chrono::{SecondsFormat, Utc};
use serde::Deserialize;

use crate::api::Measurement;

/// A frame from the historian's `/api/events` relay.
#[derive(Debug, Clone)]
pub enum Event {
    /// A live weight while someone is on the scale.
    Measuring(LiveReading),
    /// The final reading, already shaped like a stored measurement.
    Completed(Measurement),
    /// The stream ended; the live value is no longer trustworthy.
    Disconnected,
}

#[derive(Debug, Clone, PartialEq)]
pub struct LiveReading {
    pub device_id: String,
    pub measured_at: String,
    pub received_at: String,
    pub weight_kg: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MeasuringPayload {
    measured_at: String,
    weight: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CompletedPayload {
    measured_at: String,
    user_id: i64,
    weight: i64,
    resistance: i64,
    fat_percentage: i64,
    historical: bool,
    firmware_version: i64,
}

// The v1 envelope is internally tagged by `type`; unrelated messages fall into
// `Other` so a new message type cannot break the stream.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type")]
enum Envelope {
    #[serde(rename = "measurement.measuring")]
    Measuring {
        #[serde(rename = "deviceId")]
        device_id: String,
        payload: MeasuringPayload,
    },
    #[serde(rename = "measurement.completed")]
    Completed {
        #[serde(rename = "deviceId")]
        device_id: String,
        payload: CompletedPayload,
    },
    #[serde(other)]
    Other,
}

fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// Parses one `data:` payload. `None` for message types the dashboard does not
/// use (hello, status, error) and for malformed JSON.
pub fn parse_event(data: &str) -> Option<Event> {
    let envelope: Envelope = serde_json::from_str(data).ok()?;

    match envelope {
        Envelope::Measuring { device_id, payload } => Some(Event::Measuring(LiveReading {
            device_id,
            measured_at: payload.measured_at,
            received_at: now_iso(),
            weight_kg: payload.weight as f64 / 100.0,
        })),

        Envelope::Completed { device_id, payload } => Some(Event::Completed(Measurement {
            // The next snapshot replaces this temporary row with the stored one.
            id: -1,
            device_id,
            scale_date: payload.measured_at,
            received_at: now_iso(),
            user_id: payload.user_id,
            weight_kg: payload.weight as f64 / 100.0,
            resistance: payload.resistance,
            fat_percentage: payload.fat_percentage,
            historical: payload.historical,
            firmware_version: Some(payload.firmware_version),
        })),

        Envelope::Other => None,
    }
}

/// Reads `/api/events` until the connection ends, forwarding parsed events.
/// The caller reconnects; this function does not.
pub fn read_stream(url: &str, tx: &Sender<Event>) -> Result<(), String> {
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(3))
        .build();
    let response = agent
        .get(url)
        .call()
        .map_err(|error| format!("event stream: {error}"))?;

    let mut lines = BufReader::new(response.into_reader()).lines();
    while let Some(line) = lines.next() {
        let line = line.map_err(|error| format!("event stream read: {error}"))?;
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        let data = data.strip_prefix(' ').unwrap_or(data);

        if let Some(event) = parse_event(data) {
            if tx.send(event).is_err() {
                // The UI is gone; stop reading.
                return Ok(());
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const MEASURING: &str = r#"{"v":1,"type":"measurement.measuring","deviceId":"scale-1","sentAt":"2026-11-01T10:00:01.000Z","payload":{"measuredAt":"2026-11-01T10:00:00.000Z","weight":741}}"#;
    const COMPLETED: &str = r#"{"v":1,"type":"measurement.completed","deviceId":"scale-1","sentAt":"2026-11-01T10:00:03.000Z","payload":{"measuredAt":"2026-11-01T10:00:00.000Z","userId":1,"weight":741,"resistance":165,"fatPercentage":2290,"historical":false,"firmwareVersion":31}}"#;

    #[test]
    fn parses_a_measuring_event() {
        match parse_event(MEASURING) {
            Some(Event::Measuring(reading)) => {
                assert_eq!(reading.device_id, "scale-1");
                assert_eq!(reading.measured_at, "2026-11-01T10:00:00.000Z");
                assert_eq!(reading.weight_kg, 7.41);
                assert!(reading.received_at.ends_with('Z'));
            }
            other => panic!("unexpected event: {other:?}"),
        }
    }

    #[test]
    fn converts_a_completed_event_into_a_measurement() {
        match parse_event(COMPLETED) {
            Some(Event::Completed(measurement)) => {
                assert_eq!(measurement.id, -1);
                assert_eq!(measurement.device_id, "scale-1");
                assert_eq!(measurement.scale_date, "2026-11-01T10:00:00.000Z");
                assert_eq!(measurement.user_id, 1);
                assert_eq!(measurement.weight_kg, 7.41);
                assert_eq!(measurement.resistance, 165);
                assert_eq!(measurement.fat_percentage, 2290);
                assert!(!measurement.historical);
                assert_eq!(measurement.firmware_version, Some(31));
            }
            other => panic!("unexpected event: {other:?}"),
        }
    }

    #[test]
    fn ignores_unused_and_malformed_events() {
        assert!(parse_event(
            r#"{"v":1,"type":"status","deviceId":"scale-1","sentAt":"2026-11-01T10:00:01.000Z","payload":{"bluetooth":"poweredOn","scanning":false,"connected":true,"peripheralName":"YUNMAI-SIM"}}"#
        )
        .is_none());
        assert!(parse_event("not json").is_none());
    }

    #[test]
    fn reads_events_from_an_sse_stream() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();

        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0u8; 1024];
            let _ = stream.read(&mut request);
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n: connected\n\n: ping\n\ndata: {MEASURING}\n\n"
            )
            .unwrap();
        });

        let (tx, rx) = std::sync::mpsc::channel();
        read_stream(&format!("http://{address}/api/events"), &tx).unwrap();
        server.join().unwrap();

        match rx.try_recv().expect("expected one event") {
            Event::Measuring(reading) => assert_eq!(reading.weight_kg, 7.41),
            other => panic!("unexpected event: {other:?}"),
        }
        assert!(rx.try_recv().is_err());
    }
}
