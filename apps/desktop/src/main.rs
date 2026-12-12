mod api;
mod app;
mod chart;
mod events;
mod format;
mod history;
mod launcher;

use gpui::{
    App, AppContext, Bounds, KeyBinding, TitlebarOptions, WindowBackgroundAppearance, WindowBounds,
    WindowDecorations, WindowOptions, actions, px, size,
};
use gpui_platform::application;

use crate::app::Dashboard;
use crate::launcher::Autostart;
use yunmai_noble_ui_kit::window_icon;

actions!(yunmai_noble, [Quit]);

fn historian_url() -> (String, bool) {
    let mut args = std::env::args().skip(1);
    while let Some(argument) = args.next() {
        if argument == "--historian" {
            if let Some(url) = args.next() {
                return (url, true);
            }
        } else if let Some(url) = argument.strip_prefix("--historian=") {
            return (url.to_string(), true);
        }
    }

    if let Ok(url) = std::env::var("YUNMAI_HISTORIAN_URL") {
        // The packaged simulator sets both variables: the URL is the fallback
        // and the runtime file lets discovery find a port that fell back.
        let explicit = std::env::var_os("YUNMAI_RUNTIME_FILE").is_none();
        return (url, explicit);
    }

    ("http://127.0.0.1:3000".to_string(), false)
}

fn main() {
    let (requested_url, explicit) = historian_url();
    let autostart = if std::env::args().any(|argument| argument == "--no-autostart") {
        Autostart::None
    } else {
        Autostart::from_env()
    };

    let resolution = launcher::resolve(&requested_url, explicit, autostart);
    let historian_url = resolution.url;
    eprintln!("desktop: {}", resolution.message);

    application().run(move |cx: &mut App| {
        let bounds = Bounds::centered(None, size(px(980.), px(760.)), cx);

        cx.bind_keys([
            KeyBinding::new("ctrl-q", Quit, None),
            KeyBinding::new("cmd-q", Quit, None),
        ]);
        cx.on_action(|_: &Quit, cx| cx.quit());
        cx.on_window_closed(|cx, _| {
            if cx.windows().is_empty() {
                cx.quit();
            }
        })
        .detach();

        cx.open_window(
            WindowOptions {
                titlebar: Some(TitlebarOptions {
                    title: Some("yunmai-noble".into()),
                    ..Default::default()
                }),
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                window_background: WindowBackgroundAppearance::Opaque,
                window_decorations: Some(WindowDecorations::Client),
                // Match the window to `yunmai-noble.desktop` so the desktop
                // environment can pick up the application icon.
                app_id: Some("yunmai-noble".into()),
                icon: Some(window_icon()),
                ..Default::default()
            },
            move |_, cx| cx.new(|cx| Dashboard::new(historian_url.clone(), cx)),
        )
        .expect("failed to open the yunmai-noble window");

        cx.activate(true);
    });
}
