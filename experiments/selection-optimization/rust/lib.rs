use std::cell::RefCell;

struct Tree {
    ids: Vec<usize>,
    max: Vec<f64>,
}
pub struct Kernel {
    starts: Vec<f64>,
    ends: Vec<f64>,
    trees: Vec<Tree>,
    offsets: Vec<usize>,
    adjacency: Vec<u32>,
    subjects: Vec<usize>,
    marks: Vec<u32>,
    generation: u32,
}
fn augment(ids: &[usize], ends: &[f64], max: &mut [f64], lo: usize, hi: usize) -> f64 {
    if lo >= hi {
        return 0.0;
    }
    let mid = (lo + hi) / 2;
    let value = ends[ids[mid]]
        .max(augment(ids, ends, max, lo, mid))
        .max(augment(ids, ends, max, mid + 1, hi));
    max[mid] = value;
    value
}
struct Range {
    start: f64,
    end: f64,
    overlap: bool,
}
fn walk(k: &Kernel, t: &Tree, range: &Range, lo: usize, hi: usize, out: &mut Vec<u32>) {
    if lo >= hi {
        return;
    }
    let mid = (lo + hi) / 2;
    if t.max[mid] <= range.start || k.starts[t.ids[lo]] >= range.end {
        return;
    }
    walk(k, t, range, lo, mid, out);
    let id = t.ids[mid];
    if if range.overlap {
        k.starts[id] < range.end && k.ends[id] > range.start
    } else {
        k.starts[id] >= range.start && k.ends[id] <= range.end
    } {
        out.push(id as u32);
    }
    walk(k, t, range, mid + 1, hi, out);
}
// Count-only visitor borrows index fields separately from mutable membership marks.
fn visit(
    starts: &[f64],
    ends: &[f64],
    t: &Tree,
    range: &Range,
    lo: usize,
    hi: usize,
    matched: &mut impl FnMut(usize),
) {
    if lo >= hi {
        return;
    }
    let mid = (lo + hi) / 2;
    if t.max[mid] <= range.start || starts[t.ids[lo]] >= range.end {
        return;
    }
    visit(starts, ends, t, range, lo, mid, matched);
    let id = t.ids[mid];
    if if range.overlap {
        starts[id] < range.end && ends[id] > range.start
    } else {
        starts[id] >= range.start && ends[id] <= range.end
    } {
        matched(id);
    }
    visit(starts, ends, t, range, mid + 1, hi, matched);
}
impl Kernel {
    pub fn new(data: &[f64], n: usize, m: usize, groups: usize) -> Option<Self> {
        if n > 1_000_000 || m > 2_000_000 || groups > 100_000 || data.len() != n * 5 + m * 2 {
            return None;
        }
        let mut starts = Vec::with_capacity(n);
        let mut ends = Vec::with_capacity(n);
        let mut ranks = Vec::with_capacity(n);
        let mut trees: Vec<Tree> = (0..groups)
            .map(|_| Tree {
                ids: Vec::new(),
                max: Vec::new(),
            })
            .collect();
        for i in 0..n {
            let (s, e) = (data[5 * i], data[5 * i + 1]);
            if !safe(s) || !safe(e) || s >= e || !safe(data[5 * i + 4]) {
                return None;
            }
            starts.push(s);
            ends.push(e);
            ranks.push(data[5 * i + 4]);
            for col in [2, 3] {
                let g = data[5 * i + col];
                if g == -1.0 {
                    continue;
                }
                if !safe(g) || g >= groups as f64 {
                    return None;
                }
                trees[g as usize].ids.push(i);
            }
        }
        for tree in &mut trees {
            tree.ids.sort_unstable_by(|&a, &b| {
                starts[a]
                    .partial_cmp(&starts[b])
                    .unwrap()
                    .then(ends[a].partial_cmp(&ends[b]).unwrap())
                    .then(ranks[a].partial_cmp(&ranks[b]).unwrap())
            });
            tree.max.resize(tree.ids.len(), 0.0);
            augment(&tree.ids, &ends, &mut tree.max, 0, tree.ids.len());
        }
        let mut offsets = vec![0; n + 1];
        let mut subjects = Vec::with_capacity(m);
        for p in 0..m {
            let q = data[n * 5 + p * 2];
            let s = data[n * 5 + p * 2 + 1];
            if !safe(q) || !safe(s) || q >= n as f64 || s >= n as f64 {
                return None;
            }
            offsets[q as usize + 1] += 1;
            subjects.push(s as usize);
        }
        for i in 1..=n {
            offsets[i] += offsets[i - 1];
        }
        let mut cursor = offsets.clone();
        let mut adjacency = vec![0; m];
        for p in 0..m {
            let q = data[n * 5 + p * 2] as usize;
            adjacency[cursor[q]] = p as u32;
            cursor[q] += 1;
        }
        Some(Self {
            starts,
            ends,
            trees,
            offsets,
            adjacency,
            subjects,
            marks: vec![0; n],
            generation: 0,
        })
    }
    fn valid_args(&self, args: &[f64; 8]) -> bool {
        for i in [0, 4] {
            if !safe(args[i])
                || args[i] >= self.trees.len() as f64
                || !safe(args[i + 1])
                || !safe(args[i + 2])
                || args[i + 1] >= args[i + 2]
                || ![0.0, 1.0].contains(&args[i + 3])
            {
                return false;
            }
        }
        true
    }
    fn next_generation(&mut self) {
        self.generation = self.generation.wrapping_add(1);
        if self.generation == 0 {
            self.marks.fill(0);
            self.generation = 1;
        }
    }
    pub fn query(&mut self, args: &[f64; 8]) -> Option<Vec<u32>> {
        if !self.valid_args(args) {
            return None;
        }
        let mut q = Vec::new();
        let mut s = Vec::new();
        for (i, out) in [(0, &mut q), (4, &mut s)] {
            let t = &self.trees[args[i] as usize];
            walk(
                self,
                t,
                &Range {
                    start: args[i + 1],
                    end: args[i + 2],
                    overlap: args[i + 3] != 0.0,
                },
                0,
                t.ids.len(),
                out,
            );
        }
        self.next_generation();
        for &id in &s {
            self.marks[id as usize] = self.generation;
        }
        let mut pairs = Vec::new();
        for &id in &q {
            for j in self.offsets[id as usize]..self.offsets[id as usize + 1] {
                let p = self.adjacency[j];
                if self.marks[self.subjects[p as usize]] == self.generation {
                    pairs.push(p);
                }
            }
        }
        pairs.sort_unstable();
        let mut out = Vec::with_capacity(3 + q.len() + s.len() + pairs.len());
        out.extend([q.len() as u32, s.len() as u32, pairs.len() as u32]);
        out.extend(q);
        out.extend(s);
        out.extend(pairs);
        Some(out)
    }
    pub fn count(&mut self, args: &[f64; 8]) -> Option<[u32; 3]> {
        if !self.valid_args(args) {
            return None;
        }
        self.next_generation();
        let generation = self.generation;
        let range = |i: usize| Range {
            start: args[i + 1],
            end: args[i + 2],
            overlap: args[i + 3] != 0.0,
        };
        let mut counts = [0; 3];
        let marks = &mut self.marks;
        let subject_tree = &self.trees[args[4] as usize];
        visit(
            &self.starts,
            &self.ends,
            subject_tree,
            &range(4),
            0,
            subject_tree.ids.len(),
            &mut |id| {
                counts[1] += 1;
                marks[id] = generation;
            },
        );
        let query_tree = &self.trees[args[0] as usize];
        visit(
            &self.starts,
            &self.ends,
            query_tree,
            &range(0),
            0,
            query_tree.ids.len(),
            &mut |id| {
                counts[0] += 1;
                for j in self.offsets[id]..self.offsets[id + 1] {
                    let p = self.adjacency[j] as usize;
                    if marks[self.subjects[p]] == generation {
                        counts[2] += 1;
                    }
                }
            },
        );
        Some(counts)
    }
}
fn safe(x: f64) -> bool {
    x.is_finite() && x >= 0.0 && x <= 9_007_199_254_740_991.0 && x.fract() == 0.0
}

// Each Wasm instance owns one private state. No raw pointer is accepted from JS;
// input allocation and output locations remain valid until the next documented call.
#[derive(Default)]
struct State {
    input: Vec<f64>,
    kernel: Option<Kernel>,
    output: Vec<u32>,
    counts: [u32; 3],
}
thread_local! { static STATE: RefCell<State> = RefCell::new(State::default()); }
// SAFETY: qb_* names are unique exports of this dependency-free experimental crate.
#[unsafe(no_mangle)]
pub extern "C" fn qb_input(len: usize) -> *mut f64 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.input = vec![0.0; len.min(9_000_000)];
        s.input.as_mut_ptr()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn qb_prepare(n: usize, m: usize, groups: usize) -> u32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.kernel = Kernel::new(&s.input, n, m, groups);
        s.input = Vec::new();
        u32::from(s.kernel.is_some())
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn qb_query(
    qg: f64,
    qs: f64,
    qe: f64,
    qm: f64,
    sg: f64,
    ss: f64,
    se: f64,
    sm: f64,
) -> usize {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.output = s
            .kernel
            .as_mut()
            .and_then(|k| k.query(&[qg, qs, qe, qm, sg, ss, se, sm]))
            .unwrap_or_default();
        s.output.len()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn qb_output() -> *const u32 {
    STATE.with(|s| s.borrow().output.as_ptr())
}
#[unsafe(no_mangle)]
pub extern "C" fn qb_count(
    qg: f64,
    qs: f64,
    qe: f64,
    qm: f64,
    sg: f64,
    ss: f64,
    se: f64,
    sm: f64,
) -> u32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        // A direct count never retains a previous ordinal output; capacity may not shrink.
        s.output = Vec::new();
        s.counts = [0; 3];
        match s
            .kernel
            .as_mut()
            .and_then(|k| k.count(&[qg, qs, qe, qm, sg, ss, se, sm]))
        {
            Some(counts) => {
                s.counts = counts;
                1
            }
            None => 0,
        }
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn qb_counts() -> *const u32 {
    STATE.with(|s| s.borrow().counts.as_ptr())
}
#[unsafe(no_mangle)]
pub extern "C" fn qb_dispose() {
    STATE.with(|s| *s.borrow_mut() = State::default());
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn long_interval_and_order() {
        let data = [
            0., 1000., 0., -1., 0., 10., 11., 0., -1., 1., 10., 11., -1., 1., 0., 0., 2., 1., 2.,
        ];
        let mut k = Kernel::new(&data, 3, 2, 2).unwrap();
        assert_eq!(
            k.query(&[0., 10., 11., 1., 1., 10., 11., 0.]).unwrap(),
            vec![2, 1, 2, 0, 1, 2, 0, 1]
        );
        assert_eq!(
            k.query(&[0., 11., 12., 0., 1., 11., 12., 1.]).unwrap(),
            vec![0, 0, 0]
        );
    }
    #[test]
    fn rejects_lossy_transport() {
        assert!(Kernel::new(&[0., 9_007_199_254_740_992., 0., -1., 0.], 1, 0, 1).is_none());
        assert!(Kernel::new(&[0., 1., 0.5, -1., 0.], 1, 0, 1).is_none());
    }
    #[test]
    fn direct_counts_interleave_with_owned_ordinals_and_recover_from_bad_args() {
        let data = [
            -0., 1000., 0., -1., 0., 10., 11., 0., -1., 1., 10., 11., -1., 1., 0., 10., 11., -1.,
            1., 1., 10., 11., -1., 1., 2., 0., 2., 0., 3., 1., 2.,
        ];
        let mut k = Kernel::new(&data, 5, 3, 2).unwrap();
        let broad = [0., 10., 11., 1., 1., 10., 11., 0.];
        let empty = [0., 11., 12., 0., 1., 11., 12., 1.];
        let prior = k.query(&broad).unwrap();
        assert_eq!(k.count(&broad), Some([2, 3, 3]));
        assert_eq!(k.count(&empty), Some([0, 0, 0]));
        assert_eq!(k.query(&broad).unwrap(), prior);
        for (i, values) in [
            (0, vec![-1., 2., 0.5, f64::NAN]),
            (1, vec![-1., 10.5, f64::INFINITY, 9_007_199_254_740_992.]),
            (2, vec![10., 9.]),
            (3, vec![-1., 0.5, 2., f64::NAN]),
            (4, vec![2., 0.5]),
            (5, vec![-1., 10.5]),
            (6, vec![10., 9_007_199_254_740_992.]),
            (7, vec![2., f64::INFINITY]),
        ] {
            for value in values {
                let mut invalid = broad;
                invalid[i] = value;
                assert_eq!(k.count(&invalid), None);
                assert_eq!(k.query(&invalid), None);
                assert_eq!(k.count(&broad), Some([2, 3, 3]));
            }
        }
        assert_eq!(k.query(&broad).unwrap(), prior);
    }
    #[test]
    fn count_abi_distinguishes_valid_zero_totals_from_failure_and_recovers() {
        qb_dispose();
        assert_eq!(qb_count(0., 0., 1., 0., 1., 0., 1., 0.), 0);
        assert_eq!(qb_prepare(0, 0, 2), 1);
        assert_eq!(qb_count(0., 0., 1., 0., 1., 0., 1., 0.), 1);
        assert_eq!(qb_count(0., 0., 1., 2., 1., 0., 1., 0.), 0);
        assert_eq!(qb_count(0., -0., 1., 0., 1., -0., 1., 1.), 1);
        assert_eq!(qb_query(0., 0., 1., 0., 1., 0., 1., 0.), 3);
        qb_dispose();
        assert_eq!(qb_count(0., 0., 1., 0., 1., 0., 1., 0.), 0);
    }
}
