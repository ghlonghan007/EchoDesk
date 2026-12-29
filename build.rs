fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/preview.m");
        println!("cargo:rerun-if-changed=src/movie.m");
        println!("cargo:rerun-if-changed=src/window_capture.m");
        println!("cargo:rerun-if-changed=src/native_controls.h");
        println!("cargo:rustc-link-arg=-Wl,-weak_framework,ScreenCaptureKit");
        for framework in [
            "CoreImage",
            "AVFoundation",
            "CoreVideo",
            "CoreMedia",
            "ImageIO",
            "CoreGraphics",
            "ApplicationServices",
        ] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
        cc::Build::new()
            .file("src/preview.m")
            .file("src/movie.m")
            .file("src/window_capture.m")
            .flag("-fobjc-arc")
            .compile("echo_preview");
        println!("cargo:rustc-link-lib=framework=WebKit");
    }
    tauri_build::build()
}
