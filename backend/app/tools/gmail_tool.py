"""Gmail / weekly digest formatting tool with graceful preview fallback."""

from app.config import get_settings
from app.db import models


def gmail_integration_status() -> dict[str, bool | str]:
    settings = get_settings()
    configured = bool(
        settings.gmail_client_id.strip()
        and settings.gmail_client_secret.strip()
        and "your-" not in settings.gmail_client_id.lower()
    )
    return {
        "gmail_configured": configured,
        "mode": "digest_preview",
    }


def format_weekly_report_email(user: models.User, report: models.WeeklyReport) -> dict[str, str | bool]:
    """Format a clean weekly placement digest email ready for Gmail or copy/send."""
    status = gmail_integration_status()
    improved = ", ".join(report.skills_improved or []) or "Keep building momentum"
    remaining = ", ".join(report.remaining_gaps or []) or "None flagged"
    subject = f"PlaceMentor Weekly Report — {round(report.completion_pct)}% Plan Completion"
    body = (
        f"Hi {user.name or 'there'},\n\n"
        f"Here is your weekly PlaceMentor summary (week of {report.week_start}):\n\n"
        f"- Plan completion: {round(report.completion_pct)}% ({report.tasks_completed}/{report.tasks_total} tasks)\n"
        f"- Skills improved: {improved}\n"
        f"- Remaining focus areas: {remaining}\n\n"
        f"Mentor summary:\n{report.narrative}\n\n"
        f"— PlaceMentor"
    )
    return {
        "to": user.email,
        "subject": subject,
        "body": body,
        "gmail_configured": bool(status["gmail_configured"]),
        "mode": str(status["mode"]),
    }

