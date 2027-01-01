//! Thin desktop adapter over `ralvah_ocr::hardware`.

pub use ralvah_ocr::HardwareInfo;
use ralvah_ocr::GpuMode;

pub fn detect_hardware(gpu_mode: &str) -> HardwareInfo {
    let mode = gpu_mode.parse::<GpuMode>().unwrap_or(GpuMode::Auto);
    ralvah_ocr::detect_hardware(mode)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_detect_hardware_adapter() {
        let info = detect_hardware("auto");
        assert!(!info.cpu_name.is_empty());
        assert!(info.cpu_cores >= 1);
        assert_eq!(detect_hardware("cpu").active_backend, "cpu");
    }
}
