// A local browser test adapter for the exact watch state machine and renderer.
// No watch or phone APIs. The caller runs in a single, non-reentrant WASM instance.
#![no_std]
#![allow(dead_code)]
#[path = "../src/face.rs"]
mod face;
#[path = "../src/trip.rs"]
mod trip;
use trip::Trip;
const W: usize = 466;
struct Panel([u32; W * W]);
impl face::Surface for Panel {
    fn rect(&mut self, x: i16, y: i16, w: u16, h: u16, c: u16) {
        let r = u32::from(c >> 11);
        let g = u32::from((c >> 5) & 63);
        let b = u32::from(c & 31);
        let color = 0xff000000
            | ((r << 3) | (r >> 2))
            | (((g << 2) | (g >> 4)) << 8)
            | (((b << 3) | (b >> 2)) << 16);
        for j in y..y + h as i16 {
            let start = j as usize * W + x as usize;
            self.0[start..start + w as usize].fill(color);
        }
    }
}
static mut DISPLAY: Panel = Panel([0; W * W]);
static mut STATE: Trip = Trip::new();
static mut PACKET: [u8; 128] = [0; 128];
#[unsafe(no_mangle)]
pub extern "C" fn input() -> *mut u8 {
    core::ptr::addr_of_mut!(PACKET).cast()
}
#[unsafe(no_mangle)]
pub extern "C" fn pixels() -> *const u32 {
    core::ptr::addr_of!(DISPLAY).cast()
}
#[unsafe(no_mangle)]
pub extern "C" fn event(kind: u32, now: u32, len: usize) -> bool {
    // SAFETY: no imports, threads, callbacks or re-entrancy. References end on return.
    unsafe {
        let app = &mut *core::ptr::addr_of_mut!(STATE);
        match kind {
            0 => *app = Trip::new(),
            1 => app.tap(now),
            2 => app.turn(now, -1),
            3 => app.turn(now, 1),
            5 => app.pause(),
            6 => app.resume(),
            7 if len <= 128 => app.receive(now, &(&*core::ptr::addr_of!(PACKET))[..len]),
            _ => {}
        }
        app.tick(now);
        app.render(&mut *core::ptr::addr_of_mut!(DISPLAY))
    }
}
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
#[unsafe(no_mangle)]
pub extern "C" fn detail() -> bool {
    // SAFETY: read-only query, called between completed events.
    unsafe { (&*core::ptr::addr_of!(STATE)).details_visible() }
}
