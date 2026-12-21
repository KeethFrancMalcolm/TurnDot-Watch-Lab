// One event-driven state machine for the app, SDK simulator and portable preview.
use crate::face::{self, Surface};
const SAMPLES: &str = include_str!("demo.txt");
pub const EXPIRE: u32 = 12_000;
const DETAIL_MS: u32 = 6_000;
const DEMO_MS: u32 = 880;
const TOUR: [u8; 30] = [
    0, 4, 8, 12, 15, 16, 24, 28, 32, 36, 40, 44, 48, 49, 65, 81, 97, 98, 102, 106, 110, 113, 114,
    118, 122, 126, 130, 134, 138, 146,
];
#[derive(PartialEq, Eq, Clone, Copy, Debug)]
pub enum State {
    Start,
    Guide,
    Lost,
    Recalculating,
    Check,
    Ended,
    Paused,
    Waiting,
}
pub struct Trip {
    pub state: State,
    bytes: [u8; 128],
    len: usize,
    updated: u32,
    detail: Option<u32>,
    demo: Option<usize>,
    simulated: bool,
    dirty: bool,
}
impl Trip {
    pub const fn new() -> Self {
        Self {
            state: State::Start,
            bytes: [0; 128],
            len: 0,
            updated: 0,
            detail: None,
            demo: None,
            simulated: false,
            dirty: true,
        }
    }
    fn cue(&self) -> &[u8] {
        &self.bytes[..self.len]
    }
    fn hide(&mut self, state: State) {
        self.dirty |= self.state != state;
        self.bytes.fill(0);
        self.len = 0;
        self.state = state;
        self.demo = None;
        self.simulated = false;
        self.detail = None;
    }
    pub fn pause(&mut self) {
        self.hide(State::Paused);
    }
    pub fn resume(&mut self) {
        self.hide(State::Waiting);
        self.dirty = true;
    }
    pub fn receive(&mut self, now: u32, msg: &[u8]) {
        if self.state == State::Paused {
            return;
        }
        if self.demo.take().is_some() {
            self.detail = None;
            self.dirty = true;
        }
        match msg {
            b"TD1|WAIT" => self.hide(State::Waiting),
            b"TD1|STOP" => self.hide(State::Ended),
            b"TD1|LOST" => self.hide(State::Lost),
            b"TD1|REROUTE" => self.hide(State::Recalculating),
            _ => self.set_cue(now, msg),
        }
    }
    pub fn accept(&mut self, now: u32, body: &[u8], remaining: u32, demo: bool) {
        self.receive(now, body);
        self.dirty |= self.simulated != demo;
        self.simulated = demo;
        self.updated = now.wrapping_sub(EXPIRE - remaining.min(EXPIRE));
    }
    fn set_cue(&mut self, now: u32, msg: &[u8]) {
        let Some([mode, act, n, unit, _, road]) = face::parse(msg) else {
            self.hide(State::Check);
            return;
        };
        // Changed maneuvers, transit exits, and near turns override the ETA page.
        if self.detail.is_some() {
            let changed = match face::parse(self.cue()) {
                Some([om, oa, _, _, _, oroad]) => mode != om || act != oa || road != oroad,
                None => true,
            };
            let near = match unit {
                "m" => n.parse::<u32>().is_ok_and(|v| v <= 30),
                "ft" => n.parse::<u32>().is_ok_and(|v| v <= 100),
                _ => false,
            };
            if changed || near {
                self.detail = None;
                self.dirty = true;
            }
        }
        if self.cue() != msg {
            self.bytes.fill(0);
            self.bytes[..msg.len()].copy_from_slice(msg);
            self.len = msg.len();
            self.dirty = true;
        }
        self.updated = now;
        self.state = State::Guide;
    }
    pub fn turn(&mut self, now: u32, delta: i16) {
        self.tick(now);
        if self.state != State::Guide || delta == 0 {
            return;
        }
        let detail = delta > 0;
        self.dirty |= detail != self.detail.is_some();
        self.detail = detail.then_some(now);
    }
    pub fn tap(&mut self, now: u32) {
        match self.state {
            State::Start => self.sample(now, 0),
            State::Guide => self.turn(now, if self.detail.is_some() { -1 } else { 1 }),
            _ => {}
        }
    }
    fn sample(&mut self, now: u32, index: usize) {
        let Some(&line) = TOUR.get(index) else {
            self.hide(State::Start);
            return;
        };
        if let Some(cue) = SAMPLES.lines().nth(line as usize) {
            self.demo = Some(index);
            self.set_cue(now, cue.as_bytes());
        } else {
            self.hide(State::Check);
        }
    }
    pub fn tick(&mut self, now: u32) {
        if self.state != State::Guide {
            return;
        }
        let age = now.wrapping_sub(self.updated);
        if let Some(i) = self.demo {
            if age >= DEMO_MS {
                self.sample(now, i + 1);
            }
        } else if age >= EXPIRE {
            self.hide(State::Lost);
        }
        if self
            .detail
            .is_some_and(|t| now.wrapping_sub(t) >= DETAIL_MS)
        {
            self.detail = None;
            self.dirty = true;
        }
    }
    #[allow(dead_code)]
    pub fn details_visible(&self) -> bool {
        self.detail.is_some()
    }
    pub fn wait(&self, now: u32) -> u32 {
        if self.state != State::Guide {
            return u32::MAX;
        }
        let lifetime = if self.demo.is_some() { DEMO_MS } else { EXPIRE };
        let mut wait = lifetime.saturating_sub(now.wrapping_sub(self.updated));
        if let Some(start) = self.detail {
            wait = wait.min(DETAIL_MS.saturating_sub(now.wrapping_sub(start)));
        }
        wait
    }
    pub fn render(&mut self, s: &mut impl Surface) -> bool {
        if !self.dirty || self.state == State::Paused {
            return false;
        }
        self.dirty = false;
        if self.state == State::Guide {
            face::paint(
                s,
                self.cue(),
                self.demo.is_some() || self.simulated,
                self.detail.is_some(),
            );
        } else {
            face::status(s, self.state);
        }
        true
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    const A: &[u8] = b"TD1|DRIVE|LEFT|450|m|19:05|Duplication Rd";
    const B: &[u8] = b"TD1|DRIVE|LEFT|225|m|19:06|Duplication Rd";
    const C: &[u8] = b"TD1|DRIVE|RIGHT|150|m|19:06|Park St";
    #[test]
    fn all_samples() {
        let mut t = Trip::new();
        for line in SAMPLES.lines() {
            assert!(face::parse(line.as_bytes()).is_some(), "{line}");
        }
        t.tap(0);
        for i in 0..TOUR.len() {
            assert_eq!(t.demo, Some(i));
            t.tick((i + 1) as u32 * DEMO_MS);
        }
        assert_eq!(t.state, State::Start);
    }
    #[test]
    fn live_wins() {
        let mut t = Trip::new();
        t.tap(2);
        t.turn(3, 1);
        t.receive(4, A);
        t.tick(5000);
        assert_eq!(t.demo, None);
        assert_eq!(t.detail, None);
        assert_eq!(t.cue(), A);
        t.receive(5100, b"TD1|STOP");
        t.tap(5150);
        assert_eq!(t.state, State::Ended);
        assert!(t.cue().is_empty());
    }
    #[test]
    fn relative_deadlines() {
        let mut t = Trip::new();
        t.receive(500, A);
        t.turn(1000, 1);
        t.receive(6000, B);
        assert_eq!(t.detail, Some(1000));
        assert_eq!(t.wait(6000), 1000);
        t.tick(7000);
        assert!(t.detail.is_none());
        assert_eq!(t.wait(7000), 11000);
        t.turn(17100, 1);
        assert_eq!(t.wait(17100), 900);
        t.tick(17999);
        assert_eq!(t.state, State::Guide);
        t.tick(18000);
        assert_eq!(t.state, State::Lost);
        assert!(t.bytes.iter().all(|&v| v == 0));
    }
    #[test]
    fn override_and_urgency() {
        let mut t = Trip::new();
        t.receive(0, A);
        t.turn(20, 1);
        t.receive(100, C);
        assert!(t.detail.is_none());
        t.turn(200, 1);
        t.receive(300, b"TD1|DRIVE|RIGHT|30|m|19:06|Park St");
        assert!(t.detail.is_none());
    }
    #[test]
    fn pause_clears() {
        let mut t = Trip::new();
        t.receive(30, A);
        t.pause();
        t.receive(40, B);
        assert_eq!(t.wait(41), u32::MAX);
        t.resume();
        assert!(t.cue().is_empty());
        assert_eq!(t.state, State::Waiting);
        t.receive(60, C);
        assert_eq!(t.cue(), C);
    }
    #[test]
    fn reject_clears() {
        let mut t = Trip::new();
        for (msg, expect) in [
            (&b"TD1|LOST"[..], State::Lost),
            (b"TD1|REROUTE", State::Recalculating),
            (b"", State::Check),
            (&[97; 129], State::Check),
        ] {
            t.receive(0, A);
            t.receive(1, msg);
            t.tap(6);
            assert_eq!(t.state, expect);
            assert_eq!(t.len, 0);
        }
    }
    #[test]
    fn clock_wrap() {
        let mut t = Trip::new();
        t.receive(u32::MAX - 499, A);
        t.tick(11499);
        assert_eq!(t.state, State::Guide);
        t.tick(11500);
        assert_eq!(t.state, State::Lost);
    }
}
