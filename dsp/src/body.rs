//! The wooden box. A double bass's body rings at its own pitches whatever
//! note is played: the air in it near 60 Hz, the top near 100, and a run
//! of plate resonances above. Those fixed peaks are much of what makes a
//! bass sound like an instrument and not like a string on a plank.

use crate::filters::{Biquad, Coefs};

/// Frequency (Hz), sharpness, strength and family of each resonance. The
/// frequencies are in the range measured on real basses, no particular
/// instrument; the peaks are blunter than a real one's, so that no note of
/// the scale booms over its neighbours (the Body ring dial sharpens them).
/// Families: 0 the air, 1 the wood, 2 the honk, 3 presence.
const MODES: [(f32, f32, f32, usize); 12] = [
    (61.0, 6.0, 0.80, 0),
    (104.0, 7.0, 1.00, 1),
    (139.0, 6.0, 0.50, 1),
    (178.0, 6.0, 0.60, 1),
    (232.0, 7.0, 0.65, 1),
    (291.0, 6.0, 0.50, 1),
    (385.0, 6.0, 0.60, 2),
    (530.0, 5.0, 0.45, 2),
    (710.0, 5.0, 0.40, 2),
    (960.0, 4.0, 0.32, 3),
    (1380.0, 3.5, 0.22, 3),
    (2150.0, 3.0, 0.12, 3),
];

/// How the box is built and where the microphone is.
#[derive(Clone, Copy)]
pub struct Shape {
    /// 1 is a three-quarter bass; bigger is lower.
    pub size: f32,
    /// How long the resonances ring: 1 as measured.
    pub ring: f32,
    /// Strength of each family.
    pub families: [f32; 4],
    /// Hz above which, and below which, nothing is heard.
    pub top: f32,
    pub bottom: f32,
}

pub struct Body {
    modes: [Biquad; 12],
    gains: [f32; 12],
    top: Biquad,
    rumble: Biquad,
}

impl Body {
    pub fn new(sr: f32) -> Body {
        let mut b = Body { modes: [Biquad::new(Coefs::PASS); 12], gains: [0.0; 12], top: Biquad::new(Coefs::PASS), rumble: Biquad::new(Coefs::PASS) };
        b.shape(&Shape { size: 1.0, ring: 1.0, families: [1.0; 4], top: 3800.0, bottom: 27.0 }, sr);
        b
    }

    pub fn shape(&mut self, s: &Shape, sr: f32) {
        for (i, &(f, q, g, family)) in MODES.iter().enumerate() {
            self.modes[i].c = Coefs::bandpass(f / s.size.clamp(0.5, 2.0), q * s.ring.clamp(0.2, 4.0), sr);
            // All the same way up as the bare string: one that pulled the
            // other way would cancel it and leave a dead note at its peak.
            self.gains[i] = g * s.families[family];
        }
        self.top.c = Coefs::lowpass(s.top.clamp(300.0, 16000.0), 0.6, sr);
        self.rumble.c = Coefs::highpass(s.bottom.clamp(15.0, 300.0), 0.7071, sr);
    }

    /// `direct` is how much bare string is heard, `amount` how much box.
    #[inline]
    pub fn next(&mut self, x: f32, direct: f32, amount: f32) -> f32 {
        let mut ring = 0.0;
        for (m, g) in self.modes.iter_mut().zip(self.gains.iter()) {
            ring += m.next(x) * g;
        }
        self.rumble.next(self.top.next(x * direct + ring * amount))
    }
}
