#![no_std]
#![allow(dead_code)]
#[path = "../../watch/src/face.rs"]
mod face;
#[path = "../../watch/src/trip.rs"]
mod trip;
#[path = "../../watch/src/wire.rs"]
mod wire;
use core::sync::atomic::{AtomicBool, Ordering};
use jni_sys::{JNIEnv, jclass, jint, jobject};
struct Panel<'a>(&'a mut [u32]);
const W: usize = 466;
impl face::Surface for Panel<'_> {
    fn rect(&mut self, x: i16, y: i16, w: u16, h: u16, c: u16) {
        let r = u32::from(c >> 11);
        let g = u32::from((c >> 5) & 63);
        let b = u32::from(c & 31);
        let color = 0xff000000
            | (((r << 3) | (r >> 2)) << 16)
            | (((g << 2) | (g >> 4)) << 8)
            | ((b << 3) | (b >> 2));
        for j in y..y + h as i16 {
            let start = j as usize * W + x as usize;
            self.0[start..start + w as usize].fill(color);
        }
    }
}
static MUTEX: AtomicBool = AtomicBool::new(false);
static mut LINK: wire::Wire = wire::Wire::new();
static mut WATCH: trip::Trip = trip::Trip::new();
#[unsafe(no_mangle)]
pub unsafe extern "system" fn Java_lk_turndot_NativeFace_process(
    env: *mut JNIEnv,
    _class: jclass,
    buf: jobject,
    kind: jint,
    now: jint,
    len: jint,
) -> jint {
    if buf.is_null() || !(0..=128).contains(&len) {
        return -1;
    }
    let api = unsafe { &**env };
    let (Some(capacity), Some(address)) = (api.GetDirectBufferCapacity, api.GetDirectBufferAddress)
    else {
        return -1;
    };
    let cap = unsafe { capacity(env, buf) };
    if cap != (256 + 4 * W * W) as i64 {
        return -1;
    }
    let ptr = unsafe { address(env, buf) }.cast::<u8>();
    if ptr.is_null() || ptr.align_offset(4) != 0 || MUTEX.swap(true, Ordering::Acquire) {
        return -1;
    }
    // This private Java entrypoint accepts a writable, aligned, direct ByteBuffer
    // owned by the calling preview. No buffer pointers are held across calls.
    let (head, mut screen, app) = unsafe {
        (
            core::slice::from_raw_parts_mut(ptr, 256),
            Panel(core::slice::from_raw_parts_mut(
                ptr.add(256).cast::<u32>(),
                W * W,
            )),
            &mut *core::ptr::addr_of_mut!(WATCH),
        )
    };
    let link = unsafe { &mut *core::ptr::addr_of_mut!(LINK) };
    let now = now as u32;
    let mut flags = 0;
    match kind {
        0 => {
            *link = wire::Wire::new();
            *app = trip::Trip::new();
            app.resume()
        }
        1 => app.tap(now),
        7 => {
            if let Some(ack) = link.ingest(app, now, &head[..len as usize]) {
                head[128..144].copy_from_slice(&ack);
                flags |= 4;
            }
        }
        _ => {}
    }
    app.tick(now);
    if app.render(&mut screen) {
        flags |= 1
    }
    if app.details_visible() {
        flags |= 2
    }
    MUTEX.store(false, Ordering::Release);
    flags
}
#[panic_handler]
fn panic_handler(_: &core::panic::PanicInfo) -> ! {
    unsafe extern "C" {
        fn abort() -> !;
    }
    unsafe { abort() }
}
