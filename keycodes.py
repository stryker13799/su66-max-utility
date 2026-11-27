"""SU66 Max assignment choices, grouped as in the SparkLink keyboard editor."""

GROUPS = {
    "Layers": {
        0: "Disabled",
        1: "Pass through",
        61696: "Base layer",
        61697: "Fn 1",
        61698: "Fn 2",
        61699: "Fn 3",
    },
    "System": {
        4434: "Mission Control",
        4905: "Task Manager",
        6151: "Show desktop",
        6152: "File Explorer",
        6165: "Run",
    },
    "Media": {
        8303: "Display brightness up",
        8304: "Display brightness down",
        8373: "Next track",
        8374: "Previous track",
        8375: "Stop playback",
        8397: "Play / pause",
        8418: "Mute",
        8425: "Volume up",
        8426: "Volume down",
        8579: "Music",
        8586: "Mail",
        8594: "Calculator",
        8596: "This PC",
        8739: "Browser",
    },
    "Mouse": dict(
        zip(
            (
                16384,
                16640,
                16896,
                17152,
                17408,
                17664,
                17920,
                18176,
                18432,
                18688,
                18945,
                19201,
            ),
            (
                "Release mouse",
                "Left click",
                "Right click",
                "Middle click",
                "Forward",
                "Back",
                "Move left",
                "Move right",
                "Move up",
                "Move down",
                "Scroll up",
                "Scroll down",
            ),
        )
    ),
    "Keyboard controls": {
        61952: "Factory reset (hold)",
        61953: "Windows layout",
        61954: "Mac layout",
        61955: "Switch calibration (hold)",
        61957: "Profile 1",
        61958: "Profile 2",
        61959: "Profile 3",
        61960: "Profile 4",
        61961: "Lock Windows key",
        61962: "Open driver",
    },
    "Lighting": {},
    "Macros": {62720 + i: f"Macro {i + 1}" for i in range(16)},
}
for base, zone in [(62208, "Key backlight"), (62224, "Underglow")]:
    for i, action in enumerate(
        (
            "Next effect",
            "Next color",
            "Brighter",
            "Dimmer",
            "Faster",
            "Slower",
            "Previous effect",
            "On / off",
            "Reverse direction",
        )
    ):
        GROUPS["Lighting"][base + i] = f"{zone} · {action}"
ALLOWED = (
    {code for group in GROUPS.values() for code in group}
    | set(range(4, 116))
    | set(range(224, 232))
)


def is_assignment(code, factory=()):
    if type(code) is not int:
        return False
    chord = 0x1100 <= code <= 0x1FFF and 4 <= (code & 255) <= 115
    return chord or code in ALLOWED or code in factory
