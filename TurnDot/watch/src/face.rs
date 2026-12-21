pub trait Surface {
    fn rect(&mut self, x: i16, y: i16, w: u16, h: u16, color: u16);
}
const W: u16 = 0xffff;
const H: u16 = 0xfaa5;
const GRAY: u16 = 0xbdf7;
const GLYPHS: [[u8; 5]; 36] = [
    [126, 9, 9, 9, 126],
    [127, 73, 73, 73, 54],
    [62, 65, 65, 65, 34],
    [127, 65, 65, 34, 28],
    [127, 73, 73, 73, 65],
    [127, 9, 9, 9, 1],
    [62, 65, 73, 73, 122],
    [127, 8, 8, 8, 127],
    [65, 65, 127, 65, 65],
    [32, 64, 64, 64, 63],
    [127, 8, 20, 34, 65],
    [127, 64, 64, 64, 64],
    [127, 2, 12, 2, 127],
    [127, 4, 8, 16, 127],
    [62, 65, 65, 65, 62],
    [127, 9, 9, 9, 6],
    [62, 65, 81, 33, 94],
    [127, 9, 25, 41, 70],
    [38, 73, 73, 73, 50],
    [1, 1, 127, 1, 1],
    [63, 64, 64, 64, 63],
    [31, 32, 64, 32, 31],
    [127, 32, 24, 32, 127],
    [99, 20, 8, 20, 99],
    [3, 4, 120, 4, 3],
    [97, 81, 73, 69, 67],
    [62, 65, 65, 65, 62],
    [0, 66, 127, 64, 0],
    [98, 81, 73, 73, 70],
    [34, 65, 73, 73, 54],
    [24, 20, 18, 127, 16],
    [39, 69, 69, 69, 57],
    [62, 73, 73, 73, 50],
    [1, 113, 9, 5, 3],
    [54, 73, 73, 73, 54],
    [38, 73, 73, 73, 62],
];
fn text(s: &mut impl Surface, word: &str, center: i16, y: i16, pitch: i16, color: u16) {
    let mut x = center - (word.len() as i16 * 6 - 1) * pitch / 2;
    for b in word.bytes().map(|v| v.to_ascii_uppercase()) {
        let cols = match b {
            b'A'..=b'Z' => GLYPHS[(b - b'A') as usize],
            b'0'..=b'9' => GLYPHS[26 + (b - b'0') as usize],
            b':' => [0, 0, 36, 0, 0],
            b'.' => [0, 0, 64, 0, 0],
            b'-' => [8; 5],
            b' ' => [0; 5],
            b'&' => [50, 77, 89, 34, 80],
            b',' => [0, 64, 32, 0, 0],
            b'\'' => [0, 0, 3, 0, 0],
            b'/' => [32, 16, 8, 4, 2],
            _ => [2, 1, 81, 9, 6],
        };
        let size = if pitch >= 4 && pitch < 7 {
            pitch - 1
        } else {
            pitch
        } as u16;
        for (i, col) in cols.iter().enumerate() {
            for j in 0..7 {
                if col & (1 << j) != 0 {
                    if pitch >= 8 {
                        circle(
                            s,
                            x + i as i16 * pitch + pitch / 2,
                            y + j * pitch + pitch / 2,
                            (pitch - 1) / 2,
                            color,
                        )
                    } else {
                        s.rect(x + i as i16 * pitch, y + j * pitch, size, size, color)
                    }
                }
            }
        }
        x += 6 * pitch;
    }
}
fn circle(s: &mut impl Surface, x: i16, y: i16, r: i16, c: u16) {
    let mut w = r;
    for i in 0..=r {
        while w * w + i * i > r * r {
            w -= 1
        }
        s.rect(x - w, y + i, (w * 2 + 1) as u16, 1, c);
        if i > 0 {
            s.rect(x - w, y - i, (w * 2 + 1) as u16, 1, c)
        }
    }
}
const ARC: [(i16, i16); 19] = [
    (0, 218),
    (19, 217),
    (38, 215),
    (56, 211),
    (75, 205),
    (92, 198),
    (109, 189),
    (125, 179),
    (140, 167),
    (154, 154),
    (167, 140),
    (179, 125),
    (189, 109),
    (198, 92),
    (205, 75),
    (211, 56),
    (215, 38),
    (217, 19),
    (218, 0),
];
fn rim(s: &mut impl Surface, lit: usize) {
    // Keep the upper centre clear. Some loaders draw a clock over this area.
    for n in 3..70 {
        let bright = (n - 3) * 72 < lit * 67;
        let (x, y) = ARC[n % 18];
        let (a, b) = match n / 18 {
            0 => (x, -y),
            1 => (y, x),
            2 => (-x, y),
            _ => (-y, -x),
        };
        circle(
            s,
            233 + a,
            233 + b,
            if bright { 4 } else { 3 },
            if bright { H } else { 0x2945 },
        );
    }
}
// Rotate one rounded V for left, ahead, and right.
fn chevron(s: &mut impl Surface, x: i16, y: i16, length: i16, d: i16) {
    for n in -length - 9..=length + 9 {
        let r = n.abs();
        let start = (r - 18).max(-r);
        let end = (r + 18).min(2 * length - r);
        let width = (end - start + 1) as u16;
        match d {
            0 => s.rect(x + n, y + start, 1, width, W),
            1 => s.rect(x - end, y + n, width, 1, W),
            _ => s.rect(x + start, y + n, width, 1, W),
        }
    }
    circle(s, x, y, 13, W);
    for side in [-length, length] {
        if d == 0 {
            circle(s, x + side, y + length, 13, W)
        } else {
            circle(s, x - d * length, y + side, 13, W)
        }
    }
}
fn symbol(s: &mut impl Surface, act: &str) {
    if let Some(heading) = act.strip_prefix("HEAD ") {
        let short = match heading {
            "NORTH" | "N" => "N",
            "NORTHEAST" | "NE" => "NE",
            "EAST" | "E" => "E",
            "SOUTHEAST" | "SE" => "SE",
            "SOUTH" | "S" => "S",
            "SOUTHWEST" | "SW" => "SW",
            "WEST" | "W" => "W",
            "NORTHWEST" | "NW" => "NW",
            _ => "?",
        };
        circle(s, 233, 169, 65, W);
        circle(s, 233, 169, 60, 0);
        circle(s, 233, 104, 8, H);
        text(s, short, 233, 141, 8, W);
        return;
    }
    match act {
        "LEFT" | "RIGHT" | "SHARP LEFT" | "SHARP RIGHT" => {
            let d = if act.ends_with("LEFT") { -1 } else { 1 };
            // A thick, rounded elbow with an open chevron. Mirror around the centre.
            let x = 233 - d * 63;
            s.rect(x - 13, 176, 27, 53, W);
            circle(s, x, 229, 13, W);
            for i in 0..=18 {
                let (a, b) = ARC[i];
                let cx = x + d * (38 - b * 38 / 218);
                let cy = 176 - a * 38 / 218;
                if i > 0 && i < 18 {
                    circle(s, cx, cy, 13, W)
                }
            }
            s.rect(if d > 0 { 208 } else { 165 }, 125, 94, 27, W);
            chevron(s, 233 + d * 69, 138, 43, d);
        }
        "STRAIGHT" | "KEEP LEFT" | "KEEP RIGHT" | "SLIGHT LEFT" | "SLIGHT RIGHT" | "BEAR RIGHT"
        | "BEAR LEFT" => {
            let d = if act.ends_with("LEFT") {
                -1
            } else if act.ends_with("RIGHT") {
                1
            } else {
                0
            };
            if d == 0 {
                s.rect(219, 111, 29, 123, W);
                circle(s, 233, 233, 14, W);
                chevron(s, 233, 104, 56, 0);
            } else {
                for i in 0..88 {
                    s.rect(233 + d * (i - 52) - 15, 224 - i, 31, 3, W)
                }
                for i in 0i16..83 {
                    let w = 83 - i;
                    s.rect(if d == 1 { 301 - w } else { 165 }, 102 + i, w as u16, 1, W)
                }
            }
        }
        "BOARD" | "GET OFF AT" | "RIDE" | "ALIGHT AT" => {
            s.rect(173, 118, 120, 88, W);
            s.rect(191, 100, 84, 125, W);
            for x in [191, 275] {
                for y in [118, 206] {
                    circle(s, x, y, 18, W)
                }
            }
            s.rect(185, 125, 96, 54, 0);
            s.rect(212, 109, 42, 7, 0);
            for x in [195, 271] {
                circle(s, x, 201, 9, 0);
                s.rect(x - 10, 220, 20, 16, W);
                circle(s, x, 237, 9, W)
            }
        }
        "CONTINUE" | "TAKE RAMP" | "MERGE" => {
            for x in [186, 270] {
                s.rect(x, 103, 10, 125, W);
            }
            for y in [103, 150, 197] {
                s.rect(228, y, 10, 30, W);
            }
        }
        x if x == "ROUNDABOUT" || x.ends_with(" EXIT") => {
            circle(s, 233, 163, 67, W);
            circle(s, 233, 163, 50, 0);
            if let Some(num) = x.strip_suffix(" EXIT") {
                text(s, &num[..num.len() - 2], 233, 136, 8, H);
            }
        }
        "U-TURN" => {
            circle(s, 233, 158, 69, W);
            circle(s, 233, 158, 43, 0);
            s.rect(163, 158, 141, 76, 0);
            s.rect(276, 158, 27, 75, W);
            circle(s, 289, 233, 13, W);
            s.rect(164, 158, 27, 55, W);
            for n in -37i16..=37 {
                s.rect(177 + n, 200 - n.abs(), 1, 34, W)
            }
        }
        "ARRIVED" => {
            for i in -55i16..=65 {
                s.rect(230 + i, 190 - (i + 18).abs(), 22, 22, W)
            }
        }
        _ => {
            circle(s, 233, 165, 62, W);
            circle(s, 233, 165, 50, 0);
            s.rect(226, 129, 15, 49, W);
            circle(s, 233, 197, 8, H);
        }
    }
}
pub fn parse(packet: &[u8]) -> Option<[&str; 6]> {
    if packet.len() > 128 || packet.iter().any(|&b| !(32..=126).contains(&b)) {
        return None;
    }
    let mut f = core::str::from_utf8(packet).ok()?.split('|');
    if f.next()? != "TD1" {
        return None;
    }
    let a = [
        f.next()?,
        f.next()?,
        f.next()?,
        f.next()?,
        f.next()?,
        f.next()?,
    ];
    if f.next().is_some()
        || a[0].is_empty()
        || a[1].is_empty()
        || a[4].len() != 5
        || a[4].as_bytes()[2] != b':'
    {
        return None;
    }
    for (v, limit) in a.iter().zip([8, 20, 8, 6, 5, 19]) {
        if v.len() > limit {
            return None;
        }
    }
    if !a[2].bytes().all(|b| b.is_ascii_digit() || b == b'.') {
        return None;
    }
    if !matches!(a[3], "" | "m" | "km" | "mi" | "ft" | "stop" | "stops") {
        return None;
    }
    if a[2].is_empty() != a[3].is_empty()
        || (!a[2].is_empty() && a[2].split('.').any(str::is_empty))
        || a[2].matches('.').count() > 1
    {
        return None;
    }
    let t = a[4].as_bytes();
    if a[4] != "--:--"
        && (!t[..2].iter().chain(&t[3..]).all(u8::is_ascii_digit)
            || &t[..2] > b"23"
            || &t[3..] > b"59")
    {
        return None;
    }
    if !matches!(a[0], "MAPS" | "DRIVE" | "TRANSIT" | "WALK" | "DEMO") {
        return None;
    }
    let action = a[1];
    let heading = action.strip_prefix("HEAD ").is_some_and(|v| {
        matches!(
            v,
            "NORTH"
                | "SOUTH"
                | "EAST"
                | "WEST"
                | "NORTHEAST"
                | "SOUTHEAST"
                | "NORTHWEST"
                | "SOUTHWEST"
                | "N"
                | "NE"
                | "E"
                | "SE"
                | "S"
                | "SW"
                | "W"
                | "NW"
        )
    });
    let exit = action.strip_suffix(" EXIT").is_some_and(|v| {
        if !(3..=4).contains(&v.len()) {
            return false;
        }
        let (n, suf) = v.split_at(v.len() - 2);
        n.parse::<u8>().is_ok_and(|i| (1..=99).contains(&i))
            && matches!(suf, "ST" | "ND" | "RD" | "TH")
    });
    let transit = matches!(action, "BOARD" | "GET OFF AT" | "ALIGHT AT" | "RIDE");
    if !heading
        && !exit
        && !transit
        && !matches!(
            action,
            "LEFT"
                | "RIGHT"
                | "STRAIGHT"
                | "BEAR LEFT"
                | "BEAR RIGHT"
                | "KEEP LEFT"
                | "KEEP RIGHT"
                | "SLIGHT LEFT"
                | "SLIGHT RIGHT"
                | "SHARP LEFT"
                | "SHARP RIGHT"
                | "MERGE"
                | "TAKE RAMP"
                | "ROUNDABOUT"
                | "CONTINUE"
                | "U-TURN"
                | "ARRIVED"
        )
    {
        return None;
    }
    if (transit && a[0] != "TRANSIT") || (action == "ARRIVED" && !a[2].is_empty()) {
        return None;
    }
    if matches!(a[3], "stop" | "stops") && (!transit || a[2].parse::<u16>().is_err()) {
        return None;
    }
    Some(a)
}
#[cfg(not(any(target_os = "none", wp2_sim, target_arch = "wasm32")))]
pub fn draw(s: &mut impl Surface, packet: &[u8]) -> bool {
    paint(s, packet, false, false)
}
#[cfg(not(any(target_os = "none", wp2_sim, target_arch = "wasm32")))]
pub fn draw_demo(s: &mut impl Surface, packet: &[u8]) -> bool {
    paint(s, packet, true, false)
}
use crate::trip::State;
pub fn status(s: &mut impl Surface, state: State) {
    s.rect(0, 0, 466, 466, 0);
    rim(s, 0);
    let (title, note) = match state {
        State::Start => ("TURN.DOT", "TAP FOR DEMO"),
        State::Lost => ("UPDATE LOST", "CHECK PHONE"),
        State::Ended => ("TRIP ENDED", "GUIDANCE OFF"),
        State::Recalculating => ("REROUTING", "CHECK MAPS"),
        State::Check => ("CHECK MAPS", "NO CLEAR TURN"),
        _ => ("WAITING", "FOR NEXT CUE"),
    };
    if state == State::Start {
        symbol(s, "RIGHT");
        circle(s, 170, 259, 7, H);
    } else if state == State::Ended {
        symbol(s, "ARRIVED");
    } else {
        symbol(s, "?");
    }
    text(s, title, 233, 285, if title.len() > 9 { 5 } else { 6 }, W);
    text(s, note, 233, 356, if note.len() > 12 { 3 } else { 4 }, H);
}
fn range(s: &mut impl Surface, amount: &str, unit: &str, y: i16, max: i16) {
    let len = amount.len() as i16;
    let uw = unit.len() as i16 * 24;
    let scale = ((345 - uw - 12) / (6 * len - 1)).min(max);
    let top = y - scale * 7 / 2;
    text(s, amount, 233 - uw / 2 - 6, top, scale, W);
    text(
        s,
        unit,
        233 + len * scale * 3 + 6,
        top + scale * 7 - 28,
        4,
        W,
    );
}
pub fn paint(s: &mut impl Surface, packet: &[u8], demo: bool, details: bool) -> bool {
    let Some([mode, act, amount, unit, eta, road]) = parse(packet) else {
        status(s, State::Check);
        return false;
    };
    s.rect(0, 0, 466, 466, 0);
    let n = amount.parse::<u32>().unwrap_or(500);
    let scaled = if unit == "ft" {
        n.min(1641) * 3048 / 10000
    } else if unit == "km" || unit == "mi" {
        let (whole, part) = amount.split_once('.').unwrap_or((amount, ""));
        if whole == "0" {
            let mut d = 0u32;
            for i in 0..3 {
                d = d * 10 + part.as_bytes().get(i).map_or(0, |b| (b - b'0') as u32)
            }
            if unit == "mi" { d * 1609 / 1000 } else { d }
        } else {
            500
        }
    } else {
        n
    };
    let lights = match unit {
        "m" | "km" | "ft" | "mi" => 72 - (scaled.min(500) * 66 / 500) as usize,
        "stop" | "stops" => 72 - (n.min(6) * 11) as usize,
        _ if act == "ARRIVED" => 72,
        _ => 0,
    };
    rim(s, lights);
    if details {
        text(
            s,
            if demo { "DEMO / ETA" } else { "ARRIVAL" },
            233,
            60,
            4,
            H,
        );
        text(s, eta, 233, 115, 11, W);
        for x in 0..27 {
            circle(s, 103 + x * 10, 225, 2, 0x4208)
        }
        text(s, act, 233, 256, (62 / act.len() as i16).clamp(3, 6), W);
        if !amount.is_empty() {
            range(s, amount, unit, 331, 6);
        }
        text(
            s,
            road,
            233,
            if amount.is_empty() { 335 } else { 375 },
            if road.len() > 15 { 2 } else { 3 },
            GRAY,
        );
        return true;
    }
    if demo {
        let tag = match act {
            "GET OFF AT" | "ALIGHT AT" => "DEMO / EXIT",
            "ARRIVED" => "DEMO",
            _ => match mode {
                "WALK" => "DEMO / WALK",
                "DRIVE" => "DEMO / CAR",
                "TRANSIT" => "DEMO / BUS",
                _ => "DEMO",
            },
        };
        text(s, tag, 233, 48, 3, H);
    } else {
        text(
            s,
            if act == "GET OFF AT" || act == "ALIGHT AT" {
                "GET OFF"
            } else {
                mode
            },
            233,
            43,
            4,
            H,
        );
    }
    symbol(s, act);
    if amount.is_empty() {
        text(s, act, 233, 277, (59 / act.len() as i16).clamp(2, 8), W)
    } else {
        range(s, amount, unit, 300, 10);
    }
    let detail = if !amount.is_empty()
        && (matches!(act, "CONTINUE" | "TAKE RAMP" | "MERGE" | "BOARD")
            || act == "ROUNDABOUT"
            || act.ends_with("EXIT")
            || act.starts_with("SHARP")
            || act == "U-TURN")
    {
        act
    } else {
        road
    };
    let detail = &detail[..detail.len().min(18)];
    text(
        s,
        detail,
        233,
        350,
        if detail.len() > 13 { 3 } else { 4 },
        W,
    );
    text(s, "ETA", 160, 398, 3, H);
    text(s, eta, 268, 392, 4, GRAY);
    true
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strict_packets() {
        assert!(parse(b"TD1|WALK|RIGHT|120|m|18:42|Galle Road").is_some());
        for s in [
            "",
            "TD0|WALK|GO|42|m|17:00|Place",
            "TD1|DRIVE|FLY|40|m|16:00|Street",
            "TD1|WALK|RIGHT|30|stops|12:14|Stage",
            "TD1|WALK|ARRIVED|1|km|12:14|Stage",
            "TD1|WALK|HEAD NOWHERE|||12:14|Stage",
            "TD1|WALK|RIGHT|1|m|29:00|Road",
            "TD1|WALK|RIGHT|1|m|22:60|Road",
            "TD1|WALK|RIGHT|1..1|m|22:02|Road",
            "TD1|WALK|RIGHT|1||22:02|Road",
            "TD1|WALK|RIGHT|x|m|12:00|Road",
            "TD1|BUS|RIDE|1|stop|04:22|A|B",
            "TD1|WALK|LEFT|2|m|12:00|12345678901234567890",
        ] {
            assert!(parse(s.as_bytes()).is_none())
        }
    }
}
