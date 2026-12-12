use std::sync::{Arc, OnceLock};

use gpui::{Div, Image, ImageFormat, div, img, prelude::*, px, rgb};

use crate::seven_segment::seven_segment;

const PLATFORM_EDGE: u32 = 0xd6d3d1;
const DISPLAY: u32 = 0x44403c;
const RUNNING: u32 = 0x10b981;
const KG_TO_LB: f64 = 2.204_622_621_848_776;

/// The display-free alt cutout, embedded so the desktop and simulator apps
/// work without an external asset directory. It is trimmed to remove the
/// transparent padding of the documentation cutout.
fn scale_image() -> Arc<Image> {
    static IMAGE: OnceLock<Arc<Image>> = OnceLock::new();

    IMAGE
        .get_or_init(|| {
            Arc::new(Image::from_bytes(
                ImageFormat::Png,
                include_bytes!("../assets/yunmai-scale.png").to_vec(),
            ))
        })
        .clone()
}

/// Convert a canonical kilogram value to the display unit. Storage and the v1
/// wire contract stay in kilograms; this is presentation only.
pub fn weight_in_unit(weight_kg: f64, unit: &str) -> f64 {
    if unit.eq_ignore_ascii_case("lb") {
        weight_kg * KG_TO_LB
    } else {
        weight_kg
    }
}

/// Convert a value in the display unit back to kilograms.
pub fn kg_from_unit(value: f64, unit: &str) -> f64 {
    if unit.eq_ignore_ascii_case("lb") {
        value / KG_TO_LB
    } else {
        value
    }
}

pub fn format_weight(weight_kg: f64, unit: &str) -> String {
    format!(
        "{:.2} {}",
        weight_in_unit(weight_kg, unit),
        unit.to_uppercase()
    )
}

/// The physical-scale platform used by both the dashboard and the simulator.
/// The caller supplies the display state; callers that want a button wrap it
/// in a clickable container. The cutout carries the rim, centre button, and
/// brand mark, so only the live display is drawn on top; the photo's button is
/// decorative and the whole platform is the click target.
pub fn scale_platform(
    weight_kg: f64,
    unit: &str,
    powered: bool,
    running: bool,
    status: &str,
    tone: u32,
    size: f32,
) -> Div {
    let scale = size / 400.0;
    let display = if powered {
        format!("{:.2}", weight_in_unit(weight_kg, unit))
    } else {
        "--.--".to_string()
    };
    let edge = if running {
        rgb(RUNNING).opacity(0.5)
    } else {
        rgb(PLATFORM_EDGE).opacity(0.0)
    };

    div()
        .w(px(size))
        .h(px(size))
        .relative()
        .rounded_3xl()
        .border_1()
        .border_color(edge)
        .child(
            img(scale_image())
                .size_full()
                .opacity(if powered { 1.0 } else { 0.8 }),
        )
        .child(
            div()
                .absolute()
                .top(px(28. * scale))
                .left_0()
                .right_0()
                .flex()
                .flex_col()
                .items_center()
                .gap_2()
                .child(seven_segment(&display, 52. * scale))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap_2()
                        .text_size(px(11. * scale))
                        .text_color(rgb(DISPLAY))
                        .child(unit.to_uppercase())
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap_1()
                                .child(div().size(px(6. * scale)).rounded_full().bg(rgb(tone)))
                                .child(status.to_string()),
                        ),
                ),
        )
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::{format_weight, kg_from_unit, scale_image, weight_in_unit};

    fn close(actual: f64, expected: f64) {
        assert!(
            (actual - expected).abs() < 1e-9,
            "expected {expected}, got {actual}"
        );
    }

    #[test]
    fn kilograms_pass_through() {
        close(weight_in_unit(75.0, "kg"), 75.0);
        close(weight_in_unit(75.0, "KG"), 75.0);
        close(kg_from_unit(75.0, "kg"), 75.0);
    }

    #[test]
    fn pounds_convert_both_ways() {
        close(weight_in_unit(75.0, "lb"), 165.346_696_638_658_2);
        close(kg_from_unit(165.346_696_638_658_2, "lb"), 75.0);
    }

    #[test]
    fn formats_with_unit_suffix() {
        assert_eq!(format_weight(75.0, "kg"), "75.00 KG");
        assert_eq!(format_weight(75.0, "lb"), "165.35 LB");
    }

    #[test]
    fn scale_asset_is_square_and_transparent() {
        let bytes = include_bytes!("../assets/yunmai-scale.png");
        let image = image::load_from_memory(bytes)
            .expect("bundled scale cutout is a valid PNG")
            .into_rgba8();
        let (width, height) = image.dimensions();
        assert!(
            width.abs_diff(height) <= 2,
            "expected a square cutout, got {width}x{height}"
        );
        assert!(image.pixels().any(|pixel| pixel.0[3] == 0));
    }

    #[test]
    fn scale_image_is_cached() {
        assert!(Arc::ptr_eq(&scale_image(), &scale_image()));
    }
}
