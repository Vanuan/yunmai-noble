use gpui::{BoxShadow, Div, div, prelude::*, px, rgb};

const SEGMENT: u32 = 0xf8fbff;
const GLOW: u32 = 0x9bd7ff;

fn lit(character: char) -> &'static str {
    match character {
        '0' => "abcdef",
        '1' => "bc",
        '2' => "abged",
        '3' => "abgcd",
        '4' => "fgbc",
        '5' => "afgcd",
        '6' => "afgecd",
        '7' => "abc",
        '8' => "abcdefg",
        '9' => "abcdfg",
        '-' => "g",
        _ => "",
    }
}

fn segment(x: f32, y: f32, width: f32, height: f32, radius: f32, glow: f32) -> Div {
    div()
        .absolute()
        .left(px(x))
        .top(px(y))
        .w(px(width))
        .h(px(height))
        .rounded(px(radius))
        .bg(rgb(SEGMENT))
        .shadow(vec![
            BoxShadow::new(px(0.), px(0.), rgb(GLOW).opacity(0.7).into())
                .blur_radius(px(glow))
                .spread_radius(px(glow * 0.2)),
        ])
}

fn digit(character: char, height: f32) -> Div {
    let width = height * 0.56;
    let thickness = height * 0.10;
    let radius = thickness * 0.45;
    let glow = height * 0.08;
    let horizontal_width = width * 0.70;
    let horizontal_x = width * 0.15;
    let vertical_height = height * 0.38;
    let vertical_y = height * 0.08;
    let middle_y = height * 0.45;

    let mut cell = div().relative().w(px(width)).h(px(height));

    for segment_name in lit(character).chars() {
        let (x, y, segment_width, segment_height) = match segment_name {
            'a' => (horizontal_x, 0., horizontal_width, thickness),
            'b' => (width - thickness, vertical_y, thickness, vertical_height),
            'c' => (
                width - thickness,
                height - vertical_y - vertical_height,
                thickness,
                vertical_height,
            ),
            'd' => (
                horizontal_x,
                height - thickness,
                horizontal_width,
                thickness,
            ),
            'e' => (
                0.,
                height - vertical_y - vertical_height,
                thickness,
                vertical_height,
            ),
            'f' => (0., vertical_y, thickness, vertical_height),
            'g' => (horizontal_x, middle_y, horizontal_width, thickness),
            _ => continue,
        };
        cell = cell.child(segment(x, y, segment_width, segment_height, radius, glow));
    }

    cell
}

fn dot(height: f32) -> Div {
    let radius = height * 0.10;
    let width = height * 0.24;

    div().relative().w(px(width)).h(px(height)).child(
        div()
            .absolute()
            .left(px((width - radius) / 2.))
            .bottom(px(0.))
            .size(px(radius))
            .rounded_full()
            .bg(rgb(SEGMENT))
            .shadow(vec![
                BoxShadow::new(px(0.), px(0.), rgb(GLOW).opacity(0.7).into())
                    .blur_radius(px(height * 0.08))
                    .spread_radius(px(height * 0.016)),
            ]),
    )
}

/// A white seven-segment display like the one on the physical scale. The value
/// may contain digits, `-`, spaces, and a decimal point.
pub fn seven_segment(value: &str, height: f32) -> Div {
    let gap = height * 0.08;
    let mut row = div().flex().items_end().gap(px(gap));

    for character in value.chars() {
        row = row.child(if character == '.' {
            dot(height)
        } else {
            digit(character, height)
        });
    }

    row
}

#[cfg(test)]
mod tests {
    use super::lit;

    #[test]
    fn maps_digits_to_the_expected_segments() {
        assert_eq!(lit('0'), "abcdef");
        assert_eq!(lit('1'), "bc");
        assert_eq!(lit('8'), "abcdefg");
        assert_eq!(lit('-'), "g");
        assert_eq!(lit('.'), "");
    }
}
