fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/preview.m");
        println!("cargo:rerun-if-changed=src/movie.m");
        for framework in [
            "AVFoundation",
            "CoreVideo",
            "CoreMedia",
            "ImageIO",
            "CoreGraphics",
        ] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
        cc::Build::new()
            .file("src/preview.m")
            .file("src/movie.m")
            .flag("-fobjc-arc")
            .compile("echo_preview");
        println!("cargo:rustc-link-lib=framework=WebKit");
    }
    tauri_build::build()
}
