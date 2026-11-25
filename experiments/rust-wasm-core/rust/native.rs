use std::io::{self, Read, Write};
use synvista_rust_wasm_core::process_bytes;

fn main() -> io::Result<()> {
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    loop {
        let mut header = [0_u8; 8];
        match input.read_exact(&mut header) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
            Err(error) => return Err(error),
        }
        let operation = u32::from_le_bytes(header[..4].try_into().expect("operation header"));
        let length = u32::from_le_bytes(header[4..].try_into().expect("length header")) as usize;
        let mut bytes = Vec::new();
        bytes.try_reserve_exact(length).map_err(io::Error::other)?;
        bytes.resize(length, 0);
        input.read_exact(&mut bytes)?;
        let response = process_bytes(operation, &bytes);
        let response_length = u32::try_from(response.len())
            .map_err(|_| io::Error::other("native response exceeds u32"))?;
        output.write_all(&response_length.to_le_bytes())?;
        output.write_all(&response)?;
        output.flush()?;
    }
}
