//! The room: eight delay lines feeding each other, which is enough for a
//! small club. The lows are kept out of it so the bass stays in one place.

use crate::filters::{Biquad, Coefs, Delay, OnePole};

const LINES_MS: [f32; 8] = [31.7, 37.9, 43.3, 47.9, 55.1, 61.3, 68.9, 75.7];
const SMEAR_MS: [f32; 2] = [5.3, 1.9];

pub struct Room {
    before: Delay,
    low_cut: Biquad,
    high_cut: OnePole,
    smear: [Delay; 2],
    lines: [Delay; 8],
    seconds: [f32; 8],
    gain: [f32; 8],
    dull: [OnePole; 8],
    width: f32,
}

impl Room {
    pub fn new(sr: f32) -> Room {
        let len = |ms: f32| ((ms * 0.001 * sr) as usize).max(1);
        let mut room = Room {
            before: Delay::new(len(12.0)),
            low_cut: Biquad::new(Coefs::highpass(120.0, 0.7071, sr)),
            high_cut: OnePole::new(5000.0, sr),
            smear: SMEAR_MS.map(|ms| Delay::new(len(ms))),
            lines: LINES_MS.map(|ms| Delay::new(len(ms))),
            seconds: LINES_MS.map(|ms| len(ms) as f32 / sr),
            gain: [0.0; 8],
            dull: [OnePole::new(3200.0, sr); 8],
            width: 1.0,
        };
        room.set(1.2, 3200.0, 1.0, sr);
        room
    }

    /// `t60` seconds for the room to fall 60 dB; `tone` Hz above which
    /// its walls soak the sound up; how wide it is, 0 one point to 1 and
    /// past.
    pub fn set(&mut self, t60: f32, tone: f32, width: f32, sr: f32) {
        for i in 0..8 {
            self.gain[i] = 10f32.powf(-3.0 * self.seconds[i] / t60.max(0.05));
            self.dull[i].set(tone.clamp(300.0, 16000.0), sr);
        }
        self.width = width.clamp(0.0, 2.0);
    }

    /// The room's answer to `x`, left and right, with none of `x` in it.
    #[inline]
    pub fn next(&mut self, x: f32) -> (f32, f32) {
        self.before.write(x);
        let mut s = self.high_cut.next(self.low_cut.next(self.before.read()));
        // Two all-passes turn the pluck's click into a short rustle.
        for d in self.smear.iter_mut() {
            let back = d.read();
            let v = s + 0.6 * back;
            d.write(v);
            s = back - 0.6 * v;
        }
        let mut out = [0.0f32; 8];
        let mut sum = 0.0;
        for i in 0..8 {
            out[i] = self.dull[i].next(self.lines[i].read()) * self.gain[i];
            sum += out[i];
        }
        // Each line hears the input and every line but, mostly, itself.
        let mix = sum * 0.25;
        for i in 0..8 {
            self.lines[i].write(s + out[i] - mix);
        }
        let l = out[0] - out[2] + out[4] - out[6];
        let r = out[1] - out[3] + out[5] - out[7];
        let (mid, side) = ((l + r) * 0.25, (l - r) * 0.25 * self.width);
        (mid + side, mid - side)
    }
}

/// A compressor in the manner of the browser's own: a soft knee, and gain
/// added back so that squashing does not make it quieter.
pub struct Squash {
    env_db: f32,
    attack: f32,
    release: f32,
    ratio: f32,
    threshold: f32,
    makeup: f32,
}

const KNEE: f32 = 6.0;

impl Squash {
    pub fn new(sr: f32) -> Squash {
        let mut s = Squash { env_db: 0.0, attack: 0.0, release: 0.0, ratio: 4.0, threshold: -24.0, makeup: 1.0 };
        s.set(4.0, -24.0, 0.005, 0.15, sr);
        s
    }

    /// dB taken off a signal at `db`.
    fn cut(&self, db: f32) -> f32 {
        let over = db - self.threshold;
        let slope = 1.0 - 1.0 / self.ratio;
        if over <= -KNEE / 2.0 {
            0.0
        } else if over < KNEE / 2.0 {
            slope * (over + KNEE / 2.0) * (over + KNEE / 2.0) / (2.0 * KNEE)
        } else {
            slope * over
        }
    }

    /// `attack` and `release` in seconds, `threshold` in dB.
    pub fn set(&mut self, ratio: f32, threshold: f32, attack: f32, release: f32, sr: f32) {
        self.ratio = ratio.max(1.0);
        self.threshold = threshold.clamp(-60.0, 0.0);
        self.attack = (-1.0 / (attack.max(0.0002) * sr)).exp();
        self.release = (-1.0 / (release.max(0.005) * sr)).exp();
        self.makeup = 10f32.powf(0.6 * self.cut(0.0) / 20.0);
    }

    #[inline]
    pub fn next(&mut self, x: f32) -> f32 {
        let db = 20.0 * x.abs().max(1.0e-6).log10();
        let want = self.cut(db);
        let k = if want > self.env_db { self.attack } else { self.release };
        self.env_db = want + (self.env_db - want) * k;
        x * 10f32.powf(-self.env_db / 20.0) * self.makeup
    }
}
