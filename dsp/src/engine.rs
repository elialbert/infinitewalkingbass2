//! The instrument: four strings, a body, tone controls, a compressor and
//! a room. Notes come in stamped with the sample they start on.

use crate::body::Body;
use crate::filters::{Biquad, Coefs, OnePole, Rng};
use crate::room::{Room, Squash};
use crate::string::{Loop, Pluck, Voice};

/// The dials, by the names the page uses for them.
pub const PARAMS: [(&str, f32); 21] = [
    ("octave", 0.0),       // whole instrument up or down, in octaves
    ("attack", 0.5),       // 0 a soft pad of the finger, 1 a hard pull
    ("position", 0.2),     // where the finger pulls: share of the open string from the bridge
    ("sustain", 4.0),      // seconds a stopped A1 takes to fall 60 dB
    ("highRing", 0.5),     // the same for its overtones around 1.5 kHz
    ("bite", 8.0),         // cents a hard note starts sharp
    ("fingerNoise", 0.3),  // the thump and hiss of the pluck
    ("body", 0.7),         // how much box over the bare string
    ("sympathetic", 0.3),  // the open strings humming along
    ("intonation", 3.0),   // cents a stopped note may be off: there are no frets
    ("low", 0.0),          // dB at 180 Hz and below
    ("mid", 0.0),
    ("high", 0.0),         // dB at 1.8 kHz and above
    ("room", 0.18),
    ("roomSize", 1.2),     // seconds
    ("compression", 4.0),  // ratio
    ("volume", 0.0),       // dB
    // What a voice preset moves, as multiples of the above.
    ("sustainScale", 1.0),
    ("highScale", 1.0),
    ("thumpScale", 1.0),
    ("bodyScale", 1.0),
];

mod id {
    pub const OCTAVE: usize = 0;
    pub const ATTACK: usize = 1;
    pub const POSITION: usize = 2;
    pub const SUSTAIN: usize = 3;
    pub const HIGH_RING: usize = 4;
    pub const BITE: usize = 5;
    pub const FINGER_NOISE: usize = 6;
    pub const BODY: usize = 7;
    pub const SYMPATHETIC: usize = 8;
    pub const INTONATION: usize = 9;
    pub const LOW: usize = 10;
    pub const MID: usize = 11;
    pub const HIGH: usize = 12;
    pub const ROOM: usize = 13;
    pub const ROOM_SIZE: usize = 14;
    pub const COMPRESSION: usize = 15;
    pub const VOLUME: usize = 16;
    pub const SUSTAIN_SCALE: usize = 17;
    pub const HIGH_SCALE: usize = 18;
    pub const THUMP_SCALE: usize = 19;
    pub const BODY_SCALE: usize = 20;
}

/// The number of a dial, or None if the engine has no such dial.
pub fn param_id(name: &str) -> Option<usize> {
    PARAMS.iter().position(|(n, _)| *n == name)
}

/// The open strings, as MIDI notes: E1 A1 D2 G2.
const OPEN: [f32; 4] = [28.0, 33.0, 38.0, 43.0];
const VOICES: usize = 6;
const QUEUE: usize = 256;
/// The lowest pitch a loop has room for.
const LOWEST_HZ: f32 = 17.0;
/// Brings the strings' output to a working level (set by measuring).
const STRING_GAIN: f32 = 75.0;
const THUMP_GAIN: f32 = 1.4;
const TICK_GAIN: f32 = 0.28;
const SYMPATHETIC_GAIN: f32 = 0.024;
const ROOM_GAIN: f32 = 1.2;

fn hz(midi: f32) -> f32 {
    440.0 * 2f32.powf((midi - 69.0) / 12.0)
}

#[derive(Clone, Copy)]
struct Queued {
    frame: u64,
    midi: f32,
    velocity: f32,
    length: f64,
    mute: bool,
}

pub struct Engine {
    sr: f32,
    pub frame: u64,
    p: [f32; PARAMS.len()],
    dirty: bool,
    rng: Rng,
    queue: Vec<Queued>,
    voices: Vec<Voice>,
    /// Where the left hand is: the fret under its first finger.
    hand: f32,
    /// The open strings, ringing a little with whatever is played.
    open: [Loop; 4],
    open_delay: [f32; 4],
    /// Samples left of a hand lying on the open strings.
    hush: u32,
    /// Turns the string's motion into its push on the bridge.
    push: OnePole,
    /// The finger letting go: a thud through the body, and a tick.
    thump: f32,
    thump_fall: f32,
    thump_tone: [OnePole; 2],
    tick: f32,
    tick_fall: f32,
    tick_tone: Biquad,
    body: Body,
    tone: [Biquad; 3],
    squash: Squash,
    room: Room,
    volume: f32,
}

impl Engine {
    pub fn new(sr: f32, seed: u64) -> Engine {
        let mut e = Engine {
            sr,
            frame: 0,
            p: PARAMS.map(|(_, v)| v),
            dirty: true,
            rng: Rng::new(seed),
            queue: Vec::with_capacity(QUEUE),
            voices: (0..VOICES).map(|_| Voice::new(LOWEST_HZ, sr)).collect(),
            hand: 2.0,
            open: [Loop::new(LOWEST_HZ, sr), Loop::new(LOWEST_HZ, sr), Loop::new(LOWEST_HZ, sr), Loop::new(LOWEST_HZ, sr)],
            open_delay: [100.0; 4],
            hush: 0,
            push: OnePole::new(20.0, sr),
            thump: 0.0,
            thump_fall: (-1.0 / (0.011 * sr)).exp(),
            thump_tone: [OnePole::new(420.0, sr); 2],
            tick: 0.0,
            tick_fall: (-1.0 / (0.004 * sr)).exp(),
            tick_tone: Biquad::new(Coefs::bandpass(1400.0, 0.8, sr)),
            body: Body::new(sr),
            tone: [Biquad::new(Coefs::PASS); 3],
            squash: Squash::new(sr),
            room: Room::new(sr),
            volume: 1.0,
        };
        e.settle();
        e
    }

    pub fn set_param(&mut self, id: usize, value: f32) {
        if id < self.p.len() && value.is_finite() && self.p[id] != value {
            self.p[id] = value;
            self.dirty = true;
        }
    }

    /// Work the dials into the filters. Once a block at most.
    fn settle(&mut self) {
        self.dirty = false;
        let (sr, p) = (self.sr, self.p);
        self.tone[0].c = Coefs::lowshelf(180.0, p[id::LOW].clamp(-24.0, 24.0), sr);
        self.tone[1].c = Coefs::peak(570.0, 0.7, p[id::MID].clamp(-24.0, 24.0), sr);
        self.tone[2].c = Coefs::highshelf(1800.0, p[id::HIGH].clamp(-24.0, 24.0), sr);
        self.squash.set_ratio(p[id::COMPRESSION]);
        self.room.set_decay(p[id::ROOM_SIZE]);
        self.volume = 10f32.powf(p[id::VOLUME].clamp(-60.0, 12.0) / 20.0);
        let up = p[id::OCTAVE].clamp(-1.0, 2.0) * 12.0;
        for s in 0..4 {
            self.open_delay[s] = self.open[s].tune(hz(OPEN[s] + up).max(LOWEST_HZ + 1.0), 4.0, 0.5, sr);
        }
    }

    /// A note, `offset` samples from now.
    pub fn note(&mut self, offset: f64, midi: f32, velocity: f32, length: f64, mute: bool) {
        if !(midi.is_finite() && velocity.is_finite() && length.is_finite() && offset.is_finite()) || self.queue.len() >= QUEUE {
            return;
        }
        let q = Queued { frame: self.frame + offset.max(0.0) as u64, midi, velocity: velocity.clamp(0.0, 1.0), length: length.max(1.0), mute };
        let at = self.queue.iter().position(|o| o.frame > q.frame).unwrap_or(self.queue.len());
        self.queue.insert(at, q);
    }

    /// Stop: forget what is waiting and put a hand on the strings.
    pub fn all_off(&mut self) {
        self.queue.clear();
        self.voices.iter_mut().for_each(|v| v.release(0.08));
        // The open strings too; they are let go again once they are still.
        if self.hush == 0 {
            let up = self.p[id::OCTAVE].clamp(-1.0, 2.0) * 12.0;
            for s in 0..4 {
                self.open[s].damp(hz(OPEN[s] + up).max(LOWEST_HZ + 1.0), 0.08);
            }
        }
        self.hush = (0.4 * self.sr) as u32;
    }

    /// Which string a bassist would play `midi` on: low on the neck when
    /// there is a choice, without jumping about, and open when it can be.
    fn finger(&self, midi: f32) -> (usize, f32) {
        let mut best = (0, (midi - OPEN[0]).max(0.0), f32::MAX);
        for s in 0..4 {
            let fret = midi - OPEN[s];
            if fret < -0.01 || (fret > 12.0 && s < 3) {
                continue;
            }
            let shift = if fret < 0.5 { 0.5 } else { (fret - self.hand - 1.5).abs().max(1.5) - 1.5 };
            let cost = shift + 0.18 * fret;
            if cost < best.2 {
                best = (s, fret.max(0.0), cost);
            }
        }
        (best.0, best.1)
    }

    fn start(&mut self, q: Queued) {
        let p = self.p;
        let (string, fret) = self.finger(q.midi);
        let stopped = fret >= 0.5;
        if stopped {
            self.hand = (fret - 1.5).max(0.5);
        }
        // The plucking finger lands on the string first: what it was
        // playing stops.
        let mut free = None;
        for (i, v) in self.voices.iter_mut().enumerate() {
            if v.active && v.string == string {
                v.release(0.02);
            }
            if !v.active && free.is_none() {
                free = Some(i);
            }
        }
        // All in use: take the one let go longest ago, or else the oldest.
        let i = free.unwrap_or_else(|| {
            let key = |v: &Voice| (v.released as u64) << 62 | v.age;
            (0..VOICES).max_by_key(|&i| key(&self.voices[i])).unwrap_or(0)
        });

        let wobble = if stopped { (self.rng.bi() + self.rng.bi()) * 0.5 * p[id::INTONATION] } else { 0.0 };
        let freq = hz(q.midi + 12.0 * p[id::OCTAVE].clamp(-1.0, 2.0) + wobble / 100.0).max(LOWEST_HZ + 1.0);
        let vel = q.velocity;
        // A fingertip is softer than the nut: stopped notes die sooner and
        // duller than open ones. Low notes ring longer than high ones.
        let (ring, shine) = if stopped { (1.0, 1.0) } else { (1.7, 1.8) };
        let register = (55.0 / hz(q.midi)).powf(0.35);
        let hard = (p[id::ATTACK] + (vel - 0.8) * 0.6).clamp(0.0, 1.0);
        // The wave runs faster along the thinner strings, so the same
        // finger is a shorter pull on them.
        let thin = (hz(OPEN[0]) / hz(OPEN[string])).powf(0.5);
        let width = 0.006 * (0.0009f32 / 0.006).powf(hard) * thin * (1.0 + 0.1 * self.rng.bi());
        // The finger stays over the end of the fingerboard, so it is nearer
        // the middle of a shorter string (a player follows only part way).
        let position = p[id::POSITION] * (1.0 + 0.6 * (2f32.powf(fret / 12.0) - 1.0)) * (1.0 + 0.07 * self.rng.bi());
        let loud = vel.powf(1.2) * (1.0 + 0.08 * self.rng.bi());
        let pluck = Pluck {
            freq,
            velocity: vel,
            length: q.length,
            mute: q.mute,
            string,
            fret,
            t60: p[id::SUSTAIN] * p[id::SUSTAIN_SCALE] * ring * register,
            t60_high: p[id::HIGH_RING] * p[id::HIGH_SCALE] * shine,
            position: position.min(0.5),
            width,
            noise: p[id::FINGER_NOISE],
            bite: p[id::BITE],
            // The bridge filter falls 6 dB an octave: lift higher notes so
            // the scale is even.
            gain: loud * (freq / 55.0).powf(0.65),
        };
        self.voices[i].pluck(&pluck, &mut self.rng);
        let knock = loud * p[id::FINGER_NOISE] * p[id::THUMP_SCALE];
        self.thump = self.thump.max(knock);
        self.tick = self.tick.max(knock * (0.4 + hard));
    }

    /// The next `l.len()` samples.
    pub fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        if self.hush > 0 {
            self.hush = self.hush.saturating_sub(l.len() as u32);
            // the hand comes off: the open strings ring as before
            self.dirty |= self.hush == 0;
        } else if self.dirty {
            self.settle();
        }
        let p = self.p;
        let box_amount = (p[id::BODY] * p[id::BODY_SCALE]).clamp(0.0, 3.0);
        let hum = p[id::SYMPATHETIC].clamp(0.0, 2.0) * SYMPATHETIC_GAIN;
        let wet = p[id::ROOM].clamp(0.0, 1.0) * ROOM_GAIN;
        for i in 0..l.len().min(r.len()) {
            while !self.queue.is_empty() && self.queue[0].frame <= self.frame {
                let q = self.queue.remove(0);
                self.start(q);
            }
            let mut strings = 0.0;
            // A string with a finger on it cannot hum along.
            let mut held = [false; 4];
            for v in self.voices.iter_mut().filter(|v| v.active) {
                strings += v.next();
                held[v.string] |= !v.released && v.fret >= 0.5;
            }
            let mut along = 0.0;
            for s in 0..4 {
                let x = if held[s] { 0.0 } else { strings * hum };
                along += self.open[s].next(x, self.open_delay[s]) * if held[s] { 0.0 } else { 1.0 };
            }
            let bridge = self.push.next(strings + along) * STRING_GAIN;
            let rough = self.thump_tone[0].next(self.rng.bi() * self.thump);
            let knock = self.thump_tone[1].next(rough) * THUMP_GAIN + self.tick_tone.next(self.rng.bi() * self.tick) * TICK_GAIN;
            self.thump *= self.thump_fall;
            self.tick *= self.tick_fall;

            let mut x = self.body.next(bridge + knock, box_amount);
            for t in self.tone.iter_mut() {
                x = t.next(x);
            }
            x = self.squash.next(x);
            let (wl, wr) = self.room.next(x);
            l[i] = soft((x + wl * wet) * self.volume);
            r[i] = soft((x + wr * wet) * self.volume);
            self.frame += 1;
        }
    }
}

/// Nothing leaves louder than full scale, and it bends before it gets there.
fn soft(x: f32) -> f32 {
    let a = x.abs();
    if a <= 0.7 {
        x
    } else {
        x.signum() * (0.7 + 0.3 * ((a - 0.7) / 0.3).tanh())
    }
}
