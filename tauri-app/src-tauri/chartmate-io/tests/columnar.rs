//! Binary IPC message and typed columns (v0.3 engine).

use chartmate_io::formats::Col;
use chartmate_io::{load_columnar, resampled_dataset, ColumnarDataset};

fn fixture(name: &str) -> String {
    format!("{}/tests/fixtures/{}", env!("CARGO_MANIFEST_DIR"), name)
}

/// Minimal decoder mirroring tauri-app/src/data/table.ts.
fn decode(buf: &[u8]) -> (serde_json::Value, Vec<Col>) {
    assert_eq!(&buf[..4], b"CMB1");
    let hlen = u32::from_le_bytes(buf[4..8].try_into().unwrap()) as usize;
    let header: serde_json::Value = serde_json::from_slice(&buf[8..8 + hlen]).unwrap();
    let n = header["n_rows"].as_u64().unwrap() as usize;
    let cols = header["cols"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| {
            let off = c["offset"].as_u64().unwrap() as usize;
            let len = c["len"].as_u64().unwrap() as usize;
            match c["kind"].as_str().unwrap() {
                "num" => {
                    assert_eq!(off % 8, 0, "numeric column not 8-byte aligned");
                    assert_eq!(len, n * 8);
                    Col::Num(buf[off..off + len].chunks_exact(8).map(|b| f64::from_le_bytes(b.try_into().unwrap())).collect())
                }
                _ => Col::Str(String::from_utf8(buf[off..off + len].to_vec()).unwrap().split('\0').map(String::from).collect()),
            }
        })
        .collect();
    (header, cols)
}

#[test]
fn binary_message_round_trip() {
    let ds = load_columnar(&fixture("sample.csv"), None).unwrap();
    let bytes = ds.encode(7);
    let (h, cols) = decode(&bytes);
    assert_eq!(h["id"], 7);
    assert_eq!(h["n_rows"], 48);
    assert_eq!(h["suggested_ts_col"], "timestamp");
    assert_eq!(cols.len(), ds.cols.len());
    for (a, b) in cols.iter().zip(&ds.cols) {
        match (a, b) {
            (Col::Num(x), Col::Num(y)) => assert_eq!(x, y),
            (Col::Str(x), Col::Str(y)) => assert_eq!(x, y),
            _ => panic!("column kind changed"),
        }
    }
    // Typed columns: numbers stay numbers, text stays text.
    let kinds: Vec<&str> = h["cols"].as_array().unwrap().iter().map(|c| c["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["str", "num", "num", "num", "num", "num", "num", "num", "str"]);
}

#[test]
fn parquet_timestamps_become_text_and_numbers_stay_typed() {
    let ds = load_columnar(&fixture("sample.parquet"), None).unwrap();
    let ts = ds.columns.iter().position(|c| c == "timestamp").unwrap();
    match &ds.cols[ts] {
        Col::Str(v) => assert_eq!(v[1], "2026-01-01 00:01:00"),
        _ => panic!("timestamp should be text"),
    }
    assert!(matches!(ds.cols[1], Col::Num(_)));
    assert_eq!(ds.suggested_ts_col.as_deref(), Some("timestamp"));
}

#[test]
fn resampling_on_columns() {
    let ds: ColumnarDataset = load_columnar(&fixture("sample.csv"), None).unwrap();
    let t = chartmate_io::formats::Table { names: ds.columns.clone(), cols: ds.cols.clone(), ..Default::default() };
    let r = resampled_dataset(&t, 0, "timestamp", "15m", "mean");
    assert_eq!(r.nrows(), 4); // 48 minutes → 00:00, 00:15, 00:30, 00:45
    match (&r.cols[0], &r.cols[1], &ds.cols[1]) {
        (Col::Str(ts), Col::Num(m), Col::Num(raw)) => {
            assert_eq!(ts[1], "2026-01-01 00:15:00");
            let want: f64 = raw[15..30].iter().sum::<f64>() / 15.0;
            assert!((m[1] - want).abs() < 1e-12);
        }
        _ => panic!("unexpected column kinds"),
    }
}

#[test]
fn row_limit_convention_none_default_zero_all() {
    use chartmate_io::columnar::effective_limit;
    assert_eq!(effective_limit(None), chartmate_io::DEFAULT_ROW_LIMIT);
    assert_eq!(effective_limit(Some(0)), usize::MAX, "0 means all rows");
    assert_eq!(effective_limit(Some(1234)), 1234);
}

#[test]
fn head_message_holds_the_first_rows_and_says_so() {
    let ds = load_columnar(&fixture("sample.csv"), None).unwrap();
    let (h, cols) = decode(&ds.encode_head(3, 10));
    assert_eq!(h["n_rows"], 10);
    assert_eq!(h["total_rows"], 48);
    assert_eq!(h["truncated"], true);
    assert_eq!(h["memory_limited"], true);
    for (a, b) in cols.iter().zip(&ds.cols) {
        match (a, b) {
            (Col::Num(x), Col::Num(y)) => assert_eq!(x[..], y[..10]),
            (Col::Str(x), Col::Str(y)) => assert_eq!(x[..], y[..10]),
            _ => panic!("column kind changed"),
        }
    }
    // A complete message is not flagged.
    let (h, _) = decode(&ds.encode(3));
    assert_eq!(h["memory_limited"], false);
    assert_eq!(h["truncated"], false);
}

#[test]
fn rows_within_a_memory_budget() {
    let ds = load_columnar(&fixture("sample.csv"), None).unwrap();
    assert_eq!(ds.rows_within(usize::MAX), 48);
    let k = ds.rows_within(2_000);
    assert!(k >= 1 && k < 48, "{k}");
    assert!(ds.rows_within(4_000) > k);
    assert_eq!(ds.rows_within(0), 1);
}

#[test]
fn csv_that_is_not_utf8_is_read_as_latin1() {
    let csv = b"citt\xe0,costo \x80\nCant\xf9,12\nMilano,7\n";
    let (t, n) = chartmate_io::columnar::read_csv_columns(csv, b',', false, 100).unwrap();
    assert_eq!(n, 2);
    assert_eq!(t.names, ["città", "costo €"]);
    match &t.cols[0] {
        Col::Str(v) => assert_eq!(v[..], ["Cantù".to_string(), "Milano".to_string()]),
        _ => panic!("text column expected"),
    }
}
