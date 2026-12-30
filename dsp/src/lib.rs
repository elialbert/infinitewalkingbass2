//! The bass, as sound. `engine` is the instrument; below it is the plain C
//! interface the page's AudioWorklet calls once this is WebAssembly.
//!
//! There is no wasm-bindgen: an AudioWorklet has no TextDecoder and no
//! fetch, and generated glue expects both. Numbers and pointers into this
//! module's memory are all that cross.

pub mod body;
pub mod engine;
pub mod filters;
pub mod room;
pub mod string;

use engine::Engine;

/// One Web Audio render quantum.
const QUANTUM: usize = 128;

pub struct Rig {
    engine: Engine,
    l: [f32; QUANTUM],
    r: [f32; QUANTUM],
}

/// Room for `n` bytes in this module's memory, for the page to write into.
#[no_mangle]
pub extern "C" fn wb_alloc(n: usize) -> *mut u8 {
    let mut v: Vec<u8> = Vec::with_capacity(n.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

#[no_mangle]
pub extern "C" fn wb_new(sr: f32, seed: f64) -> *mut Rig {
    Box::into_raw(Box::new(Rig { engine: Engine::new(sr, seed as u64), l: [0.0; QUANTUM], r: [0.0; QUANTUM] }))
}

/// # Safety
/// Every `rig` below must be a pointer from `wb_new`.
#[no_mangle]
pub unsafe extern "C" fn wb_out_l(rig: *mut Rig) -> *const f32 {
    (*rig).l.as_ptr()
}
#[no_mangle]
pub unsafe extern "C" fn wb_out_r(rig: *mut Rig) -> *const f32 {
    (*rig).r.as_ptr()
}

/// 128 frames into the two output buffers.
#[no_mangle]
pub unsafe extern "C" fn wb_process(rig: *mut Rig) {
    let rig = &mut *rig;
    rig.engine.process(&mut rig.l, &mut rig.r);
}

/// A note `offset` samples after the next `wb_process` begins, `length`
/// samples long. `mute` stops it with a finger at its end.
#[no_mangle]
pub unsafe extern "C" fn wb_note(rig: *mut Rig, offset: f64, midi: f32, velocity: f32, length: f64, mute: i32) {
    (*rig).engine.note(offset, midi, velocity, length, mute != 0);
}

#[no_mangle]
pub unsafe extern "C" fn wb_all_off(rig: *mut Rig) {
    (*rig).engine.all_off();
}

/// The number of the dial whose name is the `len` ASCII bytes at `name`,
/// or -1 if the engine has no dial of that name.
#[no_mangle]
pub unsafe extern "C" fn wb_param_id(name: *const u8, len: usize) -> i32 {
    let bytes = std::slice::from_raw_parts(name, len);
    std::str::from_utf8(bytes).ok().and_then(engine::param_id).map_or(-1, |i| i as i32)
}

/// Where dial `id` rests, or NaN if there is no such dial.
#[no_mangle]
pub extern "C" fn wb_param_default(id: i32) -> f32 {
    engine::PARAMS.get(id as usize).map_or(f32::NAN, |p| p.1)
}

#[no_mangle]
pub unsafe extern "C" fn wb_set_param(rig: *mut Rig, id: i32, value: f32) {
    if id >= 0 {
        (*rig).engine.set_param(id as usize, value);
    }
}
