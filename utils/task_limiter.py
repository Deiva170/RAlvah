"""
utils/task_limiter.py
Global concurrency tracker for heavy tasks (OCR, Office conversion).

Thread-safe counter with a user-facing warning dialog when the limit is
reached.  Any tool that starts a CPU/GPU-intensive background job should
call ``acquire()`` / ``release()`` and gate on ``check_can_start()``.
"""
from __future__ import annotations

import threading
from tkinter import messagebox

_lock = threading.Lock()
_active_count: int = 0

# Maximum concurrent heavy tasks before showing a warning
_WARN_THRESHOLD = 3


def count() -> int:
    """Return the current number of active heavy tasks."""
    with _lock:
        return _active_count


def acquire() -> None:
    """Increment the active-task counter.  Call when a heavy task starts."""
    global _active_count
    with _lock:
        _active_count += 1


def release() -> None:
    """Decrement the active-task counter.  Call when a heavy task finishes."""
    global _active_count
    with _lock:
        _active_count = max(0, _active_count - 1)


def check_can_start(parent_widget=None) -> bool:
    """
    Check whether it is safe to start another heavy task.

    If the number of active tasks is >= ``_WARN_THRESHOLD``, a confirmation
    dialog is shown.  Returns ``True`` if the task should proceed, ``False``
    if the user declined.
    """
    if count() >= _WARN_THRESHOLD:
        ok = messagebox.askyesno(
            "Performance Warning",
            "Running multiple heavy processes simultaneously may cause "
            "performance issues or system instability.\n\n"
            "Do you want to proceed?",
            parent=parent_widget,
        )
        return ok
    return True
