//! A workbook is supplied by the PiP file picker. Never extract a ZIP onto disk.
//! Return XML for the local grid only. Export a new copy with one revised worksheet.
use crate::recording::{execution, task_host};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    collections::BTreeMap,
    fs::OpenOptions,
    io::{Cursor, Read, Write},
    os::unix::fs::OpenOptionsExt,
};
use tauri::{Manager, WebviewWindow};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

const MB: usize = 1024 * 1024;
type Parts = BTreeMap<String, Vec<u8>>;
fn worksheet(key: &str) -> bool {
    key.strip_prefix("xl/worksheets/")
        .is_some_and(|file| file.ends_with(".xml") && !file.contains('/'))
}
fn unpack(data: &str) -> Result<Parts, String> {
    if data.len() > 7 * MB {
        return Err("工作簿请控制在 5 MB 以内".into());
    }
    let bytes = STANDARD.decode(data).map_err(|_| "文件编码无效")?;
    if bytes.len() > 5 * MB {
        return Err("工作簿请控制在 5 MB 以内".into());
    }
    let mut zip = ZipArchive::new(Cursor::new(bytes)).map_err(|_| "请选择未加密的 .xlsx 文件")?;
    if zip.len() > 512 {
        return Err("工作簿内的文件过多".into());
    }
    let mut parts = Parts::new();
    let mut remaining = 24 * MB;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|_| "工作簿格式无效或已加密")?;
        let key = entry.name().to_owned();
        if entry.is_dir() {
            continue;
        }
        let lower = key.to_ascii_lowercase();
        if entry.enclosed_name().is_none()
            || key.contains(['\\', ':'])
            || key.split('/').any(|s| matches!(s, "" | "." | ".."))
            || !entry.is_file()
            || (lower.ends_with(".bin") && !lower.starts_with("xl/printersettings/"))
            || lower.starts_with("xl/externallinks/")
            || lower.starts_with("_xmlsignatures/")
        {
            return Err("不支持宏、外部工作簿、签名或嵌入对象".into());
        }
        let limit = remaining.min(6 * MB);
        if entry.size() > limit as u64 {
            return Err("表格解压后过大".into());
        }
        let mut bytes = Vec::new();
        (&mut entry)
            .take(limit as u64 + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "无法读取表格")?;
        if bytes.len() > limit {
            return Err("表格解压后过大".into());
        }
        remaining -= bytes.len();
        parts.insert(key, bytes);
    }
    for name in [
        "[Content_Types].xml",
        "xl/workbook.xml",
        "xl/_rels/workbook.xml.rels",
    ] {
        if !parts.contains_key(name) {
            return Err("不是完整的 Excel 工作簿".into());
        }
    }
    Ok(parts)
}
fn grid_parts(parts: Parts) -> Result<BTreeMap<String, String>, String> {
    parts
        .into_iter()
        .filter(|(key, _)| {
            worksheet(key)
                || matches!(
                    key.as_str(),
                    "xl/workbook.xml" | "xl/_rels/workbook.xml.rels" | "xl/sharedStrings.xml"
                )
        })
        .map(|(key, data)| {
            let xml = String::from_utf8(data).map_err(|_| "仅支持 UTF-8 表格".to_string())?;
            if xml.contains("<!DOCTYPE") || xml.contains("<!ENTITY") {
                return Err("工作簿含不支持的 XML".into());
            }
            Ok((key, xml))
        })
        .collect()
}
fn replace_sheet(mut parts: Parts, key: String, xml: String) -> Result<Vec<u8>, String> {
    if !worksheet(&key)
        || !parts.contains_key(&key)
        || xml.len() > 8 * MB
        || xml.contains("<!DOCTYPE")
        || !xml.contains("sheetData")
    {
        return Err("无效的工作表".into());
    }
    parts.insert(key, xml.into_bytes());
    let mut archive = ZipWriter::new(Cursor::new(Vec::new()));
    for (key, data) in parts {
        archive
            .start_file(key, SimpleFileOptions::default())
            .map_err(|e| e.to_string())?;
        archive.write_all(&data).map_err(|e| e.to_string())?;
    }
    Ok(archive.finish().map_err(|e| e.to_string())?.into_inner())
}
#[tauri::command]
pub async fn sheet_open(
    window: WebviewWindow,
    data: String,
) -> Result<BTreeMap<String, String>, String> {
    task_host(&window)?;
    grid_parts(unpack(&data)?)
}
#[tauri::command]
pub async fn sheet_export(
    window: WebviewWindow,
    data: String,
    key: String,
    xml: String,
) -> Result<String, String> {
    task_host(&window)?;
    let bytes = replace_sheet(unpack(&data)?, key, xml)?;
    let name = format!("Echo-{}.xlsx", crate::engine::now());
    let path = window
        .path()
        .download_dir()
        .map_err(|e| e.to_string())?
        .join(&name);
    let mut file = OpenOptions::new()
        .write(true)
        .mode(0o600)
        .create_new(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    if let Err(e) = file.write_all(&bytes) {
        let _ = std::fs::remove_file(path);
        return Err(e.to_string());
    }
    Ok(name)
}
#[tauri::command]
pub async fn sheet_frame(window: WebviewWindow, origin: String) -> Result<(), String> {
    execution(&window)?;
    if !origin.starts_with("sheet:") {
        return Err("未打开工作簿".into());
    }
    let bytes = crate::preview::capture(window.clone()).await?;
    window
        .state::<crate::recording::Recorder>()
        .frame(&origin, &bytes);
    Ok(())
}

#[tauri::command]
pub fn sheet_demo(window: WebviewWindow) -> Result<String, String> {
    task_host(&window)?;
    Ok(STANDARD.encode(include_bytes!("../tests/fixtures/echo-sales.xlsx")))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn example() -> Parts {
        unpack(&STANDARD.encode(include_bytes!("../tests/fixtures/echo-sales.xlsx"))).unwrap()
    }
    #[test]
    fn preserves_other_worksheets_and_styles() {
        let mut expected = example();
        let key = "xl/worksheets/sheet1.xml";
        let parts = grid_parts(example()).unwrap();
        let xml = parts[key].replace("<v>12</v>", "<v>48</v>");
        assert_ne!(xml, parts[key]);
        let bytes = replace_sheet(example(), key.into(), xml.clone()).unwrap();
        expected.insert(key.into(), xml.into_bytes());
        assert_eq!(unpack(&STANDARD.encode(bytes)).unwrap(), expected);
    }
    #[test]
    fn rejects_invalid_workbooks_and_unrelated_replacements() {
        assert!(unpack("no file").is_err());
        let mut parts = example();
        parts.insert(
            "xl/sharedStrings.xml".into(),
            b"<!DOCTYPE dangerous>".to_vec(),
        );
        assert!(grid_parts(parts).is_err());
        for key in [
            "xl/styles.xml",
            "xl/worksheets/missing.xml",
            "xl/worksheets/../styles.xml",
        ] {
            assert!(replace_sheet(example(), key.into(), "<sheetData/>".into()).is_err());
        }
    }
}
