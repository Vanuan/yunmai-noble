use chrono::{DateTime, Local, TimeZone};
use gpui::{
    BorderStyle, Bounds, Div, PathBuilder, Window, canvas, div, point, prelude::*, px, quad, rgb,
    size, transparent_black,
};

use crate::api::Measurement;
use crate::history::group_consecutive;

/// Plot heights below this many points would draw a single dot, so the
/// dashboard hides the chart instead.
pub const MIN_POINTS: usize = 2;
const MAX_POINTS: usize = 24;
const Y_AXIS_WIDTH: f32 = 44.;

#[derive(Clone, Debug, PartialEq)]
pub struct TrendPoint {
    pub x: f32,
    pub y: f32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TrendLabel {
    pub position: f32,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TrendPlot {
    pub points: Vec<TrendPoint>,
    /// Horizontal grid lines, top to bottom.
    pub y_grid: Vec<f32>,
    /// Y-axis labels, top to bottom.
    pub y_labels: Vec<TrendLabel>,
    /// Vertical grid lines, left to right.
    pub x_grid: Vec<f32>,
    /// X-axis labels, left to right.
    pub x_labels: Vec<TrendLabel>,
    pub min: f64,
    pub max: f64,
}

/// Fold repeated readings, map the survivors to a calendar x-axis and a
/// linear weight y-axis, and return the labels for both axes.
pub fn trend_plot(measurements: &[Measurement]) -> Option<TrendPlot> {
    let groups = group_consecutive(measurements);
    if groups.len() < MIN_POINTS {
        return None;
    }

    let samples: Vec<(&Measurement, Option<i64>)> = groups
        .iter()
        .take(MAX_POINTS)
        .rev()
        .map(|group| {
            let time = DateTime::parse_from_rfc3339(&group.newest.scale_date)
                .ok()
                .map(|date| date.timestamp_millis());
            (group.newest, time)
        })
        .collect();
    let count = samples.len();
    let min = samples
        .iter()
        .map(|(measurement, _)| measurement.weight_kg)
        .fold(f64::INFINITY, f64::min);
    let max = samples
        .iter()
        .map(|(measurement, _)| measurement.weight_kg)
        .fold(f64::NEG_INFINITY, f64::max);

    let ticks = nice_ticks(min, max, 4);
    let domain_min = ticks.first().copied().unwrap_or(min).min(min);
    let domain_max = ticks.last().copied().unwrap_or(max).max(max);
    let domain = (domain_max - domain_min).max(1e-9);
    let decimals = if ticks.len() >= 2 && (ticks[1] - ticks[0]).abs() < 0.1 {
        2
    } else {
        1
    };

    let first_time = samples.first().and_then(|(_, time)| *time);
    let last_time = samples.last().and_then(|(_, time)| *time);
    let timed = first_time.zip(last_time).is_some_and(|(first, last)| {
        last > first && samples.iter().all(|(_, time)| time.is_some())
    });
    let span = first_time
        .zip(last_time)
        .map(|(first, last)| last - first)
        .unwrap_or(0);

    let points = samples
        .iter()
        .enumerate()
        .map(|(index, (measurement, time))| {
            let x = if timed {
                (time.expect("timed samples have timestamps") - first_time.expect("timed")) as f64
                    / span as f64
            } else if count <= 1 {
                0.5
            } else {
                index as f64 / (count - 1) as f64
            };
            let y = (domain_max - measurement.weight_kg) / domain;
            TrendPoint {
                x: (x as f32).clamp(0., 1.),
                y: (y as f32).clamp(0., 1.),
            }
        })
        .collect();

    let y_grid = ticks
        .iter()
        .map(|tick| ((domain_max - tick) / domain) as f32)
        .collect();
    let y_labels = ticks
        .iter()
        .map(|tick| TrendLabel {
            position: ((domain_max - tick) / domain) as f32,
            text: format!("{tick:.decimals$}"),
        })
        .collect();

    let x_grid = vec![0., 0.5, 1.];
    let x_labels = first_time
        .zip(last_time)
        .filter(|_| timed)
        .map(|(first, last)| {
            [0., 0.5, 1.]
                .iter()
                .map(|fraction| {
                    let at = first + ((last - first) as f64 * fraction) as i64;
                    TrendLabel {
                        position: *fraction as f32,
                        text: format_axis_time(at, span),
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    Some(TrendPlot {
        points,
        y_grid,
        y_labels,
        x_grid,
        x_labels,
        min,
        max,
    })
}

fn nice_ticks(min: f64, max: f64, target: usize) -> Vec<f64> {
    if !min.is_finite() || !max.is_finite() {
        return Vec::new();
    }

    let (min, max) = if max - min < 1e-9 {
        let pad = if min.abs() > 1. { 0.5 } else { 1. };
        (min - pad, max + pad)
    } else {
        (min, max)
    };

    let span = max - min;
    let raw = span / target.saturating_sub(1).max(1) as f64;
    let magnitude = 10f64.powf(raw.log10().floor());
    let normalized = raw / magnitude;
    let step = if normalized <= 1. {
        1.
    } else if normalized <= 2. {
        2.
    } else if normalized <= 5. {
        5.
    } else {
        10.
    } * magnitude;

    let start = (min / step).floor() * step;
    let end = (max / step).ceil() * step;
    let mut ticks = Vec::new();
    let mut value = start;
    while value <= end + step * 0.5 && ticks.len() < 12 {
        ticks.push((value * 1e6).round() / 1e6);
        value += step;
    }
    ticks
}

fn format_axis_time(at: i64, span: i64) -> String {
    let Some(date) = Local.timestamp_millis_opt(at).single() else {
        return String::new();
    };

    if span >= 365 * 24 * 60 * 60 * 1000 {
        date.format("%Y %b").to_string()
    } else if span >= 36 * 60 * 60 * 1000 {
        date.format("%b %d").to_string()
    } else if span < 2 * 60 * 1000 {
        date.format("%H:%M:%S").to_string()
    } else {
        date.format("%H:%M").to_string()
    }
}

/// Weight over time: calendar x-axis, labelled y-axis, grid lines, a filled
/// area, the series line, and a dot per folded reading. Returns `None` when
/// there is nothing worth plotting.
pub fn weight_trend(
    measurements: &[Measurement],
    line: u32,
    grid: u32,
    label: u32,
    height: f32,
) -> Option<Div> {
    let plot = trend_plot(measurements)?;
    let paint_plot = plot.clone();
    let label_color = rgb(label);

    let y_axis = div()
        .w(px(Y_AXIS_WIDTH))
        .h(px(height))
        .flex()
        .flex_col()
        .justify_between()
        .items_end()
        .children(plot.y_labels.iter().rev().map(|label| {
            div()
                .text_xs()
                .text_color(label_color)
                .child(label.text.clone())
        }));

    let plot_canvas = div().relative().flex_1().h(px(height)).child(
        canvas(
            |_, _, _| {},
            move |bounds, _, window, _| {
                paint_trend(bounds, &paint_plot, line, grid, window);
            },
        )
        .size_full(),
    );

    let x_axis = {
        let mut row = div()
            .ml(px(Y_AXIS_WIDTH))
            .flex()
            .text_xs()
            .text_color(label_color);

        if plot.x_labels.len() >= 3 {
            row = row
                .child(
                    div()
                        .flex_1()
                        .text_left()
                        .child(plot.x_labels[0].text.clone()),
                )
                .child(
                    div()
                        .flex_1()
                        .text_center()
                        .child(plot.x_labels[1].text.clone()),
                )
                .child(
                    div()
                        .flex_1()
                        .text_right()
                        .child(plot.x_labels[2].text.clone()),
                );
        }

        row
    };

    Some(
        div()
            .flex()
            .flex_col()
            .gap_1()
            .child(div().flex().items_start().child(y_axis).child(plot_canvas))
            .child(x_axis),
    )
}

fn paint_trend(
    bounds: Bounds<gpui::Pixels>,
    plot: &TrendPlot,
    line: u32,
    grid: u32,
    window: &mut Window,
) {
    let width = bounds.size.width / px(1.);
    let height = bounds.size.height / px(1.);
    if width <= 0.0 || height <= 0.0 {
        return;
    }

    let line_color = rgb(line);
    let fill_color = rgb(line).opacity(0.12);
    let grid_color = rgb(grid);
    let at = |x: f32, y: f32| {
        point(
            bounds.origin.x + px(x * width),
            bounds.origin.y + px(y * height),
        )
    };

    for &y in &plot.y_grid {
        window.paint_quad(quad(
            Bounds {
                origin: point(bounds.origin.x, bounds.origin.y + px(y * height)),
                size: size(px(width), px(1.)),
            },
            px(0.),
            grid_color,
            px(0.),
            transparent_black(),
            BorderStyle::default(),
        ));
    }

    for &x in &plot.x_grid {
        window.paint_quad(quad(
            Bounds {
                origin: point(bounds.origin.x + px(x * width), bounds.origin.y),
                size: size(px(1.), px(height)),
            },
            px(0.),
            grid_color.opacity(0.5),
            px(0.),
            transparent_black(),
            BorderStyle::default(),
        ));
    }

    let mut area = PathBuilder::fill();
    area.move_to(at(0.0, 1.0));
    for point in &plot.points {
        area.line_to(at(point.x, point.y));
    }
    area.line_to(at(1.0, 1.0));
    area.close();
    if let Ok(path) = area.build() {
        window.paint_path(path, fill_color);
    }

    let mut stroke = PathBuilder::stroke(px(2.));
    for (index, point) in plot.points.iter().enumerate() {
        let position = at(point.x, point.y);
        if index == 0 {
            stroke.move_to(position);
        } else {
            stroke.line_to(position);
        }
    }
    if let Ok(path) = stroke.build() {
        window.paint_path(path, line_color);
    }

    for sample in &plot.points {
        let center = at(sample.x, sample.y);
        window.paint_quad(quad(
            Bounds {
                origin: point(center.x - px(3.), center.y - px(3.)),
                size: size(px(6.), px(6.)),
            },
            px(3.),
            line_color,
            px(0.),
            transparent_black(),
            BorderStyle::default(),
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::{TrendPlot, trend_plot};

    fn measurement(weight_kg: f64, scale_date: &str) -> crate::api::Measurement {
        crate::api::Measurement {
            id: weight_kg as i64,
            device_id: "scale".to_string(),
            scale_date: scale_date.to_string(),
            received_at: scale_date.to_string(),
            user_id: 1,
            weight_kg,
            resistance: 0,
            fat_percentage: 0,
            historical: false,
            firmware_version: Some(1),
        }
    }

    fn measurement_at(weight_kg: f64, minute: u32) -> crate::api::Measurement {
        measurement(weight_kg, &format!("2026-11-01T10:{minute:02}:00.000Z"))
    }

    fn plot(measurements: &[crate::api::Measurement]) -> TrendPlot {
        trend_plot(measurements).expect("plot")
    }

    #[test]
    fn needs_two_readings() {
        assert!(trend_plot(&[]).is_none());
        assert!(trend_plot(&[measurement(70.0, "2026-11-01T10:00:00.000Z")]).is_none());
    }

    #[test]
    fn plots_oldest_first_and_rising_weight_upward() {
        // Newest first in the API response: 72.0 was measured last.
        let plot = plot(&[
            measurement_at(72.0, 2),
            measurement_at(71.0, 1),
            measurement_at(70.0, 0),
        ]);

        assert_eq!(plot.points.len(), 3);
        assert_eq!(plot.points[0].x, 0.0);
        assert_eq!(plot.points[2].x, 1.0);
        // A rising weight moves up the plot, so y decreases.
        assert!(plot.points[0].y > plot.points[1].y);
        assert!(plot.points[1].y > plot.points[2].y);
    }

    #[test]
    fn spaces_points_by_calendar_time_not_index() {
        let plot = plot(&[
            measurement_at(72.0, 3),
            measurement_at(71.0, 1),
            measurement_at(70.0, 0),
        ]);

        assert!((plot.points[1].x - 1.0 / 3.0).abs() < 0.001);
    }

    #[test]
    fn folds_repeated_readings() {
        let plot = plot(&[
            measurement_at(72.4, 3),
            measurement_at(72.4, 2),
            measurement_at(72.4, 1),
            measurement_at(72.6, 0),
        ]);

        assert_eq!(plot.points.len(), 2);
    }

    #[test]
    fn keeps_a_flat_series_visible() {
        // Ten minutes apart: outside the repeat-folding window.
        let plot = plot(&[measurement_at(70.0, 10), measurement_at(70.0, 0)]);
        assert!((plot.points[0].y - 0.5).abs() < 0.001);
        assert!((plot.points[1].y - 0.5).abs() < 0.001);
    }

    #[test]
    fn exposes_y_and_x_axis_labels() {
        let plot = plot(&[
            measurement_at(72.0, 2),
            measurement_at(71.0, 1),
            measurement_at(70.0, 0),
        ]);

        assert!(plot.y_labels.len() >= 3);
        assert_eq!(plot.x_labels.len(), 3);
        assert!(plot.min <= 70.0);
        assert!(plot.max >= 72.0);
    }
}
