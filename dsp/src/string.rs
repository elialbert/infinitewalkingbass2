//! A plucked string as a digital waveguide: a delay line one period long,
//! closed through a filter that takes a little away on every trip, more
//! from the high partials than the low ones.
//!
//! A note is two of these side by side, for the two directions a string
//! can swing in. They are a hair out of tune with each other and one dies
//! faster, which gives the quick first drop, the long tail and the slow
//! movement in the overtones that one loop alone does not have.
//!
//! What is heard is the string's push on the bridge (`Voice::push`), which
//! is the loops' motion added up.

use crate::filters::{Rng, TINY};
use std::f32::consts::PI;

/// Loss is set at the fundamental and at this frequency.
const HIGH_HZ: f32 = 1500.0;
/// The longest pluck shape kept, in seconds.
const EXCITE_SECONDS: f32 = 0.016;

/// One loop.
pub struct Loop {
    buf: Vec<f32>,
    mask: usize,
    w: usize,
    /// The loss filter's memory, its pole and its gain.
    z: f32,
    p: f32,
    g: f32,
}

impl Loop {
    /// Room for a string as low as `lowest` Hz.
    pub fn new(lowest: f32, sr: f32) -> Loop {
        let n = ((sr / lowest) as usize + 8).next_power_of_two();
        Loop { buf: vec![0.0; n], mask: n - 1, w: 0, z: 0.0, p: 0.0, g: 0.0 }
    }

    pub fn clear(&mut self) {
        self.buf.iter_mut().for_each(|x| *x = 0.0);
        self.z = 0.0;
    }

    /// Set the loss so that the fundamental `f0` takes `t60` seconds to
    /// fall 60 dB and a partial at 1.5 kHz takes `t60_high`. Returns the
    /// delay, in samples, that tunes the loop to `f0`.
    pub fn tune(&mut self, f0: f32, t60: f32, t60_high: f32, sr: f32) -> f32 {
        let w0 = 2.0 * PI * f0 / sr;
        let wh = 2.0 * PI * HIGH_HZ.max(f0 * 3.0).min(sr * 0.4) / sr;
        let g0 = 10f32.powf(-3.0 / (f0 * t60.max(0.01)));
        let gh = 10f32.powf(-3.0 / (f0 * t60_high.max(0.005))).min(g0);
        // A one-pole low-pass whose gain at wh is gh / g0 of its gain at w0.
        let r = (gh / g0) * (gh / g0);
        let (c0, ch) = (w0.cos(), wh.cos());
        let p = if r > 0.9999 {
            0.0
        } else {
            let (a, b) = (r - 1.0, r * ch - c0);
            let disc = b * b - a * a;
            if disc > 0.0 { (b + disc.sqrt()) / a } else { b / a }
        };
        self.p = p.clamp(0.0, 0.97);
        let at_w0 = (1.0 - self.p) / (1.0 - 2.0 * self.p * c0 + self.p * self.p).sqrt();
        self.g = (g0 / at_w0).min(0.99999);
        // The filter holds the wave back a little: shorten the line by that.
        let held = (self.p * w0.sin()).atan2(1.0 - self.p * c0) / w0;
        (sr / f0 - held).clamp(4.0, (self.mask - 4) as f32)
    }

    /// Take more away on every trip, as a hand on the string does.
    pub fn damp(&mut self, f0: f32, t60: f32) {
        self.g *= 10f32.powf(-3.0 / (f0 * t60));
    }

    /// One sample: `x` goes in with what comes round the loop.
    #[inline]
    pub fn next(&mut self, x: f32, delay: f32) -> f32 {
        // Four-point Lagrange reading, `delay` samples back.
        let di = delay as usize;
        let f = delay - di as f32;
        let at = |k: usize| self.buf[self.w.wrapping_sub(k) & self.mask];
        let (ym, y0, y1, y2) = (at(di - 1), at(di), at(di + 1), at(di + 2));
        let out = -f * (f - 1.0) * (f - 2.0) / 6.0 * ym
            + (f + 1.0) * (f - 1.0) * (f - 2.0) / 2.0 * y0
            - (f + 1.0) * f * (f - 2.0) / 2.0 * y1
            + (f + 1.0) * f * (f - 1.0) / 6.0 * y2;
        self.z = (1.0 - self.p) * out + self.p * self.z + TINY;
        // What goes back in is also what is heard, so a note starts on its
        // sample and not one trip round the loop later.
        let back = self.g * self.z + x;
        self.buf[self.w & self.mask] = back;
        self.w = self.w.wrapping_add(1);
        back
    }
}

/// What a pluck needs to know.
pub struct Pluck {
    /// Sounding pitch, Hz.
    pub freq: f32,
    /// 0 to 1.
    pub velocity: f32,
    /// Samples until the note is let go.
    pub length: f64,
    /// Stopped by a finger at the end, not left to die away.
    pub mute: bool,
    /// Which string, and how many semitones up it (0 is open).
    pub string: usize,
    pub fret: f32,
    /// Seconds for the fundamental, and for 1.5 kHz, to fall 60 dB.
    pub t60: f32,
    pub t60_high: f32,
    /// Where the finger pulls, as a share of the sounding length from the
    /// bridge.
    pub position: f32,
    /// The width of the pull, in seconds: narrow is hard and bright.
    pub width: f32,
    /// Skin and string noise in the pluck, 0 to 1.
    pub noise: f32,
    /// How lopsided the pull is: 0.5 rises and falls alike.
    pub lean: f32,
    /// Cents the note starts sharp, from the string being stretched.
    pub bite: f32,
    /// Cents it starts flat, the finger sliding up to the note.
    pub scoop: f32,
    /// Cents the pitch wanders while it rings.
    pub drift: f32,
    /// The string's other direction of swing: its share of the sound, its
    /// ring time as a share of `t60`, and how many cents sharp it is.
    pub fast_share: f32,
    pub fast_t60: f32,
    pub detune: f32,
    /// The string rattling on the fingerboard while it swings wide, 0 to 1.
    pub growl: f32,
    pub gain: f32,
}

const SLOW: usize = 0;
const FAST: usize = 1;
/// How hard the fingerboard pushes back.
const RATTLE: f32 = 0.08;

/// One sounding note.
pub struct Voice {
    pub active: bool,
    pub string: usize,
    pub fret: f32,
    pub released: bool,
    /// Counts up from the pluck, in samples.
    pub age: u64,
    loops: [Loop; 2],
    delay: [f32; 2],
    freq: f32,
    remaining: f64,
    mute: bool,
    /// The pull of the finger, played into the loops once.
    excite: Vec<f32>,
    excite_len: usize,
    excite_at: usize,
    /// The same again, late and upside down: it puts the gaps in the
    /// overtones that plucking at one place along the string leaves.
    comb: usize,
    mix: [f32; 2],
    bend: f32,
    bend_fall: f32,
    scoop: f32,
    scoop_fall: f32,
    drift: f32,
    drift_phase: f32,
    drift_step: f32,
    /// Where the string is, as its push on the bridge: the loops carry how
    /// it moves, and this adds that up.
    pub push: f32,
    push_rate: f32,
    /// The fingerboard: how far the string may swing before it touches.
    board: f32,
    rattle: f32,
    /// How loud it is now, roughly.
    pub level: f32,
    level_fall: f32,
    sr: f32,
}

impl Voice {
    pub fn new(lowest: f32, sr: f32) -> Voice {
        Voice {
            active: false,
            string: 0,
            fret: 0.0,
            released: false,
            age: 0,
            loops: [Loop::new(lowest, sr), Loop::new(lowest, sr)],
            delay: [100.0; 2],
            freq: 100.0,
            remaining: 0.0,
            mute: false,
            excite: vec![0.0; (EXCITE_SECONDS * sr) as usize + 2],
            excite_len: 0,
            excite_at: 0,
            comb: 1,
            mix: [0.5; 2],
            bend: 0.0,
            bend_fall: (-1.0 / (0.05 * sr)).exp(),
            scoop: 0.0,
            scoop_fall: (-1.0 / (0.035 * sr)).exp(),
            drift: 0.0,
            drift_phase: 0.0,
            drift_step: 0.0,
            push: 0.0,
            push_rate: 1.0 - (-2.0 * PI * 20.0 / sr).exp(),
            board: 1.0,
            rattle: 0.0,
            level: 0.0,
            level_fall: (-1.0 / (0.03 * sr)).exp(),
            sr,
        }
    }

    pub fn pluck(&mut self, n: &Pluck, rng: &mut Rng) {
        let sr = self.sr;
        self.loops.iter_mut().for_each(Loop::clear);
        self.active = true;
        self.released = false;
        self.age = 0;
        self.string = n.string;
        self.fret = n.fret;
        self.freq = n.freq;
        self.remaining = n.length;
        self.mute = n.mute;
        self.delay[SLOW] = self.loops[SLOW].tune(n.freq, n.t60, n.t60_high, sr);
        let sharp = 2f32.powf(n.detune / 1200.0);
        self.delay[FAST] = self.loops[FAST].tune(n.freq * sharp, n.t60 * n.fast_t60.clamp(0.05, 1.0), n.t60_high * 0.8, sr);
        let share = n.fast_share.clamp(0.0, 1.0);
        self.mix = [1.1 * (1.0 - share), 1.1 * share];
        self.bend = 2f32.powf(n.bite * n.velocity / 1200.0) - 1.0;
        self.scoop = 2f32.powf(-n.scoop / 1200.0) - 1.0;
        self.drift = 2f32.powf(n.drift / 1200.0) - 1.0;
        self.drift_phase = rng.unit() * 2.0 * PI;
        self.drift_step = 2.0 * PI * (1.5 + 3.5 * rng.unit()) / sr;
        self.level = n.gain;
        self.push = 0.0;
        // A wide swing touches the board; as the note dies it stops.
        self.board = self.push_rate * n.gain * (0.9 - 0.75 * n.growl.clamp(0.0, 1.0));
        self.rattle = if n.growl > 0.0 { RATTLE / self.push_rate } else { 0.0 };

        // The pull: a smooth bump whose area is the note's loudness, with a
        // short hiss of skin on string at its start.
        let cap = self.excite.len();
        let width = ((n.width * sr) as usize).clamp(2, cap);
        let hiss = ((0.004 * sr) as usize).min(cap);
        self.excite_len = width.max(hiss);
        self.excite[..self.excite_len].iter_mut().for_each(|x| *x = 0.0);
        let lean = n.lean.clamp(0.15, 0.85);
        for i in 0..width {
            let ph = (i as f32 + 0.5) / width as f32;
            // up to the top by `lean` of the way, then down
            let up = if ph < lean { ph / lean } else { (1.0 - ph) / (1.0 - lean) };
            self.excite[i] = n.gain * (1.0 - (PI * up).cos()) / width as f32;
        }
        let sigma = n.gain * n.noise * 0.06 / (hiss as f32).sqrt();
        let mut lp = 0.0f32;
        let a = 1.0 - (-2.0 * PI * 3000.0 / sr).exp();
        for i in 0..hiss {
            lp += a * (rng.bi() * 1.7 - lp);
            let fade = 1.0 - i as f32 / hiss as f32;
            self.excite[i] += sigma * lp * fade;
        }
        self.excite_at = 0;
        self.comb = ((n.position.clamp(0.02, 0.5) * sr / n.freq) as usize).max(1);
    }

    /// Let go: `t60` seconds for what is left to die.
    pub fn release(&mut self, t60: f32) {
        if !self.active {
            return;
        }
        self.released = true;
        self.remaining = f64::INFINITY;
        let f = self.freq;
        self.loops.iter_mut().for_each(|l| l.damp(f, t60));
    }

    #[inline]
    pub fn next(&mut self) -> f32 {
        // The pluck and its late, inverted copy.
        let i = self.excite_at;
        let mut x = 0.0;
        if i < self.excite_len + self.comb {
            if i < self.excite_len {
                x += self.excite[i];
            }
            if i >= self.comb {
                x -= self.excite[i - self.comb];
            }
            self.excite_at += 1;
        }
        // Where it would swing past the fingerboard, the board pushes back.
        let past = self.push - self.board;
        if past > 0.0 && self.rattle > 0.0 {
            x -= past * self.rattle;
        }
        self.drift_phase += self.drift_step;
        if self.drift_phase > 2.0 * PI {
            self.drift_phase -= 2.0 * PI;
        }
        let tight = 1.0 / ((1.0 + self.bend) * (1.0 + self.scoop) * (1.0 + self.drift * self.drift_phase.sin()));
        self.bend *= self.bend_fall;
        self.scoop *= self.scoop_fall;
        let a = self.loops[SLOW].next(x, self.delay[SLOW] * tight);
        let b = self.loops[FAST].next(x, self.delay[FAST] * tight);
        let out = a * self.mix[SLOW] + b * self.mix[FAST];
        self.push += self.push_rate * (out - self.push) + TINY;

        self.age += 1;
        self.remaining -= 1.0;
        if self.remaining <= 0.0 && !self.released {
            self.release(if self.mute { 0.06 } else { 0.28 });
        }
        // Loud enough to keep? A string's wave is a pulse going round, so
        // the level is held between its passes.
        self.level = (self.level * self.level_fall).max(out.abs());
        if self.level < 1.0e-6 && self.excite_at >= self.excite_len + self.comb {
            self.active = false;
        }
        out
    }
}
