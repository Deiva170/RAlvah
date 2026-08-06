"""
AlvaPDF — PDF & Document Processing Hub
Entry point.
"""
import sys
import customtkinter as ctk

from ui.launcher import LauncherWindow


def main():
    ctk.set_appearance_mode("dark")
    ctk.set_default_color_theme("blue")

    from utils import i18n
    i18n.init()

    app = LauncherWindow()
    app.mainloop()


if __name__ == "__main__":
    main()
