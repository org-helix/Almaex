//! Windows: embed the app icon and version information in helix-study.exe, so Explorer,
//! the taskbar and the installer show them.

fn main() {
    println!("cargo:rerun-if-changed=assets/icon/helix-study.ico");
    #[cfg(windows)]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("assets/icon/helix-study.ico")
            .set("ProductName", "Helix Study")
            .set("FileDescription", "helix-study — study suite")
            .set("CompanyName", "Helix")
            .set("LegalCopyright", "Helix contributors");
        res.compile().expect("embed Windows resources");
    }
}
