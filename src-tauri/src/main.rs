#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use reqwest::{Client, Url};
use serde_json::Value;
use std::time::Duration;
use tauri::{Manager, State};
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
async fn request_json(client: State<'_, Client>, input: String) -> Result<Value, String> {
    let url = Url::parse(&input).map_err(|_| "Invalid instance address")?;
    if input.len() > 4096 || url.scheme() != "https" || !url.username().is_empty()
        || url.password().is_some() || !(url.path().starts_with("/api/v1/")
        || (url.host_str() == Some("api.invidious.io") && url.path() == "/")) {
        return Err("Only HTTPS Invidious API requests are supported".into());
    }
    let mut response = client.get(url).header("Accept", "application/json").send().await
        .map_err(|_| "Cannot reach the instance")?;
    if !response.status().is_success() { return Err(format!("Instance returned HTTP {}", response.status())); }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Incomplete API response")? {
        if body.len() + chunk.len() > 10_000_000 { return Err("API response too large".into()); }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).map_err(|_| "Instance did not return JSON".into())
}


#[tauri::command]
async fn catalog_request(client: State<'_, Client>, path: String, body: String) -> Result<String, String> {
    let url = Url::parse(&format!("https://music.youtube.com{}", path)).map_err(|_| "Invalid catalog path")?;
    if url.host_str() != Some("music.youtube.com") || body.len() > 100_000 ||
        !["/youtubei/v1/search", "/youtubei/v1/browse", "/youtubei/v1/next", "/youtubei/v1/player"].contains(&url.path()) {
        return Err("Unsupported catalog request".into());
    }
    let mut response = client.post(url).header("Content-Type", "application/json")
        .header("Origin", "https://music.youtube.com").body(body).send().await.map_err(|_| "Cannot reach YouTube Music")?;
    if !response.status().is_success() { return Err(format!("Music catalog HTTP {}", response.status())); }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Incomplete catalog response")? {
        if data.len() + chunk.len() > 10_000_000 { return Err("Catalog response too large".into()); }
        data.extend_from_slice(&chunk);
    }
    String::from_utf8(data).map_err(|_| "Invalid catalog response".into())
}

const AUDIO_LIMIT: usize = 150 * 1024 * 1024;

// A 206 response is usable only when it already contains the entire file.
// Never store a playback fragment as an offline track.
fn full_range_size(header: &str) -> Option<usize> {
    let (last, total) = header.trim().strip_prefix("bytes 0-")?.split_once('/')?;
    let total = total.parse::<usize>().ok()?;
    if total > 0 && last.parse::<usize>().ok()?.checked_add(1)? == total {
        Some(total)
    } else {
        None
    }
}

#[tauri::command]
async fn download_audio(client: State<'_, Client>, input: String) -> Result<tauri::ipc::Response, String> {
    let url = Url::parse(&input).map_err(|_| "Invalid audio URL")?;
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some()
        || !matches!(url.path(), "/videoplayback" | "/latest_version") {
        return Err("Invalid stream location".into());
    }
    let mut response = client.get(url.clone()).timeout(Duration::from_secs(120)).send().await.map_err(|_| "Audio unavailable")?;
    if response.status().is_redirection() {
        let target = response.headers().get("location").and_then(|v| v.to_str().ok())
            .and_then(|s| url.join(s).ok()).ok_or("Invalid stream redirect")?;
        if target.origin() != url.origin() || target.path() != "/videoplayback"
            || !target.username().is_empty() || target.password().is_some() {
            return Err("Unexpected stream redirect".into());
        }
        response = client.get(target).timeout(Duration::from_secs(120)).send().await.map_err(|_| "Audio unavailable")?;
    }
    let expected = match response.status().as_u16() {
        200 => response.content_length(),
        206 => {
            let size = response.headers().get("content-range").and_then(|v| v.to_str().ok())
                .and_then(full_range_size).ok_or("Incomplete audio")?;
            Some(size as u64)
        }
        code => return Err(format!("Download HTTP {}", code)),
    };
    if expected.is_some_and(|size| size > AUDIO_LIMIT as u64) {
        return Err("Track exceeds 150 MB".into());
    }
    let mime = response.headers().get("content-type").and_then(|v| v.to_str().ok())
        .unwrap_or("").split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    if !(mime.starts_with("audio/") || mime == "application/octet-stream") {
        return Err("Not audio".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Incomplete audio")? {
        if bytes.len() + chunk.len() > AUDIO_LIMIT { return Err("Track exceeds 150 MB".into()); }
        bytes.extend_from_slice(&chunk);
    }
    if bytes.is_empty() {return Err("Empty track".into());}
    if expected.is_some_and(|size| size != bytes.len() as u64) {
        return Err("Incomplete audio".into());
    }
    Ok(tauri::ipc::Response::new(bytes))
}

#[test]
fn accepts_only_complete_content_ranges() {
    assert_eq!(full_range_size("bytes 0-99/100"), Some(100));
    for header in ["bytes 0-98/100", "bytes 1-99/100", "bytes 0-99/*", "bytes 0-0/0", ""] {
        assert_eq!(full_range_size(header), None);
    }
}

#[tauri::command]
async fn export_audio(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let raw = request.headers().get("x-kube-name").and_then(|v| v.to_str().ok()).ok_or("Missing name")?;
    let name = percent_encoding::percent_decode_str(raw).decode_utf8().map_err(|_| "Invalid name")?;
    let ext = name.rsplit('.').next().unwrap_or("");
    if name.contains('/') || name.contains('\\') || !matches!(ext,"m4a"|"webm"|"ogg"|"mp3"|"wav"|"aac"|"flac"){
        return Err("Invalid audio file name".into());
    }
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(data) if !data.is_empty() && data.len() <= AUDIO_LIMIT => data.clone(),
        _ => return Err("Invalid audio data".into())
    };
    if let Some(path) = rfd::AsyncFileDialog::new().set_file_name(name.to_string()).add_filter("Audio", &[ext]).save_file().await {
        path.write(&bytes).await.map_err(|_| "Could not write audio file")?;
    }
    Ok(())
}

#[tauri::command]
fn release_notes(app: tauri::AppHandle) -> Result<(), String> {
    app.opener().open_url("https://github.com/getkube/kube/releases", None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_mini(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" { return Err("Open from the main window".into()); }
    if let Some(mini) = window.get_webview_window("mini") {
        mini.unminimize().map_err(|e| e.to_string())?;
        return mini.set_focus().map_err(|e| e.to_string());
    }
    tauri::WebviewWindowBuilder::new(window.app_handle(), "mini", tauri::WebviewUrl::App("index.html".into()))
        .title("Kube mini player").inner_size(420.0, 144.0).min_inner_size(164.0, 64.0)
        .resizable(true).always_on_top(true).build().map_err(|e| e.to_string())?;
    Ok(())
}

fn main() {
    let client = Client::builder().redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(18)).build().expect("HTTP client");
    tauri::Builder::default().manage(client)
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init()).plugin(tauri_plugin_opener::init())
        .on_window_event(|window,event| {
            if window.label()=="main" && matches!(event, tauri::WindowEvent::Destroyed) {
                if let Some(mini)=window.get_webview_window("mini") { let _=mini.destroy(); }
            }
        })
        .invoke_handler(tauri::generate_handler![open_mini, request_json, catalog_request, download_audio, export_audio, release_notes])
        .run(tauri::generate_context!()).expect("Kube desktop");
}
