// TurnDot 2. One complete record fits in one 128-byte SDK message.
// All numbers are little endian. An acknowledgement means parsed/accepted, never "seen on the wrist".
use crate::{
    face,
    trip::{EXPIRE, State, Trip},
};
const HEADER: usize = 22;
pub const ACK: usize = 16;
pub const OK: u8 = 0;
pub const DUP: u8 = 1;
pub const REOPEN: u8 = 2;
pub const OLD: u8 = 3;
pub const LATE: u8 = 4;
pub const INVALID: u8 = 5;
pub struct Wire {
    session: u64,
    seq: u32,
    origin: u32,
    active: bool,
    last_result: u8,
}
impl Wire {
    pub const fn new() -> Self {
        Self {
            session: 0,
            seq: 0,
            origin: 0,
            active: false,
            last_result: INVALID,
        }
    }
    pub fn interrupt(&mut self) {
        self.active = false;
    }
    pub fn ingest(&mut self, t: &mut Trip, now: u32, m: &[u8]) -> Option<[u8; ACK]> {
        // Compatibility for the original desktop fixtures only before a session starts.
        if !m.starts_with(b"TD2") {
            if self.session == 0 {
                t.receive(now, m);
            }
            return None;
        }
        if m.len() < HEADER || m.len() > 128 {
            return None;
        }
        let session = u64::from_le_bytes(m[4..12].try_into().ok()?);
        let seq = u32::from_le_bytes(m[12..16].try_into().ok()?);
        let stamp = u32::from_le_bytes(m[16..20].try_into().ok()?);
        let ttl = u16::from_le_bytes(m[20..22].try_into().ok()?) as u32;
        let mut ack = [0u8; ACK];
        ack[..3].copy_from_slice(b"TA2");
        ack[4..].copy_from_slice(&m[4..16]);
        ack[3] = if session == 0 || t.state == State::Paused {
            REOPEN
        } else if m[3] == b'H' {
            if m.len() != HEADER || seq != 0 || stamp != 0 || ttl != 0 {
                INVALID
            } else if session < self.session {
                OLD
            } else if session == self.session {
                if self.active && self.seq == 0 {
                    DUP
                } else {
                    REOPEN
                }
            } else {
                self.session = session;
                self.seq = 0;
                self.origin = now;
                self.active = true;
                self.last_result = OK;
                t.resume();
                OK
            }
        } else if session < self.session {
            OLD
        } else if session != self.session || !self.active {
            REOPEN
        } else if seq < self.seq || seq == 0 {
            OLD
        } else if seq == self.seq {
            if self.last_result == OK {
                DUP
            } else {
                self.last_result
            }
        } else {
            // The initial HELLO establishes a relative clock, with a small skew allowance.
            let delay = now.wrapping_sub(self.origin).wrapping_sub(stamp) as i32;
            let body = &m[HEADER..];
            self.seq = seq;
            self.last_result = if delay < -500 || delay > 2000 || delay.max(0) as u32 >= ttl {
                t.receive(now, b"TD1|LOST");
                self.active = false;
                LATE
            } else if ttl > EXPIRE || !matches!(m[3], b'N' | b'D') {
                t.receive(now, b"TD1|CHECK");
                INVALID
            } else if matches!(
                body,
                b"TD1|STOP" | b"TD1|LOST" | b"TD1|REROUTE" | b"TD1|CHECK" | b"TD1|WAIT"
            ) {
                t.receive(now, body);
                OK
            } else if face::parse(body).is_none() {
                t.receive(now, b"TD1|CHECK");
                INVALID
            } else {
                let remaining = ttl - delay.max(0) as u32;
                t.accept(now, body, remaining, m[3] == b'D');
                OK
            };
            self.last_result
        };
        Some(ack)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const LEFT: &[u8] = b"TD1|WALK|LEFT|300|m|18:45|Park St";
    const RIGHT: &[u8] = b"TD1|WALK|RIGHT|100|m|18:47|Mall";
    fn f(id: u64, n: u32, ms: u32, ttl: u16, body: &[u8]) -> Vec<u8> {
        [
            if n == 0 { &b"TD2H"[..] } else { b"TD2N" },
            &id.to_le_bytes(),
            &n.to_le_bytes(),
            &ms.to_le_bytes(),
            &ttl.to_le_bytes(),
            body,
        ]
        .concat()
    }
    fn start() -> (Wire, Trip) {
        let mut w = Wire::new();
        let mut t = Trip::new();
        assert_eq!(w.ingest(&mut t, 10, &f(50, 0, 0, 0, b"")).unwrap()[3], OK);
        (w, t)
    }
    #[test]
    fn ordering() {
        let (mut w, mut t) = start();
        let a = f(50, 2, 10, 12000, LEFT);
        let ack = w.ingest(&mut t, 50, &a).unwrap();
        assert_eq!(&ack[..4], b"TA2\x00");
        assert_eq!(ack[4..], a[4..16]);
        assert_eq!(w.ingest(&mut t, 220, &a).unwrap()[3], DUP);
        assert_eq!(
            w.ingest(&mut t, 225, &f(50, 1, 5, 12000, RIGHT)).unwrap()[3],
            OLD
        );
        t.tick(12019);
        assert_eq!(t.state, State::Guide);
        t.tick(12020);
        assert_eq!(t.state, State::Lost);
        assert_eq!(w.ingest(&mut t, 12030, &a).unwrap()[3], DUP);
        assert_eq!(t.state, State::Lost);
    }
    #[test]
    fn pause_and_old_sessions() {
        let (mut w, mut t) = start();
        w.interrupt();
        t.pause();
        t.resume();
        assert_eq!(
            w.ingest(&mut t, 20, &f(50, 1, 0, 12000, RIGHT)).unwrap()[3],
            REOPEN
        );
        assert_eq!(w.ingest(&mut t, 21, &f(51, 0, 0, 0, b"")).unwrap()[3], OK);
        assert_eq!(
            w.ingest(&mut t, 22, &f(50, 2, 0, 12000, LEFT)).unwrap()[3],
            OLD
        );
        assert!(w.ingest(&mut t, 23, LEFT).is_none());
        assert_eq!(t.state, State::Waiting);
    }
    #[test]
    fn stale_packets() {
        let (mut w, mut t) = start();
        assert_eq!(
            w.ingest(&mut t, 600, &f(50, 1, 20, 500, LEFT)).unwrap()[3],
            LATE
        );
        assert_eq!(t.state, State::Lost);
        assert_eq!(
            w.ingest(&mut t, 601, &f(50, 2, 590, 12000, RIGHT)).unwrap()[3],
            REOPEN
        );
    }
    #[test]
    fn bad_and_short() {
        let (mut w, mut t) = start();
        let bad = f(50, 1, 10, 12000, b"TD1|WALK|LEFT|XX");
        for k in 0..HEADER {
            assert!(w.ingest(&mut t, 20, &bad[..k]).is_none());
        }
        assert_eq!(w.ingest(&mut t, 20, &bad).unwrap()[3], INVALID);
        assert_eq!(w.ingest(&mut t, 20, &bad).unwrap()[3], INVALID);
        assert_eq!(t.state, State::Check);
    }
}
