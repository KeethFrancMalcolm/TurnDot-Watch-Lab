#![cfg_attr(any(target_os = "none", wp2_sim), no_std, no_main)]
#![cfg_attr(not(any(target_os = "none", wp2_sim)), allow(dead_code))]
mod face;
mod trip;
mod wire;

#[cfg(any(target_os = "none", wp2_sim))]
mod device {
    use super::{face::Surface, trip::Trip};
    use cmf_wp2_app::{Api, BUTTON, CROWN, MESSAGE, MSG_MAX, PAUSE, RESUME, TOUCH_DOWN};
    cmf_wp2_app::entry!(run);
    cmf_wp2_app::app_features!(0, cmf_wp2_app::MODEL_WP3);
    #[cfg(target_os = "none")]
    cmf_wp2_app::app_icon!();
    struct Screen(&'static Api);
    impl Surface for Screen {
        fn rect(&mut self, x: i16, y: i16, w: u16, h: u16, color: u16) {
            self.0.rect(x, y, w, h, color)
        }
    }
    fn run(api: &'static Api) -> i32 {
        if api.width != 466 || api.height != 466 {
            return -1;
        }
        let mut screen = Screen(api);
        let mut trip = Trip::new();
        let mut wire = super::wire::Wire::new();
        let mut buf = [0u8; MSG_MAX];
        loop {
            trip.tick(api.now());
            if trip.render(&mut screen) {
                api.show();
            }
            let Some(e) = api.event(trip.wait(api.now())) else {
                continue;
            };
            let now = api.now();
            match e.kind {
                BUTTON => return 0,
                PAUSE => {
                    wire.interrupt();
                    trip.pause()
                }
                RESUME => {
                    while api.recv(&mut buf).is_some() {}
                    trip.resume();
                }
                MESSAGE => {
                    // Drain one four-message SDK inbox before presenting the most recent state.
                    for _ in 0..4 {
                        let Some(packet) = api.recv(&mut buf) else {
                            break;
                        };
                        if let Some(ack) = wire.ingest(&mut trip, now, packet) {
                            // The sender can retry a lost receipt. Replays are idempotent.
                            let _ = api.send(&ack);
                        }
                    }
                    buf.fill(0);
                }
                CROWN => trip.turn(now, e.delta),
                TOUCH_DOWN => trip.tap(now),
                _ => {}
            }
        }
    }
}
#[cfg(not(any(target_os = "none", wp2_sim)))]
use face::{Surface, draw};
#[cfg(not(any(target_os = "none", wp2_sim)))]
fn main() {
    use std::io::{self, BufRead, Write};
    struct Buffer(Vec<u16>);
    impl Surface for Buffer {
        fn rect(&mut self, x: i16, y: i16, w: u16, h: u16, color: u16) {
            for j in y..y + h as i16 {
                for i in x..x + w as i16 {
                    if (0..466).contains(&j) && (0..466).contains(&i) {
                        self.0[j as usize * 466 + i as usize] = color
                    }
                }
            }
        }
    }
    for (n, line) in io::stdin().lock().lines().enumerate() {
        let mut b = Buffer(vec![0; 466 * 466]);
        let input = line.unwrap();
        let valid = if std::env::args().nth(1).as_deref() == Some("--demo") {
            face::draw_demo(&mut b, input.as_bytes())
        } else {
            draw(&mut b, input.as_bytes())
        };
        if !input.is_empty() {
            assert!(valid, "invalid cue {}", n)
        }
        let mut f = io::BufWriter::new(std::fs::File::create(format!("frame-{n:03}.ppm")).unwrap());
        writeln!(f, "P6\n466 466\n255").unwrap();
        for (i, v) in b.0.into_iter().enumerate() {
            let x = (i % 466) as i32 - 233;
            let y = (i / 466) as i32 - 233;
            let rgb = if x * x + y * y > 232 * 232 {
                [28, 29, 32]
            } else {
                [
                    ((v >> 11) * 255 / 31) as u8,
                    (((v >> 5) & 63) * 255 / 63) as u8,
                    ((v & 31) * 255 / 31) as u8,
                ]
            };
            f.write_all(&rgb).unwrap();
        }
    }
}
