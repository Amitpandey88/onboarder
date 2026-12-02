use portable_pty::PtySize;
use std::io::{self, Read};

pub const MAX_WRITE_FRAME: usize = 262_144;

#[derive(Debug, PartialEq, Eq)]
pub enum Frame {
    Write(Vec<u8>),
    Resize { cols: u16, rows: u16 },
}

pub fn validate_pty_size(cols: u16, rows: u16) -> Result<PtySize, &'static str> {
    if !(2..=500).contains(&cols) || !(2..=200).contains(&rows) {
        return Err("Invalid terminal dimensions");
    }
    Ok(PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    })
}

pub fn read_frame<R: Read>(reader: &mut R) -> io::Result<Option<Frame>> {
    let mut header = [0u8; 5];
    match reader.read_exact(&mut header) {
        Ok(()) => {}
        Err(err) if err.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(err) => return Err(err),
    }
    match header[0] {
        1 => {
            let len = u32::from_le_bytes(header[1..5].try_into().unwrap()) as usize;
            if len > MAX_WRITE_FRAME {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "Write frame exceeds maximum size",
                ));
            }
            let mut bytes = vec![0u8; len];
            reader.read_exact(&mut bytes)?;
            Ok(Some(Frame::Write(bytes)))
        }
        2 => {
            let cols = u16::from_le_bytes([header[1], header[2]]);
            let rows = u16::from_le_bytes([header[3], header[4]]);
            validate_pty_size(cols, rows)
                .map_err(|msg| io::Error::new(io::ErrorKind::InvalidData, msg))?;
            Ok(Some(Frame::Resize { cols, rows }))
        }
        _ => Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Unknown control frame",
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::{read_frame, validate_pty_size, Frame, MAX_WRITE_FRAME};
    use std::io::Cursor;

    #[test]
    fn decodes_write_and_resize_frames() {
        let mut raw = Vec::new();
        raw.push(1);
        raw.extend_from_slice(&5u32.to_le_bytes());
        raw.extend_from_slice(b"hello");
        raw.push(2);
        raw.extend_from_slice(&120u16.to_le_bytes());
        raw.extend_from_slice(&32u16.to_le_bytes());

        let mut cursor = Cursor::new(raw);
        assert_eq!(
            read_frame(&mut cursor).unwrap(),
            Some(Frame::Write(b"hello".to_vec()))
        );
        assert_eq!(
            read_frame(&mut cursor).unwrap(),
            Some(Frame::Resize {
                cols: 120,
                rows: 32
            })
        );
        assert_eq!(read_frame(&mut cursor).unwrap(), None);
    }

    #[test]
    fn rejects_invalid_dimensions_and_oversized_frames() {
        assert!(validate_pty_size(1, 24).is_err());
        assert!(validate_pty_size(501, 24).is_err());
        assert!(validate_pty_size(80, 201).is_err());
        assert!(validate_pty_size(80, 24).is_ok());

        let mut oversized = vec![1u8];
        oversized.extend_from_slice(&((MAX_WRITE_FRAME as u32) + 1).to_le_bytes());
        let mut cursor = Cursor::new(oversized);
        assert!(read_frame(&mut cursor).is_err());
    }
}
