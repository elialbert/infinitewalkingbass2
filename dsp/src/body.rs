//! The wooden box. A double bass's body rings at its own pitches whatever
//! note is played: the air in it near 60 Hz, the top near 100, and a run
//! of plate resonances above. Those fixed peaks are much of what makes a
//! bass sound like an instrument and not like a string on a plank.

use crate::filters::{Biquad, Coefs};

/// Frequency (Hz), sharpness and strength of each resonance. The figures
/// are in the range measured on real basses; no particular instrument.
const MODES: [(f32, f32, f32); 12] = [
    (61.0, 11.0, 0.80),
    (104.0, 13.0, 1.00),
    (139.0, 11.0, 0.50),
    (178.0, 10.0, 0.60),
    (232.0, 11.0, 0.65),
    (291.0, 9.0, 0.50),
    (385.0, 8.0, 0.60),
    (530.0, 7.0, 0.45),
    (710.0, 6.0, 0.40),
    (960.0, 5.0, 0.32),
    (1380.0, 4.0, 0.22),
    (2150.0, 3.0, 0.12),
];

pub struct Body {
    modes: [Biquad; 12],
    gains: [f32; 12],
    /// What a microphone a little way off no longer hears, and what no
    /// speaker should be asked to play.
    top: Biquad,
    rumble: Biquad,
}

impl Body {
    pub fn new(sr: f32) -> Body {
        let mut modes = [Biquad::new(Coefs::PASS); 12];
        let mut gains = [0.0; 12];
        for (i, &(f, q, g)) in MODES.iter().enumerate() {
            modes[i] = Biquad::new(Coefs::bandpass(f, q, sr));
            // Neighbours with opposite signs: no dead notes between peaks.
            gains[i] = if i % 2 == 0 { g } else { -g };
        }
        Body { modes, gains, top: Biquad::new(Coefs::lowpass(3800.0, 0.6, sr)), rumble: Biquad::new(Coefs::highpass(27.0, 0.7071, sr)) }
    }

    /// `amount` is how much box there is over the bare string.
    #[inline]
    pub fn next(&mut self, x: f32, amount: f32) -> f32 {
        let mut ring = 0.0;
        for (m, g) in self.modes.iter_mut().zip(self.gains.iter()) {
            ring += m.next(x) * g;
        }
        self.rumble.next(self.top.next(x + ring * amount))
    }
}
