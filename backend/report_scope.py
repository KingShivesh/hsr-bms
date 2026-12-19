"""Optional shared business-date bounds. No bounds preserves legacy reports."""
from dataclasses import dataclass
from datetime import datetime

from fastapi import HTTPException
from money import record_business_date


@dataclass(frozen=True)
class ReportScope:
    from_date: str = ""
    to_date: str = ""

    def __post_init__(self):
        if not self.from_date and not self.to_date:
            return
        try:
            for value in (self.from_date, self.to_date):
                if datetime.strptime(value, "%Y-%m-%d").strftime("%Y-%m-%d") != value:
                    raise ValueError()
            if self.from_date > self.to_date:
                raise ValueError()
        except ValueError:
            raise HTTPException(422, "Choose both report dates as YYYY-MM-DD, with From no later than To")

    @property
    def active(self):
        return bool(self.from_date)

    @property
    def label(self):
        return f"{self.from_date} to {self.to_date}" if self.active else "All time"

    def includes_day(self, day):
        if not self.active:
            return True
        try:
            value = datetime.strptime(day or "", "%d/%m/%Y").strftime("%Y-%m-%d")
        except ValueError:
            return False
        return self.from_date <= value <= self.to_date

    def rows(self, rows):
        return [row for row in rows if self.includes_day(record_business_date(row))] if self.active else rows


def report_scope(from_date: str = "", to_date: str = ""):
    return ReportScope(from_date, to_date)
