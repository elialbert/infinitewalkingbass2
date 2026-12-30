//! Small filters shared by the body, the tone controls and the room.

use std::f32::consts::PI;

/// Keeps recursive filters out of denormal numbers, which are slow.
pub const TINY: f32 = 1.0e-20;

#[derive(Clone, Copy)]
pub struct Coefs {
    pub b0: f32,
    pub b1: f32,
    pub b2: f32,
    pub a1: f32,
    pub a2: f32,
}

impl Coefs {
    pub const PASS: Coefs = Coefs { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0 };

    fn norm(b0: f32, b1: f32, b2: f32, a0: f32, a1: f32, a2: f32) -> Coefs {
        Coefs { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 }
    }

    fn wq(freq: f32, q: f32, sr: f32) -> (f32, f32) {
        let w = 2.0 * PI * (freq / sr).min(0.49);
        (w.cos(), w.sin() / (2.0 * q))
    }

    pub fn lowpass(freq: f32, q: f32, sr: f32) -> Coefs {
        let (c, al) = Coefs::wq(freq, q, sr);
        Coefs::norm((1.0 - c) / 2.0, 1.0 - c, (1.0 - c) / 2.0, 1.0 + al, -2.0 * c, 1.0 - al)
    }

    pub fn highpass(freq: f32, q: f32, sr: f32) -> Coefs {
        let (c, al) = Coefs::wq(freq, q, sr);
        Coefs::norm((1.0 + c) / 2.0, -(1.0 + c), (1.0 + c) / 2.0, 1.0 + al, -2.0 * c, 1.0 - al)
    }

    /// A resonance: 0 dB at `freq`, falling away either side.
    pub fn bandpass(freq: f32, q: f32, sr: f32) -> Coefs {
        let (c, al) = Coefs::wq(freq, q, sr);
        Coefs::norm(al, 0.0, -al, 1.0 + al, -2.0 * c, 1.0 - al)
    }

    pub fn peak(freq: f32, q: f32, db: f32, sr: f32) -> Coefs {
        let (c, al) = Coefs::wq(freq, q, sr);
        let a = 10f32.powf(db / 40.0);
        Coefs::norm(1.0 + al * a, -2.0 * c, 1.0 - al * a, 1.0 + al / a, -2.0 * c, 1.0 - al / a)
    }

    pub fn lowshelf(freq: f32, db: f32, sr: f32) -> Coefs {
        let (c, al) = Coefs::wq(freq, 0.7071, sr);
        let a = 10f32.powf(db / 40.0);
        let k = 2.0 * a.sqrt() * al;
        Coefs::norm(
            a * ((a + 1.0) - (a - 1.0) * c + k),
            2.0 * a * ((a - 1.0) - (a + 1.0) * c),
            a * ((a + 1.0) - (a - 1.0) * c - k),
            (a + 1.0) + (a - 1.0) * c + k,
            -2.0 * ((a - 1.0) + (a + 1.0) * c),
            (a + 1.0) + (a - 1.0) * c - k,
        )
    }

    pub fn highshelf(freq: f32, db: f32, sr: f32) -> Coefs {
        let (c, al) = Coefs::wq(freq, 0.7071, sr);
        let a = 10f32.powf(db / 40.0);
        let k = 2.0 * a.sqrt() * al;
        Coefs::norm(
            a * ((a + 1.0) + (a - 1.0) * c + k),
            -2.0 * a * ((a - 1.0) + (a + 1.0) * c),
            a * ((a + 1.0) + (a - 1.0) * c - k),
            (a + 1.0) - (a - 1.0) * c + k,
            2.0 * ((a - 1.0) - (a + 1.0) * c),
            (a + 1.0) - (a - 1.0) * c - k,
        )
    }
}

/// A two-pole filter (transposed direct form II).
#[derive(Clone, Copy)]
pub struct Biquad {
    pub c: Coefs,
    s1: f32,
    s2: f32,
}

impl Biquad {
    pub fn new(c: Coefs) -> Biquad {
        Biquad { c, s1: 0.0, s2: 0.0 }
    }

    #[inline]
    pub fn next(&mut self, x: f32) -> f32 {
        let y = self.c.b0 * x + self.s1;
        self.s1 = self.c.b1 * x - self.c.a1 * y + self.s2 + TINY;
        self.s2 = self.c.b2 * x - self.c.a2 * y;
        y
    }
}

/// A one-pole low-pass.
#[derive(Clone, Copy)]
pub struct OnePole {
    a: f32,
    y: f32,
}

impl OnePole {
    pub fn new(freq: f32, sr: f32) -> OnePole {
        OnePole { a: 1.0 - (-2.0 * PI * freq / sr).exp(), y: 0.0 }
    }

    pub fn set(&mut self, freq: f32, sr: f32) {
        self.a = 1.0 - (-2.0 * PI * (freq / sr).min(0.45)).exp();
    }

    #[inline]
    pub fn next(&mut self, x: f32) -> f32 {
        self.y += self.a * (x - self.y) + TINY;
        self.y
    }
}

/// A delay line with a whole number of samples.
pub struct Delay {
    buf: Vec<f32>,
    w: usize,
}

impl Delay {
    pub fn new(len: usize) -> Delay {
        Delay { buf: vec![0.0; len.max(1)], w: 0 }
    }

    /// The sample written `len` samples ago.
    #[inline]
    pub fn read(&self) -> f32 {
        self.buf[self.w]
    }

    #[inline]
    pub fn write(&mut self, x: f32) {
        self.buf[self.w] = x;
        self.w += 1;
        if self.w == self.buf.len() {
            self.w = 0;
        }
    }
}

/// xorshift64*: the engine's own noise, so a render can be repeated.
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Rng {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }

    fn bits(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }

    /// 0 to 1.
    pub fn unit(&mut self) -> f32 {
        (self.bits() >> 40) as f32 / (1u64 << 24) as f32
    }

    /// -1 to 1.
    pub fn bi(&mut self) -> f32 {
        self.unit() * 2.0 - 1.0
    }
}
