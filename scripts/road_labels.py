"""Shared display cleanup for source-derived road labels."""
import re


def normalize_road_label(source_text: str) -> str:
    """Fix clear transcription spacing errors without guessing road widths."""
    label = re.sub(r"\s+", " ", source_text.strip())
    if re.search(r"(?<!\d)930(?:\.\d+)?(?!\d)", label):
        return "ROAD - WIDTH TO VERIFY"
    label = re.sub(r"\bFET\b", "FEET", label, flags=re.IGNORECASE)
    label = re.sub(r"FEET(?=WIDE\b)", "FEET ", label, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", label).strip()
