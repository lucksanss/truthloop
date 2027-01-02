// TRUTHLOOP shell: a small native window around the hosted game. The game itself lives on the server,
// so phones, PCs and the iPhone web app all play in the same rooms.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("TRUTHLOOP could not start");
}
