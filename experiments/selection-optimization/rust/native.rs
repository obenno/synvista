use query_benchmark::Kernel;
use std::{fs, time::Instant};
fn main() {
    let args: Vec<String> = std::env::args().collect();
    let bytes = fs::read(&args[1]).expect("numeric fixture");
    let data: Vec<f64> = bytes
        .chunks_exact(8)
        .map(|b| f64::from_le_bytes(b.try_into().unwrap()))
        .collect();
    let (n, m, g): (usize, usize, usize) = (
        args[2].parse().unwrap(),
        args[3].parse().unwrap(),
        args[4].parse().unwrap(),
    );
    let qbytes = fs::read(&args[5]).expect("numeric queries");
    let queries: Vec<[f64; 8]> = qbytes
        .chunks_exact(64)
        .map(|b| {
            std::array::from_fn(|i| f64::from_le_bytes(b[i * 8..i * 8 + 8].try_into().unwrap()))
        })
        .collect();
    let start = Instant::now();
    let mut k = Kernel::new(&data, n, m, g).expect("valid columns");
    let prep = start.elapsed().as_secs_f64() * 1000.;
    let count_only = args.iter().skip(6).any(|arg| arg == "--count");
    if count_only {
        if args.iter().skip(6).any(|arg| arg == "--dump") {
            let results: Vec<[u32; 3]> = queries.iter().map(|q| k.count(q).unwrap()).collect();
            println!("{results:?}");
            return;
        }
        for _ in 0..3 {
            for q in &queries {
                std::hint::black_box(k.count(q).unwrap());
            }
        }
        let mut checksum: u64 = 0;
        let samples: Vec<f64> = queries
            .iter()
            .map(|q| {
                let start = Instant::now();
                let counts = k.count(q).unwrap();
                let elapsed = start.elapsed().as_secs_f64() * 1000.;
                for x in counts {
                    checksum = checksum.wrapping_mul(31).wrapping_add(x as u64);
                }
                elapsed
            })
            .collect();
        println!(
            "{{\"mode\":\"direct-count\",\"indexMs\":{prep},\"queryMs\":{samples:?},\"checksum\":\"{checksum}\",\"scope\":\"native numeric direct count only; excludes JS validation and completed consumer\"}}"
        );
        return;
    }
    if args.get(6).is_some_and(|s| s == "--dump") {
        let results: Vec<Vec<u32>> = queries.iter().map(|q| k.query(q).unwrap()).collect();
        println!("{results:?}");
        return;
    }
    for _ in 0..3 {
        for q in &queries {
            std::hint::black_box(k.query(q).unwrap());
        }
    }
    let mut checksum: u64 = 0;
    let samples: Vec<f64> = queries
        .iter()
        .map(|q| {
            let start = Instant::now();
            let out = k.query(q).unwrap();
            let elapsed = start.elapsed().as_secs_f64() * 1000.;
            for x in out {
                checksum = checksum.wrapping_mul(31).wrapping_add(x as u64);
            }
            elapsed
        })
        .collect();
    println!(
        "{{\"indexMs\":{prep},\"queryMs\":{samples:?},\"checksum\":\"{checksum}\",\"scope\":\"native numeric kernel only; excludes JS validation and materialization\"}}"
    );
}
