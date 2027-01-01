fn main() {
    for key in [
        "VOX_SUPABASE_URL",
        "VOX_SUPABASE_ANON_KEY",
        "VOX_API_URL",
        "VOX_CONNECTOR_API_URL",
        "VOX_AUTH_MODE",
        "VOX_BRIDGE_URL",
        "VOX_OAUTH_REDIRECT_URI",
        "VOX_MODELS_BASE_URL",
    ] {
        if let Ok(value) = std::env::var(key) {
            if !value.trim().is_empty() {
                println!("cargo:rustc-env={key}={value}");
            }
        }
        println!("cargo:rerun-if-env-changed={key}");
    }
    println!("cargo:rerun-if-changed=Info.plist");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=kram-widget/Refresh.swift");
        let out = std::env::var("OUT_DIR").unwrap();
        let arch = if std::env::var("CARGO_CFG_TARGET_ARCH").unwrap() == "aarch64" {
            "arm64"
        } else {
            "x86_64"
        };
        assert!(std::process::Command::new("xcrun")
            .args([
                "--sdk",
                "macosx",
                "swiftc",
                "-target",
                &format!("{arch}-apple-macos11.0"),
                "-parse-as-library",
                "-emit-library",
                "-static",
                "kram-widget/Refresh.swift",
                "-o",
                &format!("{out}/libactions.a")
            ])
            .status()
            .unwrap()
            .success());
        let sdk = std::process::Command::new("xcrun")
            .args(["--sdk", "macosx", "--show-sdk-path"])
            .output()
            .unwrap();
        let swift = std::process::Command::new("xcrun")
            .args(["--find", "swiftc"])
            .output()
            .unwrap();
        let swift = std::path::Path::new(std::str::from_utf8(&swift.stdout).unwrap().trim());
        println!(
            "cargo:rustc-link-search=native={}/lib/swift/macosx",
            swift.parent().unwrap().parent().unwrap().display()
        );
        println!("cargo:rustc-link-search=native={out}");
        println!(
            "cargo:rustc-link-search=native={}/usr/lib/swift",
            String::from_utf8(sdk.stdout).unwrap().trim()
        );
        println!("cargo:rustc-link-lib=static=actions");
        println!("cargo:rustc-link-lib=framework=WidgetKit");
        println!("cargo:rerun-if-changed=src/permissions.m");
        println!("cargo:rustc-link-lib=framework=AVFoundation");
        println!("cargo:rerun-if-changed=src/meeting_detection/slack.m");
        println!("cargo:rerun-if-changed=src/meeting_detection/meet.m");
        println!("cargo:rustc-link-lib=framework=ApplicationServices");
        println!("cargo:rustc-link-lib=framework=AppKit");
        cc::Build::new()
            .file("src/permissions.m")
            .file("src/meeting_detection/slack.m")
            .file("src/meeting_detection/meet.m")
            .flag("-fobjc-arc")
            .compile("vox_slack");
        let plist =
            std::path::Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("Info.plist");
        println!(
            "cargo:rustc-link-arg-bin=vox-desktop=-Wl,-sectcreate,__TEXT,__info_plist,{}",
            plist.display()
        );
    }
    tauri_build::build()
}
