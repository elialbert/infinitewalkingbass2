use walkingbass_dsp::engine::{param_id, Engine};

const SR: f32 = 48000.0;

fn set(e: &mut Engine, name: &str, v: f32) {
    e.set_param(param_id(name).unwrap(), v);
}

fn render(e: &mut Engine, seconds: f32) -> Vec<f32> {
    let mut out = Vec::new();
    let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
    for _ in 0..(seconds * SR / 128.0) as usize {
        e.process(&mut l, &mut r);
        out.extend_from_slice(&l);
    }
    out
}

fn peak(x: &[f32]) -> f32 {
    x.iter().fold(0.0, |m, v| m.max(v.abs()))
}

/// How much of `x` is at `freq`.
fn at(x: &[f32], freq: f32) -> f32 {
    let (mut re, mut im) = (0.0f64, 0.0f64);
    for (i, v) in x.iter().enumerate() {
        let w = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / x.len() as f64).cos();
        let ph = 2.0 * std::f64::consts::PI * freq as f64 * i as f64 / SR as f64;
        re += *v as f64 * w * ph.cos();
        im += *v as f64 * w * ph.sin();
    }
    (re * re + im * im).sqrt() as f32
}

/// The strongest frequency near `near`, in cents away from it.
fn cents_off(x: &[f32], near: f32) -> f32 {
    let mut best = (0.0, 0.0);
    for c in -60..=60 {
        let c = c as f32 * 0.5;
        let a = at(x, near * 2f32.powf(c / 1200.0));
        if a > best.1 {
            best = (c, a);
        }
    }
    best.0
}

#[test]
fn every_dial_has_one_number() {
    assert_eq!(param_id("octave"), Some(0));
    assert!(param_id("volume").is_some());
    assert!(param_id("growl").is_some());
    assert_eq!(param_id("tempo"), None);
}

#[test]
fn notes_are_in_tune() {
    for (midi, hz) in [(28.0, 41.203), (33.0, 55.0), (36.0, 65.406), (45.0, 110.0), (53.0, 174.614)] {
        let mut e = Engine::new(SR, 1);
        set(&mut e, "intonation", 0.0);
        set(&mut e, "bite", 0.0);
        set(&mut e, "scoop", 0.0);
        set(&mut e, "drift", 0.0);
        set(&mut e, "growl", 0.0);
        set(&mut e, "sustain", 4.0);
        set(&mut e, "sympathetic", 0.0);
        e.note(0.0, midi, 0.8, SR as f64 * 3.0, false);
        let x = render(&mut e, 2.2);
        let off = cents_off(&x[9600..], hz);
        assert!(off.abs() <= 2.0, "midi {midi}: {off} cents out");
    }
}

#[test]
fn stays_in_bounds_and_finite_when_hammered() {
    let mut e = Engine::new(SR, 3);
    set(&mut e, "volume", 6.0);
    set(&mut e, "compression", 12.0);
    set(&mut e, "growl", 1.0);
    set(&mut e, "drive", 1.0);
    set(&mut e, "variety", 1.5);
    set(&mut e, "sustain", 8.0);
    for i in 0..400 {
        e.note(i as f64 * 1800.0, 28.0 + (i * 7 % 30) as f32, 1.0, 1700.0, i % 3 == 0);
    }
    let x = render(&mut e, 16.0);
    assert!(x.iter().all(|v| v.is_finite()));
    assert!(peak(&x) <= 1.0);
    assert!(peak(&x) > 0.1);
}

#[test]
fn a_stopped_note_goes_quiet() {
    let mut e = Engine::new(SR, 5);
    set(&mut e, "room", 0.0);
    set(&mut e, "sympathetic", 0.0);
    e.note(0.0, 40.0, 0.9, SR as f64 * 0.4, true);
    let x = render(&mut e, 1.5);
    let loud = peak(&x[4800..14400]);
    let after = peak(&x[48000..]);
    assert!(loud > 0.02, "peak {loud}");
    assert!(after < loud * 0.01, "still {after} of {loud}");
}

#[test]
fn all_off_silences_it() {
    let mut e = Engine::new(SR, 7);
    set(&mut e, "room", 0.0);
    e.note(0.0, 33.0, 0.9, SR as f64 * 10.0, false);
    e.note(48000.0 * 5.0, 38.0, 0.9, SR as f64, false);
    render(&mut e, 0.5);
    e.all_off();
    let x = render(&mut e, 6.0);
    assert!(peak(&x[72000..]) < 1.0e-3);
}

#[test]
fn works_at_other_sample_rates() {
    for sr in [44100.0, 96000.0] {
        let mut e = Engine::new(sr, 1);
        set(&mut e, "octave", -1.0);
        e.note(0.0, 28.0, 0.8, sr as f64, false);
        let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
        let mut top = 0.0f32;
        for _ in 0..600 {
            e.process(&mut l, &mut r);
            assert!(l.iter().chain(r.iter()).all(|v| v.is_finite()));
            top = top.max(peak(&l));
        }
        assert!(top > 0.01 && top <= 1.0);
    }
}
