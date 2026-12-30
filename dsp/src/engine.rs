//! The instrument: four strings, a body, tone controls, a compressor and
//! a room. Notes come in stamped with the sample they start on.

use crate::body::{Body, Shape};
use crate::filters::{Biquad, Coefs, OnePole, Rng};
use crate::room::{Room, Squash};
use crate::string::{Loop, Pluck, Voice};

/// The dials: each one's name in this file, its name on the page, and
/// where it rests. `src/audio/settings.js` has the same names and values
/// (a test there says so).
macro_rules! dials {
    ($($id:ident $name:literal $rest:expr;)*) => {
        #[allow(non_camel_case_types, clippy::upper_case_acronyms)]
        #[derive(Clone, Copy)]
        #[repr(usize)]
        enum P { $($id),* }
        pub const PARAMS: &[(&str, f32)] = &[$(($name, $rest)),*];
    };
}

dials! {
    OCTAVE "octave" 0.0;            // whole instrument up or down, in octaves
    // the finger
    ATTACK "attack" 0.35;           // 0 the soft pad of the finger, 1 a hard pull
    POSITION "position" 0.27;       // where it pulls: share of the open string from the bridge
    VARIETY "variety" 0.6;          // how unlike one pluck is to the next
    TOUCH "touch" 1.2;              // how much louder a harder note is
    VEL_BRIGHT "velBright" 0.6;     // how much brighter a harder note is
    // the string
    SUSTAIN "sustain" 2.4;          // seconds a stopped A1 takes to fall 60 dB
    HIGH_RING "highRing" 0.22;      // the same for its overtones around 1.5 kHz
    OPEN_RING "openRing" 1.7;       // how much longer an open string rings
    BLOOM "bloom" 0.5;              // share of the sound that dies early: thud against ring
    BLOOM_TIME "bloomTime" 0.4;     // how early, as a share of the ring
    SHIMMER "shimmer" 1.5;          // cents between the string's two directions
    REGISTER "registerTilt" 0.35;   // how much longer low notes ring than high
    GROWL "growl" 0.3;              // the string rattling on the fingerboard
    BITE "bite" 8.0;                // cents a hard note starts sharp
    SCOOP "scoop" 6.0;              // cents a note may slide up into pitch
    DRIFT "drift" 2.0;              // cents the pitch wanders as it rings
    INTONATION "intonation" 4.0;    // cents a stopped note may be off: there are no frets
    // the noise of the pluck
    THUMP "thump" 0.5;              // the thud through the body
    THUMP_TONE "thumpTone" 300.0;   // Hz
    THUMP_LENGTH "thumpLength" 14.0; // ms
    CLICK "click" 0.12;             // the fingertip's tick
    CLICK_TONE "clickTone" 1500.0;  // Hz
    CLICK_LENGTH "clickLength" 3.0; // ms
    HISS "hiss" 0.3;                // skin on string, at the note's own pitch
    // the box
    STRING "string" 0.6;            // bare string heard beside the box
    BODY "body" 1.1;                // how much box
    BODY_SIZE "bodySize" 1.0;
    BODY_RING "bodyRing" 1.0;
    AIR "air" 0.8;                  // the air inside, near 60 Hz
    WOOD "wood" 1.0;                // 100 to 300 Hz
    HONK "honk" 0.7;                // 400 to 700 Hz
    PRESENCE "presence" 0.5;        // 1 kHz and up
    TOP_CUT "topCut" 2600.0;        // Hz: a microphone at a distance hears less top
    LOW_CUT "lowCut" 30.0;          // Hz
    SYMPATHETIC "sympathetic" 0.3;  // the open strings humming along
    SYMP_RING "sympRing" 4.0;       // seconds
    // the desk
    DRIVE "drive" 0.0;              // a warm overload
    LOW "low" 0.0;                  // dB at 180 Hz and below
    MID "mid" 0.0;
    MID_FREQ "midFreq" 570.0;
    HIGH "high" 0.0;                // dB at 1.8 kHz and above
    COMPRESSION "compression" 4.0;  // ratio
    THRESHOLD "threshold" -24.0;    // dB
    COMP_ATTACK "compAttack" 5.0;   // ms
    COMP_RELEASE "compRelease" 150.0; // ms
    ROOM "room" 0.16;
    ROOM_SIZE "roomSize" 1.2;       // seconds
    ROOM_TONE "roomTone" 3200.0;    // Hz
    ROOM_WIDTH "roomWidth" 1.0;
    VOLUME "volume" 0.0;            // dB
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
/// These bring each part to a working level. Set by measuring.
const STRING_GAIN: f32 = 105.0;
const THUMP_GAIN: f32 = 1.4;
const CLICK_GAIN: f32 = 0.28;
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
    /// Which of the two plucking fingers is next: they are not alike.
    second_finger: bool,
    /// The open strings, ringing a little with whatever is played.
    open: [Loop; 4],
    open_delay: [f32; 4],
    open_push: OnePole,
    /// Samples left of a hand lying on the open strings.
    hush: u32,
    /// The finger letting go: a thud through the body, and a tick.
    thump: f32,
    thump_fall: f32,
    thump_tone: [OnePole; 2],
    click: f32,
    click_fall: f32,
    click_tone: Biquad,
    body: Body,
    tone: [Biquad; 3],
    squash: Squash,
    room: Room,
    volume: f32,
}

impl Engine {
    pub fn new(sr: f32, seed: u64) -> Engine {
        let mut p = [0.0; PARAMS.len()];
        for (slot, (_, rest)) in p.iter_mut().zip(PARAMS) {
            *slot = *rest;
        }
        let mut e = Engine {
            sr,
            frame: 0,
            p,
            dirty: true,
            rng: Rng::new(seed),
            queue: Vec::with_capacity(QUEUE),
            voices: (0..VOICES).map(|_| Voice::new(LOWEST_HZ, sr)).collect(),
            hand: 2.0,
            second_finger: false,
            open: [Loop::new(LOWEST_HZ, sr), Loop::new(LOWEST_HZ, sr), Loop::new(LOWEST_HZ, sr), Loop::new(LOWEST_HZ, sr)],
            open_delay: [100.0; 4],
            open_push: OnePole::new(20.0, sr),
            hush: 0,
            thump: 0.0,
            thump_fall: 0.0,
            thump_tone: [OnePole::new(300.0, sr); 2],
            click: 0.0,
            click_fall: 0.0,
            click_tone: Biquad::new(Coefs::bandpass(1500.0, 0.8, sr)),
            body: Body::new(sr),
            tone: [Biquad::new(Coefs::PASS); 3],
            squash: Squash::new(sr),
            room: Room::new(sr),
            volume: 1.0,
        };
        e.settle();
        e
    }

    #[inline]
    fn v(&self, dial: P) -> f32 {
        self.p[dial as usize]
    }

    pub fn set_param(&mut self, id: usize, value: f32) {
        if id < self.p.len() && value.is_finite() && self.p[id] != value {
            self.p[id] = value;
            self.dirty = true;
        }
    }

    fn up(&self) -> f32 {
        self.v(P::OCTAVE).clamp(-1.0, 2.0) * 12.0
    }

    /// Work the dials into the filters. Once a block at most.
    fn settle(&mut self) {
        self.dirty = false;
        let sr = self.sr;
        self.tone[0].c = Coefs::lowshelf(180.0, self.v(P::LOW).clamp(-24.0, 24.0), sr);
        self.tone[1].c = Coefs::peak(self.v(P::MID_FREQ).clamp(100.0, 4000.0), 0.7, self.v(P::MID).clamp(-24.0, 24.0), sr);
        self.tone[2].c = Coefs::highshelf(1800.0, self.v(P::HIGH).clamp(-24.0, 24.0), sr);
        self.squash.set(self.v(P::COMPRESSION), self.v(P::THRESHOLD), self.v(P::COMP_ATTACK) / 1000.0, self.v(P::COMP_RELEASE) / 1000.0, sr);
        self.room.set(self.v(P::ROOM_SIZE), self.v(P::ROOM_TONE), self.v(P::ROOM_WIDTH), sr);
        self.volume = 10f32.powf(self.v(P::VOLUME).clamp(-60.0, 12.0) / 20.0);
        self.body.shape(
            &Shape {
                size: self.v(P::BODY_SIZE),
                ring: self.v(P::BODY_RING),
                families: [self.v(P::AIR), self.v(P::WOOD), self.v(P::HONK), self.v(P::PRESENCE)].map(|g| g.clamp(0.0, 4.0)),
                top: self.v(P::TOP_CUT),
                bottom: self.v(P::LOW_CUT),
            },
            sr,
        );
        let up = self.up();
        let ring = self.v(P::SYMP_RING).clamp(0.2, 12.0);
        for s in 0..4 {
            self.open_delay[s] = self.open[s].tune(hz(OPEN[s] + up).max(LOWEST_HZ + 1.0), ring, ring * 0.125, sr);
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
            let up = self.up();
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
        let sr = self.sr;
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

        // No two plucks alike: every figure below is spread a little, and
        // the two fingers that take turns are not the same finger.
        let vary = self.v(P::VARIETY).clamp(0.0, 1.5);
        self.second_finger = !self.second_finger;
        let finger = if self.second_finger { -1.0 } else { 1.0 } * 0.5 * vary;
        let mut spread = |amount: f32| -> f32 { 1.0 + amount * vary * self.rng.bi() };
        let (r_width, r_place, r_loud, r_hiss, r_thump, r_thump_tone, r_click_len) = (spread(0.2), spread(0.15), spread(0.15), spread(0.5), spread(0.4), spread(0.3), spread(0.6));
        let lean = 0.5 + 0.3 * vary * self.rng.bi();
        // A click is sometimes hardly there and now and then sharp.
        let r_click = 2f32.powf((self.rng.bi() + self.rng.bi() - 0.6) * 1.6 * vary);
        let r_click_tone = 2f32.powf(self.rng.bi() * 0.8 * vary);
        let scoop_roll = self.rng.unit();
        let wobble = if stopped { (self.rng.bi() + self.rng.bi()) * 0.5 * self.v(P::INTONATION) } else { 0.0 };

        let freq = hz(q.midi + self.up() + wobble / 100.0).max(LOWEST_HZ + 1.0);
        let vel = q.velocity;
        // A fingertip is softer than the nut: stopped notes die sooner and
        // duller than open ones. Low notes ring longer than high ones.
        let open_ring = self.v(P::OPEN_RING).clamp(0.5, 4.0);
        let (ring, shine) = if stopped { (1.0, 1.0) } else { (open_ring, open_ring) };
        let register = (55.0 / hz(q.midi)).powf(self.v(P::REGISTER).clamp(0.0, 1.5));
        let hard = (self.v(P::ATTACK) + (vel - 0.8) * self.v(P::VEL_BRIGHT) + 0.12 * finger).clamp(0.0, 1.0);
        // The wave runs faster along the thinner strings, so the same
        // finger is a shorter pull on them.
        let thin = (hz(OPEN[0]) / hz(OPEN[string])).powf(0.5);
        let width = 0.006 * (0.0009f32 / 0.006).powf(hard) * thin * r_width;
        // The finger stays over the end of the fingerboard, so it is nearer
        // the middle of a shorter string (a player follows only part way).
        let position = self.v(P::POSITION) * (1.0 + 0.6 * (2f32.powf(fret / 12.0) - 1.0)) * r_place * (1.0 - 0.08 * finger);
        let loud = vel.powf(self.v(P::TOUCH).clamp(0.2, 3.0)) * r_loud;
        let pluck = Pluck {
            freq,
            velocity: vel,
            length: q.length,
            mute: q.mute,
            string,
            fret,
            t60: self.v(P::SUSTAIN) * ring * register,
            t60_high: self.v(P::HIGH_RING) * shine,
            position: position.min(0.5),
            width,
            noise: self.v(P::HISS).max(0.0) * r_hiss,
            lean,
            bite: self.v(P::BITE),
            // mostly a little, now and then a real slide
            scoop: if stopped { self.v(P::SCOOP) * scoop_roll * scoop_roll * scoop_roll * 3.0 } else { 0.0 },
            drift: self.v(P::DRIFT).clamp(0.0, 50.0),
            fast_share: self.v(P::BLOOM),
            fast_t60: self.v(P::BLOOM_TIME),
            detune: self.v(P::SHIMMER).clamp(0.0, 20.0),
            growl: self.v(P::GROWL),
            // A touch more for higher notes, set by measuring, so that
            // the scale is even from the low E to the top.
            gain: loud * (freq / 55.0).powf(0.1),
        };
        self.voices[i].pluck(&pluck, &mut self.rng);

        self.thump = self.thump.max(loud * self.v(P::THUMP).max(0.0) * r_thump);
        self.thump_fall = (-1.0 / (self.v(P::THUMP_LENGTH).clamp(1.0, 200.0) * 0.001 * sr)).exp();
        let thump_hz = self.v(P::THUMP_TONE).clamp(60.0, 4000.0) * r_thump_tone;
        self.thump_tone.iter_mut().for_each(|f| f.set(thump_hz, sr));
        self.click = self.click.max(loud * self.v(P::CLICK).max(0.0) * r_click * (0.6 + hard));
        self.click_fall = (-1.0 / (self.v(P::CLICK_LENGTH).clamp(0.3, 50.0) * r_click_len.max(0.3) * 0.001 * sr)).exp();
        self.click_tone.c = Coefs::bandpass(self.v(P::CLICK_TONE).clamp(200.0, 8000.0) * r_click_tone, 0.8, sr);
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
        let direct = self.v(P::STRING).clamp(0.0, 3.0);
        let box_amount = self.v(P::BODY).clamp(0.0, 3.0);
        let hum = self.v(P::SYMPATHETIC).clamp(0.0, 2.0) * SYMPATHETIC_GAIN;
        let wet = self.v(P::ROOM).clamp(0.0, 1.0) * ROOM_GAIN;
        // Overload: more level into a curve that flattens, turned back down.
        let drive = self.v(P::DRIVE).clamp(0.0, 1.0);
        let (push, pull) = (1.0 + 11.0 * drive * drive, 1.0 / (1.0 + 11.0 * drive * drive).powf(0.6));
        for i in 0..l.len().min(r.len()) {
            while !self.queue.is_empty() && self.queue[0].frame <= self.frame {
                let q = self.queue.remove(0);
                self.start(q);
            }
            let (mut moving, mut bridge) = (0.0, 0.0);
            // A string with a finger on it cannot hum along.
            let mut held = [false; 4];
            for v in self.voices.iter_mut().filter(|v| v.active) {
                moving += v.next();
                bridge += v.push;
                held[v.string] |= !v.released && v.fret >= 0.5;
            }
            let mut along = 0.0;
            for s in 0..4 {
                let x = if held[s] { 0.0 } else { moving * hum };
                along += self.open[s].next(x, self.open_delay[s]) * if held[s] { 0.0 } else { 1.0 };
            }
            bridge = (bridge + self.open_push.next(along)) * STRING_GAIN;
            let rough = self.thump_tone[0].next(self.rng.bi() * self.thump);
            let knock = self.thump_tone[1].next(rough) * THUMP_GAIN + self.click_tone.next(self.rng.bi() * self.click) * CLICK_GAIN;
            self.thump *= self.thump_fall;
            self.click *= self.click_fall;

            let mut x = self.body.next(bridge + knock, direct, box_amount);
            if drive > 0.0 {
                // lopsided, as a valve is: it adds the octave as well
                let d = x * push;
                x = ((d + 0.15 * d * d).clamp(-3.0, 3.0)).tanh() * pull;
            }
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
