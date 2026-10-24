"""
Excel & CSV Export Service for RCE Smart Outdoor LED Information Display Board
Generates beautifully styled Excel reports (RCE_Weather_Data.xlsx) using openpyxl,
and RFC-compliant CSV files for research, academic reporting, and auditing.
"""

import io
import csv
import logging
from datetime import datetime
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

logger = logging.getLogger(__name__)


class ExcelService:
    def __init__(self):
        # Color Palette: RCE Navy & Gold
        self.NAVY_DARK = "0A192F"
        self.NAVY_CARD = "112240"
        self.GOLD_ACCENT = "F59E0B"
        self.WHITE = "FFFFFF"
        self.GRAY_LIGHT = "F8FAFC"
        self.GRAY_TEXT = "475569"
        self.BORDER_COLOR = "CBD5E1"
        self.GREEN_TEXT = "059669"
        self.AMBER_TEXT = "D97706"

    def generate_excel_report(self, readings: list) -> io.BytesIO:
        """
        Creates a publication-quality Excel workbook (RCE_Weather_Data.xlsx).
        Includes college masthead, KPI statistical summary cards, styled data table,
        number formatting, and auto-spaced column widths.
        """
        wb = Workbook()
        ws = wb.active
        ws.title = "RCE Weather Data"
        ws.views.sheetView[0].showGridLines = True

        # Styles
        thin_border = Border(
            left=Side(style="thin", color=self.BORDER_COLOR),
            right=Side(style="thin", color=self.BORDER_COLOR),
            top=Side(style="thin", color=self.BORDER_COLOR),
            bottom=Side(style="thin", color=self.BORDER_COLOR)
        )

        # -------------------------------------------------------------
        # Row 1-3: Institution Title Banner
        # -------------------------------------------------------------
        ws.merge_cells("A1:J1")
        ws["A1"] = "RAMACHANDRA COLLEGE OF ENGINEERING"
        ws["A1"].font = Font(name="Segoe UI", size=16, bold=True, color=self.GOLD_ACCENT)
        ws["A1"].fill = PatternFill(start_color=self.NAVY_DARK, end_color=self.NAVY_DARK, fill_type="solid")
        ws["A1"].alignment = Alignment(horizontal="center", vertical="center")
        ws.row_dimensions[1].height = 36

        ws.merge_cells("A2:J2")
        ws["A2"] = "SMART OUTDOOR LED INFORMATION DISPLAY BOARD — METEOROLOGICAL & SENSOR LOG"
        ws["A2"].font = Font(name="Segoe UI", size=10, bold=True, color="E2E8F0")
        ws["A2"].fill = PatternFill(start_color=self.NAVY_DARK, end_color=self.NAVY_DARK, fill_type="solid")
        ws["A2"].alignment = Alignment(horizontal="center", vertical="center")
        ws.row_dimensions[2].height = 20

        now_str = datetime.now().strftime("%d-%b-%Y %I:%M:%S %p IST")
        ws.merge_cells("A3:J3")
        ws["A3"] = f"Location: Vatluru, Eluru, Andhra Pradesh | Report Generated: {now_str}"
        ws["A3"].font = Font(name="Segoe UI", size=9, italic=True, color="94A3B8")
        ws["A3"].fill = PatternFill(start_color=self.NAVY_DARK, end_color=self.NAVY_DARK, fill_type="solid")
        ws["A3"].alignment = Alignment(horizontal="center", vertical="center")
        ws.row_dimensions[3].height = 20

        # Blank Row 4
        ws.row_dimensions[4].height = 10

        # -------------------------------------------------------------
        # Row 5-6: Summary KPI Cards
        # -------------------------------------------------------------
        total_count = len(readings)
        temps = [r["temperature"] for r in readings if r.get("temperature") is not None]
        hums = [r["humidity"] for r in readings if r.get("humidity") is not None]

        avg_temp = f"{sum(temps)/len(temps):.1f} °C" if temps else "N/A"
        min_temp = f"{min(temps):.1f} °C" if temps else "N/A"
        max_temp = f"{max(temps):.1f} °C" if temps else "N/A"
        avg_hum = f"{sum(hums)/len(hums):.1f} %" if hums else "N/A"

        # KPI Header row
        ws["A5"] = "Total Observations"
        ws["C5"] = "Average Temperature"
        ws["E5"] = "Min / Max Temp"
        ws["G5"] = "Average Humidity"
        ws["I5"] = "Target Location"

        for col_letter in ["A", "C", "E", "G", "I"]:
            c = ws[f"{col_letter}5"]
            c.font = Font(name="Segoe UI", size=9, bold=True, color=self.GRAY_TEXT)
            c.alignment = Alignment(horizontal="center", vertical="center")

        ws.merge_cells("A5:B5")
        ws.merge_cells("C5:D5")
        ws.merge_cells("E5:F5")
        ws.merge_cells("G5:H5")
        ws.merge_cells("I5:J5")

        # KPI Value row
        ws["A6"] = total_count
        ws["C6"] = avg_temp
        ws["E6"] = f"{min_temp} / {max_temp}"
        ws["G6"] = avg_hum
        ws["I6"] = "RCE Campus, Vatluru"

        for col_letter in ["A", "C", "E", "G", "I"]:
            c = ws[f"{col_letter}6"]
            c.font = Font(name="Segoe UI", size=13, bold=True, color=self.NAVY_DARK)
            c.alignment = Alignment(horizontal="center", vertical="center")
            c.fill = PatternFill(start_color=self.GRAY_LIGHT, end_color=self.GRAY_LIGHT, fill_type="solid")

        ws.merge_cells("A6:B6")
        ws.merge_cells("C6:D6")
        ws.merge_cells("E6:F6")
        ws.merge_cells("G6:H6")
        ws.merge_cells("I6:J6")
        ws.row_dimensions[6].height = 28

        # Blank Row 7
        ws.row_dimensions[7].height = 12

        # -------------------------------------------------------------
        # Row 8: Data Table Column Headers
        # -------------------------------------------------------------
        headers = [
            "ID",
            "Timestamp (IST)",
            "Sensor Temp (°C)",
            "Sensor Humidity (%)",
            "Device ID",
            "Data Source",
            "Rain Probability (%)",
            "Weather Code",
            "Ref. Temp (°C)",
            "Ref. Humidity (%)"
        ]

        ws.row_dimensions[8].height = 26
        for col_idx, header in enumerate(headers, 1):
            cell = ws.cell(row=8, column=col_idx, value=header)
            cell.font = Font(name="Segoe UI", size=10, bold=True, color=self.WHITE)
            cell.fill = PatternFill(start_color=self.NAVY_CARD, end_color=self.NAVY_CARD, fill_type="solid")
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            cell.border = thin_border

        # -------------------------------------------------------------
        # Row 9+: Data Rows or Empty State
        # -------------------------------------------------------------
        if not readings:
            ws.merge_cells("A9:J9")
            empty_cell = ws["A9"]
            empty_cell.value = "No sensor records available in the selected date range."
            empty_cell.font = Font(name="Segoe UI", size=11, italic=True, color=self.GRAY_TEXT)
            empty_cell.alignment = Alignment(horizontal="center", vertical="center")
            ws.row_dimensions[9].height = 36
        else:
            for row_idx, r in enumerate(readings, 9):
                ws.row_dimensions[row_idx].height = 20
                is_even = (row_idx % 2 == 0)
                row_fill = PatternFill(
                    start_color=self.GRAY_LIGHT if is_even else self.WHITE,
                    end_color=self.GRAY_LIGHT if is_even else self.WHITE,
                    fill_type="solid"
                )

                # Source badge formatting
                is_sim = (r.get("source") == "demo_simulator")
                source_label = "Demo Simulator" if is_sim else "Physical Sensor"

                row_values = [
                    r.get("id"),
                    r.get("timestamp"),
                    r.get("temperature"),
                    r.get("humidity"),
                    r.get("device_id"),
                    source_label,
                    f"{r.get('rain_probability')}%" if r.get('rain_probability') is not None else "-",
                    r.get("weather_code") if r.get("weather_code") is not None else "-",
                    r.get("open_meteo_temp") if r.get("open_meteo_temp") is not None else "-",
                    r.get("open_meteo_humidity") if r.get("open_meteo_humidity") is not None else "-"
                ]

                for col_idx, val in enumerate(row_values, 1):
                    cell = ws.cell(row=row_idx, column=col_idx, value=val)
                    cell.font = Font(name="Segoe UI", size=9)
                    cell.fill = row_fill
                    cell.border = thin_border
                    
                    # Alignment & number formatting
                    if col_idx in [1, 2, 5, 6, 8]:
                        cell.alignment = Alignment(horizontal="center", vertical="center")
                    else:
                        cell.alignment = Alignment(horizontal="right", vertical="center")

                    # Distinctive color for data source
                    if col_idx == 6:
                        cell.font = Font(
                            name="Segoe UI", 
                            size=9, 
                            bold=True, 
                            color=self.AMBER_TEXT if is_sim else self.GREEN_TEXT
                        )

        # -------------------------------------------------------------
        # Auto-adjust column widths
        # -------------------------------------------------------------
        for col in ws.columns:
            max_len = 0
            col_letter = get_column_letter(col[0].column)
            for cell in col:
                # Skip merged banner rows when calculating width
                if cell.row in [1, 2, 3, 5, 6]:
                    continue
                val_str = str(cell.value or "")
                if len(val_str) > max_len:
                    max_len = len(val_str)
            ws.column_dimensions[col_letter].width = max(max_len + 4, 12)

        # Save to in-memory bytes buffer
        buffer = io.BytesIO()
        wb.save(buffer)
        buffer.seek(0)
        return buffer

    def generate_csv_report(self, readings: list) -> io.StringIO:
        """
        Creates an RFC 4180 compliant CSV string stream with complete header information.
        """
        output = io.StringIO()
        writer = csv.writer(output, lineterminator="\n")

        # CSV Header
        writer.writerow([
            "ID",
            "Timestamp_IST",
            "Physical_Temperature_C",
            "Physical_Humidity_Pct",
            "Device_ID",
            "Data_Source",
            "OpenMeteo_Rain_Probability_Pct",
            "OpenMeteo_Weather_Code",
            "Reference_Temperature_C",
            "Reference_Humidity_Pct"
        ])

        for r in readings:
            writer.writerow([
                r.get("id"),
                r.get("timestamp"),
                r.get("temperature"),
                r.get("humidity"),
                r.get("device_id"),
                r.get("source"),
                r.get("rain_probability", ""),
                r.get("weather_code", ""),
                r.get("open_meteo_temp", ""),
                r.get("open_meteo_humidity", "")
            ])

        output.seek(0)
        return output


# Global singleton instance
excel_service = ExcelService()

